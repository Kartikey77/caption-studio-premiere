const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const core = require('./core.js');
const bridge = require('./premiere.js');
const typography = require('./typography.js');

const transcript = JSON.stringify({ segments: [{ words: [
  { text: 'does', start: 0.1, duration: 0.25, type: 'word' },
  { text: 'it', start: 0.38, duration: 0.1, type: 'word' },
  { text: 'for', start: 0.52, duration: 0.18, type: 'word' },
  { text: 'you', start: 0.75, duration: 0.26, type: 'word', eos: true }
] }] });
const events = { transcribed: 0, inserted: [], trimmed: [], files: new Map(), seedCreated: 0, seedRemoved: 0 };
const ticksPerSecond = 254016000000;
const time = seconds => ({ seconds, ticksNumber: seconds * ticksPerSecond, ticks: String(seconds * ticksPerSecond) });
const clipItem = {
  isDisabled: async () => false,
  isSpeedReversed: async () => false,
  getProjectItem: async () => ({ name: 'dialogue.mov', guid: 'a-guid' }),
  getStartTime: async () => time(10),
  getEndTime: async () => time(12),
  getInPoint: async () => time(0),
  getOutPoint: async () => time(2)
};
const audioTrack = { name: 'Dialogue', getTrackItems: () => [clipItem] };
const videoTracks = [{ clips: [{ name: 'existing footage' }] }];
const rootItems = [];
let failFirstInsert = true;
const root = {
  getItems: async () => rootItems,
  createRemoveItemAction: item => ({ kind: 'removeMedia', item })
};
let selected = [];
const sequence = {
  getAudioTrackCount: async () => 1,
  getAudioTrack: async () => audioTrack,
  getVideoTrackCount: async () => videoTracks.length,
  getVideoTrack: async index => ({ getTrackItems: () => videoTracks[index].clips }),
  getEndTime: async () => time(12),
  getTimebase: async () => String(ticksPerSecond / 25),
  getFrameSize: async () => ({ width: 1280, height: 720 }),
  clearSelection: async () => { selected = []; return true; },
  getSelection: async () => ({
    getTrackItems: async () => selected.slice(),
    addItem: item => { selected.push(item); return true; }
  }),
  setSelection: () => true
};
const project = {
  getActiveSequence: async () => sequence,
  getRootItem: async () => root,
  importFiles: async paths => {
    paths.forEach(filePath => rootItems.push({ name: path.basename(filePath) }));
    return true;
  },
  lockedAccess: callback => callback(),
  executeTransaction(callback) {
    callback({ addAction: action => {
      if (action.kind === 'seedInsert') {
        assert.equal(action.trackIndex, videoTracks.length);
        videoTracks.push({ clips: [{ name: 'temporary seed' }] });
        events.seedCreated++;
      } else if (action.kind === 'seedRemove') {
        action.items.forEach(item => {
          const track = videoTracks.find(candidate => candidate.clips.includes(item));
          assert.ok(track);
          track.clips.splice(track.clips.indexOf(item), 1);
          events.seedRemoved++;
        });
      } else if (action.kind === 'removeMedia') {
        rootItems.splice(rootItems.indexOf(action.item), 1);
      } else events.trimmed.push(action);
    } });
    return true;
  }
};
const app = {
  Project: { getActiveProject: async () => project },
  Constants: { TrackItemType: { CLIP: 1 }, MediaType: { VIDEO: 1 } },
  ClipProjectItem: { cast: source => ({ ...source, isSequence: async () => false }) },
  Transcript: {
    hasTranscript: () => false,
    transcribeClipProjectItem: async () => { events.transcribed++; return true; },
    exportToJSON: async () => transcript
  },
  TickTime: { createWithSeconds: time, createWithTicks: ticks => time(Number(ticks) / ticksPerSecond) },
  SequenceEditor: { getEditor: () => ({
    createInsertProjectItemAction: (seed, at, trackIndex) => ({ kind: 'seedInsert', seed, at, trackIndex }),
    createRemoveItemsAction: selection => ({ kind: 'seedRemove', items: selected.slice() }),
    insertMogrtFromPath: async (filePath, start, videoTrack) => {
      assert.ok(videoTrack < videoTracks.length);
      if (failFirstInsert) {
        failFirstInsert = false;
        throw new Error('Invalid parameter.');
      }
      events.inserted.push({ filePath, start, videoTrack });
      return [{ createSetEndAction: end => ({ end }) }];
    }
  }) }
};
const assets = path.join(__dirname, 'assets');
const storage = {
  formats: { binary: Symbol('binary') },
  localFileSystem: {
    getEntryWithUrl: async url => {
      const filePath = path.join(assets, path.basename(url));
      return { read: async options => {
        if (options && options.format === storage.formats.binary) {
          const bytes = fs.readFileSync(filePath);
          return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
        }
        return fs.readFileSync(filePath, 'utf8');
      } };
    },
    getDataFolder: async () => ({ createFolder: async name => ({
      nativePath: `/plugin-data/${name}`,
      createFile: async filename => ({
        name: filename,
        nativePath: `/plugin-data/${name}/${filename}`,
        write: async bytes => { events.files.set(filename, bytes); return bytes.byteLength; }
      })
    }) })
  }
};

const edgeCue = [{ start: 0, end: 0.20, layers: [{ start: 0 }, { start: 0.16 }] }];
const timingPlan = bridge._test.framePlan(app, edgeCue, ticksPerSecond / 25, 1, 'slide')[0];
assert.deepEqual(timingPlan.layers.map(layer => [layer.revealFrame, layer.slideFrames]), [[0, 4], [4, 0]]);
assert.ok(bridge._test.framePlan(app, edgeCue, ticksPerSecond / 25, 1, 'static')[0].layers
  .every(layer => layer.revealFrame === 0 && layer.slideFrames === 0));

