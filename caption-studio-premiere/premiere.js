/* Premiere host bridge. Kept separate from the UI so it can be tested without Premiere. */
(function (root, factory) {
  const api = factory();
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.CaptionStudioPremiere = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  function seconds(time) {
    const value = Number(time && time.seconds);
    if (!Number.isFinite(value)) throw new Error('Premiere returned an invalid time.');
    return value;
  }

  function uniqueWords(words) {
    const sorted = words.slice().sort((a, b) => a.start - b.start || a.text.localeCompare(b.text));
    return sorted.filter((word, index) => index === 0 ||
      !(Math.abs(word.start - sorted[index - 1].start) < 0.025 && word.text === sorted[index - 1].text));
  }

  async function readAssets(storage) {
    const fs = storage.localFileSystem;
    const names = ['base.xml', 'base-definition.json', 'base-project-name.txt', 'thumb.png', 'plate-layer.xml'];
    const entries = await Promise.all(names.map(name => fs.getEntryWithUrl(`plugin:/assets/${name}`)));
    const [xml, definition, projectName, thumb, plateXML] = await Promise.all([
      entries[0].read(), entries[1].read(), entries[2].read(),
      entries[3].read({ format: storage.formats.binary }), entries[4].read()
    ]);
    return { xml, plateXML, definition: JSON.parse(definition), projectName, thumb: new Uint8Array(thumb) };
  }

  async function getSequenceInfo(app) {
    const project = await app.Project.getActiveProject();
    if (!project) throw new Error('Open a Premiere project first.');
    const sequence = await project.getActiveSequence();
    if (!sequence) throw new Error('Open a sequence first.');
    const count = await sequence.getAudioTrackCount();
    const tracks = [];
    for (let index = 0; index < count; index++) {
      const track = await sequence.getAudioTrack(index);
      const clips = track.getTrackItems(app.Constants.TrackItemType.CLIP, false);
      if (clips.length) tracks.push({ index, name: track.name || `Audio ${index + 1}` });
    }
    const videoTracks = [];
    const videoCount = await sequence.getVideoTrackCount();
    for (let index = 0; index < videoCount; index++) {
      const track = await sequence.getVideoTrack(index);
      videoTracks.push({ index, name: track.name || `Video ${index + 1}` });
    }
    return { project, sequence, tracks, videoTracks };
  }

  async function hindiLanguageCode(app) {
    const languages = await app.Transcript.querySupportedLanguages();
    const hindi = languages.find(item => /^hi[-_]in$/i.test(item.languageCode || ''));
    if (!hindi) throw new Error('This Premiere version does not offer Hindi Speech-to-Text.');
    if (!await app.Transcript.isLanguagePackAvailable(hindi.languageCode)) {
      throw new Error('Install Premiere’s Hindi Speech-to-Text language pack, then try Hinglish again.');
    }
    return hindi.languageCode;
  }

  function transcriptLanguage(json) {
    const data = typeof json === 'string' ? JSON.parse(json) : json;
    return String(data.language || (data.segments && data.segments[0] && data.segments[0].language) || '').toLowerCase();
  }

  // If the source already has a transcript (possibly hand-corrected), transcribe
  // a temporary project item linked to the same media instead of replacing it.
  async function readHindiTranscript(app, project, clip, name, code, report) {
    const existing = app.Transcript.hasTranscript(clip);
    if (existing) {
      const original = await app.Transcript.exportToJSON(clip);
      if (transcriptLanguage(original) === code.toLowerCase()) return original;
      const mediaPath = await clip.getMediaFilePath();
      if (!mediaPath) throw new Error(`Cannot make a Hindi transcript for ${name}: the media file is offline or unavailable.`);
      const root = await project.getRootItem();
      const binName = `Caption Studio temporary Hindi ${Date.now()} ${Math.floor(Math.random() * 100000)}`;
      transact(project, 'Create Temporary Hindi Transcription Bin', () => root.createBinAction(binName, true));
      const item = (await root.getItems()).find(candidate => candidate.name === binName);
      if (!item) throw new Error('Premiere could not find the temporary Hindi transcription bin.');
      const bin = app.FolderItem.cast(item);
      let duplicate = null;
      let cleanupError = null;
      let transcript;
      try {
        report(`Adobe is transcribing ${name} in Hindi without changing its original transcript…`);
        if (!await project.importFiles([mediaPath], true, bin, false)) {
          throw new Error(`Premiere could not prepare ${name} for Hindi transcription.`);
        }
        duplicate = (await bin.getItems())[0];
        if (!duplicate) throw new Error('Premiere did not expose the temporary media item.');
        const temporaryClip = app.ClipProjectItem.cast(duplicate);
        if (!await app.Transcript.transcribeClipProjectItem(temporaryClip, { language: code })) {
          throw new Error(`Adobe could not transcribe ${name} in Hindi.`);
        }
        transcript = await app.Transcript.exportToJSON(temporaryClip);
      } finally {
        if (duplicate) {
          try { transact(project, 'Remove Temporary Hindi Media', () => bin.createRemoveItemAction(duplicate)); }
          catch (error) { cleanupError = error; }
        }
        if (!cleanupError) {
          try { transact(project, 'Remove Temporary Hindi Bin', () => root.createRemoveItemAction(item)); }
          catch (error) { cleanupError = error; }
        }
      }
      if (cleanupError) throw new Error(`Premiere could not clean up its temporary Hindi media: ${cleanupError.message || cleanupError}`);
      return transcript;
    }
    report(`Adobe is transcribing ${name} in Hindi…`);
    if (!await app.Transcript.transcribeClipProjectItem(clip, { language: code })) {
      throw new Error(`Adobe could not transcribe ${name} in Hindi.`);
    }
    return app.Transcript.exportToJSON(clip);
  }

  async function collectWords(app, core, project, sequence, trackIndex, transcriptMode, report) {
    const count = await sequence.getAudioTrackCount();
    if (!Number.isInteger(trackIndex) || trackIndex < 0 || trackIndex >= count) {
      throw new Error('Choose an audio track that exists in the active sequence.');
    }
    const track = await sequence.getAudioTrack(trackIndex);
    const items = track.getTrackItems(app.Constants.TrackItemType.CLIP, false);
    if (!items.length) throw new Error('The selected audio track is empty. Choose a track with dialogue.');
    const transcriptCache = new Map();
    const sequenceCache = new Map();
    const visiting = new Set();
    const clipType = app.Constants.TrackItemType.CLIP;
    let skipped = 0;
    const hindiCode = transcriptMode === 'hinglish' ? await hindiLanguageCode(app) : null;

    async function readMedia(clip, name, id) {
      if (id && transcriptCache.has(id)) return transcriptCache.get(id);
      let transcript;
      if (hindiCode) {
        transcript = await readHindiTranscript(app, project, clip, name, hindiCode, report);
        if (transcriptLanguage(transcript) !== hindiCode.toLowerCase()) {
          throw new Error('Premiere used another speech language. Turn off “Enable language auto-detection” in Premiere’s transcription preferences, then try Hinglish again.');
        }
      } else {
        if (!app.Transcript.hasTranscript(clip)) {
          report(`Adobe is transcribing ${name}…`);
          if (!await app.Transcript.transcribeClipProjectItem(clip)) {
            throw new Error(`Adobe could not transcribe ${name}.`);
          }
        }
        transcript = await app.Transcript.exportToJSON(clip);
      }
      const words = core.normalizeTranscript(transcript);
      const result = hindiCode ? core.romanizeWords(words) : words;
      if (id) transcriptCache.set(id, result);
      return result;
    }

    async function readNest(clip, name, id) {
      if (id && sequenceCache.has(id)) return sequenceCache.get(id);
      const child = await clip.getSequence();
      if (!child) throw new Error(`Premiere could not open nested audio in ${name}.`);
      const key = id || child.guid?.toString() || child;
      if (visiting.has(key)) return [];
      visiting.add(key);
      try {
        const tracks = [];
        const trackCount = await child.getAudioTrackCount();
        for (let index = 0; index < trackCount; index++) {
          const childTrack = await child.getAudioTrack(index);
          tracks.push({
            items: childTrack.getTrackItems(clipType, false),
            muted: await childTrack.isMuted()
          });
        }
        // Enhance Speech composes several synchronized copies of the same media.
        // Use the original clip for word timing when its generated stems are present.
        const originalName = name.replace(/ \(Enhanced\)$/i, '');
        const original = tracks[0]?.items[0];
        const stemItems = tracks.slice(1).flatMap(entry => entry.items.slice(0, 1));
        const stems = originalName !== name && original
          ? await Promise.all(stemItems.map(item => item.getProjectItem()))
          : [];
        const usesEnhanceSpeech = original && originalName !== name && tracks[0].items.length === 1 &&
          (await original.getProjectItem())?.name === originalName &&
          stems.some(source => /^Enhance Speech .*Sample .*\.wav$/i.test(source?.name || ''));
        const candidates = usesEnhanceSpeech
          ? tracks.slice(0, 1)
          : tracks.filter(entry => !entry.muted);
        const words = uniqueWords(await readItems(candidates.flatMap(entry => entry.items)));
        if (id) sequenceCache.set(id, words);
        return words;
      } finally {
        visiting.delete(key);
      }
    }

    async function readItems(clips) {
      const mapped = [];
      for (let index = 0; index < clips.length; index++) {
        const item = clips[index];
        if (await item.isDisabled() || await item.isSpeedReversed()) { skipped++; continue; }
        const [source, startTime, endTime, inTime, outTime] = await Promise.all([
          item.getProjectItem(), item.getStartTime(), item.getEndTime(), item.getInPoint(), item.getOutPoint()
        ]);
        let clip;
        try { clip = app.ClipProjectItem.cast(source); } catch (_) { skipped++; continue; }
        if (!clip) { skipped++; continue; }
        const start = seconds(startTime), end = seconds(endTime);
        const inPoint = seconds(inTime), outPoint = seconds(outTime);
        if (end <= start || outPoint <= inPoint) { skipped++; continue; }
        const speed = (outPoint - inPoint) / (end - start);
        if (!Number.isFinite(speed) || speed <= 0) { skipped++; continue; }
        const name = source.name || `clip ${index + 1}`;
        const id = source.getId?.() || null;
        const isNest = await clip.isSequence();
        const sourceWords = isNest ? await readNest(clip, name, id) : await readMedia(clip, name, id);
        for (const word of core.mapClipWords(sourceWords, { start, end, inPoint, speed })) mapped.push(word);
      }
      return mapped;
    }

    report(`Reading dialogue on A${trackIndex + 1}…`);
    return { words: uniqueWords(await readItems(items)), skipped, clips: items.length };
  }

  function transact(project, label, makeAction) {
    let committed = false;
    project.lockedAccess(() => {
      committed = project.executeTransaction(transaction => {
        transaction.addAction(makeAction());
      }, label);
    });
    if (!committed) throw new Error(`Premiere could not ${label.toLowerCase()}.`);
  }

  // insertMogrtFromPath requires its destination track to exist. A short-lived
  // still creates each new track through Premiere's documented insert action;
  // it is then removed without ripple before any caption is added.
  async function prepareVideoTracks(app, storage, project, sequence, runFolder, thumb, plan, report) {
    const first = await sequence.getVideoTrackCount();
    const layers = 1 + Math.max(...plan.map(item => item.layer));
    const root = await project.getRootItem();
    const file = await runFolder.createFile(`track-seed-${Date.now()}-${Math.floor(Math.random() * 100000)}.png`);
    const bytes = thumb.buffer.slice(thumb.byteOffset, thumb.byteOffset + thumb.byteLength);
    await file.write(bytes, { format: storage.formats.binary });
    if (!await project.importFiles([file.nativePath], true, root, false)) {
      throw new Error('Premiere could not prepare the caption video tracks.');
    }
    let seed;
    for (let attempt = 0; attempt < 10; attempt++) {
      seed = (await root.getItems()).find(item => item.name === file.name);
      if (seed) break;
      // The media import can finish before the project bin refreshes.
      await new Promise(resolve => setTimeout(resolve, 150));
    }
    if (!seed) throw new Error('Premiere did not finish preparing the caption track. Try again.');
    const editor = app.SequenceEditor.getEditor(sequence);
    const savedSelection = await (await sequence.getSelection()).getTrackItems();
    const safeTime = Math.max(seconds(await sequence.getEndTime()), ...plan.map(item => item.end)) + 2;
    let activeSeedClip = null;
    let cleanupFailed = false;
    try {
      for (let layer = 0; layer < layers; layer++) {
        const trackIndex = first + layer;
        report(`Preparing video track ${layer + 1} of ${layers}…`);
        transact(project, 'Create Caption Studio Video Track', () =>
          editor.createInsertProjectItemAction(seed,
            app.TickTime.createWithSeconds(safeTime), trackIndex, 0, true));
        if (await sequence.getVideoTrackCount() <= trackIndex) {
          throw new Error('Premiere did not create the caption video track.');
        }
        const track = await sequence.getVideoTrack(trackIndex);
        activeSeedClip = track.getTrackItems(app.Constants.TrackItemType.CLIP, false)[0];
        if (!activeSeedClip) throw new Error('Premiere created a video track without its setup clip.');
        await sequence.clearSelection();
        const selection = await sequence.getSelection();
        if (!selection.addItem(activeSeedClip, true)) {
          throw new Error('Premiere could not select the temporary track setup clip.');
        }
        transact(project, 'Remove Caption Studio Track Setup Clip', () =>
          editor.createRemoveItemsAction(selection, false, app.Constants.MediaType.VIDEO, false));
        if (track.getTrackItems(app.Constants.TrackItemType.CLIP, false).length) {
          throw new Error('Premiere did not remove the temporary track setup clip.');
        }
        activeSeedClip = null;
      }
    } finally {
      if (activeSeedClip) {
        try {
          await sequence.clearSelection();
          const selection = await sequence.getSelection();
          if (selection.addItem(activeSeedClip, true)) {
            transact(project, 'Remove Caption Studio Track Setup Clip', () =>
              editor.createRemoveItemsAction(selection, false, app.Constants.MediaType.VIDEO, false));
            activeSeedClip = null;
          }
        } catch (error) { cleanupFailed = true; console.error('Caption Studio track cleanup:', error); }
      }
      if (!activeSeedClip) {
        try {
          transact(project, 'Remove Caption Studio Track Setup Media', () => root.createRemoveItemAction(seed));
        } catch (error) { cleanupFailed = true; console.error('Caption Studio media cleanup:', error); }
      }
      try {
        await sequence.clearSelection();
        if (savedSelection.length) {
          const selection = await sequence.getSelection();
          savedSelection.forEach(item => selection.addItem(item, true));
          sequence.setSelection(selection);
        }
      } catch (error) { console.warn('Caption Studio selection restore:', error); }
    }
    if (cleanupFailed) throw new Error('Caption tracks were prepared, but Premiere could not clean up temporary setup media.');
    return first;
  }

  function framePlan(app, plan, ticksPerFrame, sequenceEnd, timing) {
    const ticksPerSecond = app.TickTime.createWithSeconds(1).ticksNumber;
    if (!(ticksPerSecond > 0 && ticksPerFrame > 0)) {
      throw new Error('Premiere could not read the sequence frame rate.');
    }
    const frameAt = seconds => Math.round(seconds * ticksPerSecond / ticksPerFrame);
    const lastFrame = frameAt(sequenceEnd);
    const wordReveal = timing !== 'static';
    const slideFrames = timing === 'slide' ? Math.max(1, frameAt(0.18)) : 0;
    return plan.flatMap(spec => {
      const startFrame = Math.max(0, frameAt(spec.start));
      const endFrame = Math.min(lastFrame, frameAt(spec.end));
      if (startFrame >= endFrame) return [];
      const layers = spec.layers.map(layer => {
        const revealFrame = wordReveal ? Math.max(0, Math.min(endFrame - 1, frameAt(layer.start)) - startFrame) : 0;
        return { ...layer, revealFrame, slideFrames: Math.min(slideFrames, endFrame - startFrame - revealFrame - 1) };
      });
      const doodles = (spec.doodles || []).map(shape => ({
        ...shape,
        revealFrame: wordReveal ? Math.min(shape.revealDelay, endFrame - startFrame - 1) : 0
      }));
      return [{ ...spec, startFrame, endFrame, layers, doodles }];
    });
  }

  async function insertTitle(app, editor, track, item, start, trackIndex) {
    const insert = () => editor.insertMogrtFromPath(item.path, start, trackIndex, 0);
    const isTitle = clip => typeof clip.createSetEndAction === 'function';
    let lastError;
    for (let attempt = 0; attempt < 3; attempt++) {
      try {
        const created = await insert();
        const title = created?.find(isTitle);
        if (title) return title;
      } catch (error) {
        lastError = error;
      }
      // A host call can reject after committing. Inspect the destination first
      // so retrying a rejected call cannot add a second graphic at this frame.
      const clips = track.getTrackItems(app.Constants.TrackItemType.CLIP, false);
      for (const clip of clips) {
        if (!isTitle(clip)) continue;
        const at = await clip.getStartTime();
        if (at.ticks === start.ticks) return clip;
      }
    }
    throw lastError || new Error('Premiere did not return the inserted graphic.');
  }

  async function applyOpeningZoom(app, project, sequence, zoom, firstCue, frameTime, fps) {
    const track = await sequence.getVideoTrack(zoom.trackIndex);
    if (!track || await track.isLocked?.()) return false;
    const at = frameTime(firstCue.startFrame).seconds;
    const cueEnd = frameTime(firstCue.endFrame).seconds;
    const clips = track.getTrackItems(app.Constants.TrackItemType.CLIP, false);
    for (const clip of clips) {
      const start = seconds(await clip.getStartTime());
      const end = seconds(await clip.getEndTime());
      if (start > at || end <= at || await clip.isDisabled() || await clip.isSpeedReversed() ||
          await clip.isAdjustmentLayer?.()) continue;
      const source = await clip.getProjectItem();
      if (!source || await app.ClipProjectItem.cast(source).isSequence?.()) continue;
      const inPoint = seconds(await clip.getInPoint());
      const outPoint = seconds(await clip.getOutPoint());
      const speed = (outPoint - inPoint) / (end - start);
      const duration = Math.min(1.2, cueEnd - at, end - at - 1 / fps);
      if (!Number.isFinite(speed) || speed <= 0 || duration < 0.32) return false;

      const chain = await clip.getComponentChain();
      let motion;
      for (let index = 0; index < chain.getComponentCount(); index++) {
        const component = chain.getComponentAtIndex(index);
        if (await component.getMatchName() === 'AE.ADBE Motion') {
          motion = component;
          break;
        }
      }
      // Motion's uniform Scale is its second parameter. Preserve a clip's
      // existing changes and let its framing determine the zoom center.
      const scale = motion?.getParam(1);
      if (!scale || !await scale.areKeyframesSupported() || scale.isTimeVarying()) return false;
      const sourceTime = offset => app.TickTime.createWithSeconds(inPoint + (at - start + offset) * speed);
      const scaleAt = async offset => {
        const sample = await scale.getValueAtTime(sourceTime(offset));
        return sample?.value ?? sample;
      };
      const original = await scaleAt(0);
      const factor = Number(zoom.amount) / 100;
      if (!Number.isFinite(original) || original <= 0 || !(factor > 1 && factor <= 1.30)) return false;
      const motionTime = Math.min(0.25, duration * 0.40);
      const offsets = [0, motionTime, duration - motionTime, duration];
      const spans = [[0, 0], [0.28, 0.14], [0.61, 0.72], [1, 1]];
      const plan = [
        ...spans.map(([t, value]) => [offsets[1] * t, value]),
        ...spans.map(([t, value]) => [offsets[2] + (offsets[3] - offsets[2]) * t, 1 - value])
      ];
      try {
        transact(project, 'Enable Caption Studio Zoom', () => scale.createSetTimeVaryingAction(true));
        let committed = false;
        project.lockedAccess(() => {
          committed = project.executeTransaction(transaction => {
            for (const [offset, amount] of plan) {
              const keyframe = scale.createKeyframe(original * (1 + (factor - 1) * amount));
              keyframe.position = sourceTime(offset);
              transaction.addAction(scale.createAddKeyframeAction(keyframe));
            }
          }, 'Add Caption Studio Punch-In');
        });
        if (!committed) throw new Error('Premiere could not add the punch-in keyframes.');
        const peak = await scaleAt((offsets[1] + offsets[2]) / 2);
        if (Number.isFinite(peak) && peak >= original * (1 + (factor - 1) * 0.8)) return true;
        throw new Error('Premiere did not apply the punch-in Scale values.');
      } catch (error) {
        if (scale.isTimeVarying()) {
          transact(project, 'Restore Clip Scale', () => scale.createSetTimeVaryingAction(false));
          transact(project, 'Restore Original Clip Scale', () => scale.createSetValueAction(scale.createKeyframe(original), true));
        }
        throw error;
      }
    }
    return false;
  }

  async function run(options) {
    const { app, storage, core, typography, style, audioTrackIndex } = options;
    const transcriptMode = options.transcriptMode || 'premiere';
    const report = options.report || (() => {});
    if (!Object.hasOwn(typography.PRESETS, style)) throw new Error('Choose a caption style.');
    if (!['premiere', 'hinglish'].includes(transcriptMode)) throw new Error('Choose a caption language.');
    const { project, sequence } = await getSequenceInfo(app);
    // All recognition stays inside Adobe Premiere. Hinglish only romanizes the result.
    const source = await collectWords(app, core, project, sequence, audioTrackIndex, transcriptMode, report);
    if (!source.words.length) {
      throw new Error(`Adobe returned no timed words on A${audioTrackIndex + 1}. Check that this track contains enabled clips with dialogue.`);
    }
    const sequenceEnd = seconds(await sequence.getEndTime());
    const cards = core.cardsFromWords(source.words)
      .map(card => ({ ...card, end: Math.min(card.end, sequenceEnd) }))
      .filter(card => card.end > card.start);
    const ticksPerFrame = Number(await sequence.getTimebase());
    const frame = await sequence.getFrameSize();
    const frameWidth = Math.round(frame.width);
    const frameHeight = Math.round(frame.height);
    const layouts = typography.planCards(cards, { style, frameWidth, frameHeight,
      fonts: options.fontOptions, mix: options.mix });
    const timing = options.timing || (options.wordReveal ? 'word' : 'static');
    if (!['slide', 'word', 'static'].includes(timing)) throw new Error('Choose a caption timing mode.');
    const plan = framePlan(app, layouts, ticksPerFrame, sequenceEnd, timing);
    if (!plan.length) throw new Error('No caption frames could be created from the transcript.');
    if (plan.length > 3000) throw new Error('This sequence is too long for one pass (over 3,000 title clips).');
    const assets = await readAssets(storage);
    const dataFolder = await storage.localFileSystem.getDataFolder();
    const runFolder = await dataFolder.createFolder(`captions-${Date.now()}-${Math.floor(Math.random() * 100000)}`);
    const rendered = [];
    for (let index = 0; index < plan.length; index++) {
      const spec = plan[index];
      report(`Preparing caption ${index + 1} of ${plan.length}…`);
      const bytes = core.makeMogrt(assets, { ...spec, frameWidth, frameHeight, ticksPerFrame });
      const file = await runFolder.createFile(`caption-${String(index + 1).padStart(4, '0')}.mogrt`);
      const arrayBuffer = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
      await file.write(arrayBuffer, { format: storage.formats.binary });
      rendered.push({ spec, path: file.nativePath });
    }
    // Place new titles on dedicated tracks above the existing edit.
    const firstVideoTrack = await prepareVideoTracks(app, storage, project, sequence,
      runFolder, assets.thumb, plan, report);
    const editor = app.SequenceEditor.getEditor(sequence);
    const titleTracks = await Promise.all(Array.from({ length: 1 + Math.max(...plan.map(spec => spec.layer)) },
      (_, layer) => sequence.getVideoTrack(firstVideoTrack + layer)));
    const frameTime = frame => app.TickTime.createWithTicks(String(frame * ticksPerFrame));
    let inserted = 0;
    for (let index = 0; index < rendered.length; index++) {
      const item = rendered[index];
      report(`Adding caption ${index + 1} of ${rendered.length}…`);
      const { layer, startFrame, endFrame } = item.spec;
      const start = frameTime(startFrame);
      const end = frameTime(endFrame);
      let title;
      try {
        title = await insertTitle(app, editor, titleTracks[layer], item, start, firstVideoTrack + layer);
        transact(project, 'Trim Caption Studio Title', () => title.createSetEndAction(end));
      } catch (error) {
        throw new Error(`Could not ${title ? 'trim' : 'insert'} caption ${index + 1} of ${rendered.length} at ${start.seconds.toFixed(2)}s. ${error.message || error}`);
      }
      inserted++;
    }
    let zoomStatus = '';
    if (options.zoom) {
      const fps = app.TickTime.createWithSeconds(1).ticksNumber / ticksPerFrame;
      try {
        const applied = options.zoom.trackIndex >= 0 && options.zoom.trackIndex < firstVideoTrack &&
          await applyOpeningZoom(app, project, sequence, options.zoom, plan[0], frameTime, fps);
        zoomStatus = applied ? 'Opening punch-in added.' : 'Opening punch-in skipped. Choose unanimated footage under the first caption.';
      } catch (error) {
        console.warn('Caption Studio punch-in:', error);
        zoomStatus = `Opening punch-in skipped. ${error.message || error}`;
      }
    }
    const wordLayers = plan.reduce((count, spec) => count + spec.layers.length, 0);
    console.log(`Caption Studio complete: ${inserted} graphics, ${wordLayers} word layers, ${transcriptMode}.`);
    report(`Done. ${inserted} graphics with ${wordLayers} editable word layers.`, true);
    return { cards: inserted, titles: inserted, wordLayers, skippedClips: source.skipped, zoomStatus,
      filesFolder: runFolder.nativePath };
  }

  return { run, getSequenceInfo,
    _test: { seconds, uniqueWords, readAssets, collectWords, prepareVideoTracks,
      hindiLanguageCode, transcriptLanguage, readHindiTranscript, applyOpeningZoom, framePlan } };
});