async function verifyNestedDialogue() {
  const track = (items, muted = false) => ({ isMuted: async () => muted, getTrackItems: () => items });
  const timeline = tracks => ({
    getAudioTrackCount: async () => tracks.length,
    getAudioTrack: async index => tracks[index]
  });
  const audio = (name, start, end, inPoint, outPoint, child) => ({
    ...clipItem,
    getProjectItem: async () => ({ name, getId: () => name, child }),
    getStartTime: async () => time(start),
    getEndTime: async () => time(end),
    getInPoint: async () => time(inPoint),
    getOutPoint: async () => time(outPoint)
  });
  const enhanced = timeline([
    track([audio('dialogue.mov', 0, 2, 0, 2)], true),
    track([audio('Sound Lift Sample 0-10.wav', 0, 2, 0, 2)]),
    track([audio('Enhance Speech V2 Sample 0-10.wav', 0, 2, 0, 2)])
  ]);
  const inner = timeline([
    track([audio('muted music', 0, 3, 0, 3)], true),
    track([audio('dialogue.mov (Enhanced)', 1, 2, 0, 2, enhanced)])
  ]);
  const outer = timeline([track([
    audio('nested dialogue', 3, 3.4, 1.15, 1.55, inner),
    audio('nested dialogue', 5, 6, 1, 2, inner)
  ])]);
  const recognized = [];
  const testApp = {
    ...app,
    ClipProjectItem: { cast: source => ({
      ...source, isSequence: async () => !!source.child, getSequence: async () => source.child
    }) },
    Transcript: {
      ...app.Transcript,
      transcribeClipProjectItem: async source => { recognized.push(source.name); return true; }
    }
  };
  const { words } = await bridge._test.collectWords(testApp, core, project, outer, 0, 'premiere', () => {});
  assert.deepEqual(recognized, ['dialogue.mov']);
  assert.deepEqual(words.map(word => word.text), ['does', 'it', 'for', 'you', 'does', 'it', 'for', 'you']);
  assert.equal(words[0].start, 3);
  assert.ok(Math.abs(words[3].end - 3.355) < 1e-9);
  assert.ok(Math.abs(words[4].start - 5.05) < 1e-9);
}

async function verifyOpeningZoom() {
  let animated = false;
  const written = [];
  const scale = {
    areKeyframesSupported: () => true,
    isTimeVarying: () => animated,
    getValueAtTime: async () => ({ value: animated ? Math.max(...written.map(key => key.value)) : 85 }),
    createSetTimeVaryingAction: enabled => () => { animated = enabled; },
    createKeyframe: value => ({ value }),
    createAddKeyframeAction: key => () => written.push(key)
  };
  const video = {
    ...clipItem,
    getComponentChain: async () => ({
      getComponentCount: () => 1,
      getComponentAtIndex: () => ({
        getMatchName: async () => 'AE.ADBE Motion',
        getParam: index => { assert.equal(index, 1); return scale; }
      })
    })
  };
  const zoomProject = {
    lockedAccess: callback => callback(),
    executeTransaction(callback) {
      callback({ addAction: action => action() });
      return true;
    }
  };
  const zoomSequence = { getVideoTrack: async () => ({ getTrackItems: () => [video] }) };
  const cue = { startFrame: 252, endFrame: 280 };
  const frameTime = frame => time(frame / 25);
  const zoom = { trackIndex: 0, amount: 116 };
  assert.equal(await bridge._test.applyOpeningZoom(app, zoomProject, zoomSequence, zoom, cue, frameTime, 25), true);
  assert.equal(written.length, 8);
  assert.ok(Math.abs(written[0].position.seconds - 0.08) < 1e-9);
  assert.equal(written[0].value, 85);
  assert.ok(Math.abs(Math.max(...written.map(key => key.value)) - 98.6) < 1e-9);
  assert.equal(written.at(-1).value, 85);
  assert.equal(await bridge._test.applyOpeningZoom(app, zoomProject, zoomSequence, zoom, cue, frameTime, 25), false);
  assert.equal(written.length, 8);
}

(async () => {
  await verifyOpeningZoom();
  await verifyNestedDialogue();
  if (process.argv.includes('--source-only')) {
    console.log('Caption Studio nested dialogue, animation timing, and zoom checks passed.');
    return;
  }

  const messages = [];
  const result = await bridge.run({ app, storage, core, typography, wordReveal: true, style: 'headline', audioTrackIndex: 0,
    report: message => messages.push(message) });
  assert.equal(result.cards, 1);
  assert.equal(result.titles, 1);
  assert.equal(result.wordLayers, 4);
  assert.equal(events.transcribed, 1);
  assert.equal(events.inserted.length, 1);
  assert.equal(failFirstInsert, false);
  assert.equal(events.trimmed.length, 1);
  assert.ok(events.trimmed.every(item => item.end.seconds === 11.36));
  assert.equal(events.inserted[0].start.seconds, 10.12);
  assert.equal(events.inserted[0].videoTrack, 1);
  assert.equal(events.files.size, 2);
  assert.ok(Buffer.from(events.files.get('caption-0001.mogrt')).includes(
    Buffer.from('"size":{"x":1280,"y":720}')));
  assert.equal(events.seedCreated, 1);
  assert.equal(events.seedRemoved, 1);
  assert.equal(videoTracks[0].clips[0].name, 'existing footage');
  assert.equal(videoTracks[1].clips.length, 0);
  assert.equal(rootItems.length, 0);
  assert.ok(messages.some(message => message.includes('Done')));
  console.log('Caption Studio Premiere bridge tests passed.');
})().catch(error => { console.error(error); process.exitCode = 1; });
