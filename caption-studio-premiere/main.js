const { entrypoints, storage, shell } = require('uxp');
const premiere = require('premierepro');
const core = require('./core.js');
const bridge = require('./premiere.js');
const typography = require('./typography.js');

let initialized = false;
let running = false;
let currentSequence;
let transcriptMode = 'premiere';
let timing = 'slide';

function status(message, state) {
  const el = document.getElementById('status');
  el.textContent = message;
  el.className = `status ${state || ''}`;
}

const STYLE_DESCRIPTIONS = {
  mix: 'Choose which presets handle the opening, numbers and the rest of the captions.',
  dialogue: 'Readable speech captions centered low in the frame.',
  beat: 'Big bold words stacked at the left.',
  poster: 'A close lead-in above an oversized condensed word.',
  paper: 'Black type on editable white plates.',
  number: 'A display-sized number with nearby context.',
  quote: 'A centered stack for lists and punchlines.',
  chalk: 'Handwritten type, a chalk accent, and a hand-drawn arrow.',
  headline: 'Large white text with an italic first word.',
  serif: 'A bold heading with a close gold italic line.',
  compact: 'A small two-line caption with a dark edge.'
};
const { PRESETS, MIX_FIELDS, FONT_LIBRARY, resolveFontName } = typography;
const fontOverrides = {};
const byId = id => document.getElementById(id);
const saved = key => {
  try { return localStorage.getItem(`caption-studio:${key}`); } catch (_) { return null; }
};
const save = (key, value) => {
  try { localStorage.setItem(`caption-studio:${key}`, value); } catch (_) { /* storage is optional */ }
};

function addOption(select, value, label) {
  const option = document.createElement('option');
  option.value = value;
  option.textContent = label;
  select.appendChild(option);
}

function addOptions(select, styles) {
  styles.forEach(key => addOption(select, key, PRESETS[key].name));
}

const CUSTOM_FONT = ':custom';
const fontLibrary = new Map(FONT_LIBRARY);
const roles = ['main', 'accent'];

function fontScope() {
  return byId('font-unify').checked ? 'all' : byId('font-preset').value;
}

function buildFontDropdowns() {
  for (const role of roles) {
    const select = byId(`font-${role}`);
    while (select.firstChild) select.removeChild(select.firstChild);
    addOption(select, '', 'Preset font');
    for (const [id, label] of fontLibrary) addOption(select, id, label);
    addOption(select, CUSTOM_FONT, 'Add installed font…');
  }
}

function showFonts() {
  const key = fontScope();
  const preset = PRESETS[key];
  byId('font-preset-group').style.display = key === 'all' ? 'none' : 'block';
  byId('font-accent-group').style.display = !preset || preset.accent ? 'block' : 'none';
  byId('font-accent-label').textContent = preset?.accentLabel || 'Accent words';
  for (const role of roles) {
    const select = byId(`font-${role}`);
    const defaultFont = preset?.[role];
    const inheritMain = key === 'all' && role === 'accent' && fontOverrides.all.main;
    select.firstChild.textContent = inheritMain ? 'Same as main font' :
      defaultFont ? `Preset · ${fontLibrary.get(defaultFont) || defaultFont}` : 'Use each preset’s font';
    select.value = fontOverrides[key][role];
    byId(`font-${role}-custom`).style.display = 'none';
  }
}

function mixOptions() {
  return Object.fromEntries(Object.keys(MIX_FIELDS).map(key => [key, byId(`mix-${key}`).value]));
}

function setupPresets() {
  const style = byId('style');
  const keys = Object.keys(PRESETS);
  const fontKeys = keys.filter(key => key !== 'mix');
  try {
    const customFonts = JSON.parse(saved('custom-font-library') || '[]');
    customFonts.filter(value => typeof value === 'string').map(resolveFontName).filter(Boolean).forEach(id => {
      if (!fontLibrary.has(id)) fontLibrary.set(id, id);
    });
  } catch (_) { /* a damaged preference can be reset from the panel */ }
  const legacy = { headline: ['font-headline', 'font-headline-emphasis'],
    serif: ['font-serif-heading', 'font-serif-accent'], compact: ['font-compact'] };
  ['all', ...fontKeys].forEach(key => {
    fontOverrides[key] = Object.fromEntries(['main', 'accent'].map((role, index) =>
      [role, resolveFontName(saved(`font-${key}-${role}`) ?? (legacy[key]?.[index] && saved(legacy[key][index])))]));
    // Older versions stored prefilled defaults as if they were explicit choices.
    if (saved('font-layout-upgrade') !== '1') {
      const oldDefaults = { headline: ['HelveticaNeue', 'HelveticaNeue-BoldItalic'],
        serif: ['HelveticaNeue-Bold', 'Georgia-Italic'], compact: ['HelveticaNeue-Bold'] };
      for (const [index, role] of roles.entries()) {
        if (fontOverrides[key][role] === oldDefaults[key]?.[index]) {
          fontOverrides[key][role] = '';
          save(`font-${key}-${role}`, '');
        }
      }
    }
    Object.values(fontOverrides[key]).filter(Boolean).forEach(id => {
      if (!fontLibrary.has(id)) fontLibrary.set(id, id);
    });
  });
  addOptions(style, keys);
  style.value = keys.includes(saved('preset')) ? saved('preset') : 'mix';
  if (saved('font-layout-upgrade') !== '1') save('font-layout-upgrade', '1');
  addOptions(byId('font-preset'), fontKeys);
  buildFontDropdowns();
  const useSharedFonts = byId('font-unify');
  useSharedFonts.checked = (saved('font-unify') ?? String(roles.some(role => fontOverrides.all[role]))) === 'true';
  useSharedFonts.addEventListener('change', () => {
    save('font-unify', String(useSharedFonts.checked));
    showFonts();
  });
  for (const [key, field] of Object.entries(MIX_FIELDS)) {
    const label = document.createElement('label');
    const select = document.createElement('select');
    select.id = `mix-${key}`;
    label.setAttribute('for', select.id);
    label.textContent = field.label;
    addOptions(select, field.choices);
    select.value = field.choices.includes(saved(select.id)) ? saved(select.id) : field.default;
    select.addEventListener('change', () => save(select.id, select.value));
    byId('mix-settings').appendChild(label);
    byId('mix-settings').appendChild(select);
  }
  function updateStyle() {
    const mixing = style.value === 'mix';
    byId('mix-settings').style.display = mixing ? 'block' : 'none';
    byId('font-preset').value = mixing ? byId('mix-dialogue').value : style.value;
    byId('style-description').textContent = STYLE_DESCRIPTIONS[style.value];
    showFonts();
  }
  style.addEventListener('change', () => { save('preset', style.value); updateStyle(); });
  byId('font-preset').addEventListener('change', showFonts);
  for (const role of roles) {
    const select = byId(`font-${role}`);
    const custom = byId(`font-${role}-custom`);
    const use = value => {
      const key = fontScope();
      fontOverrides[key][role] = value;
      save(`font-${key}-${role}`, value);
      custom.style.display = 'none';
      if (key === 'all' && role === 'main') {
        byId('font-accent').firstChild.textContent = value ? 'Same as main font' : 'Use each preset’s font';
      }
    };
    select.addEventListener('change', () => {
      if (select.value === CUSTOM_FONT) {
        custom.value = '';
        custom.style.display = 'block';
        custom.focus();
      } else {
        use(select.value);
      }
    });
    custom.addEventListener('change', () => {
      const id = resolveFontName(custom.value);
      if (!id || id.length > 128 || /[\u0000-\u001f<>]/.test(id)) {
        if (id) status('Enter a valid installed PostScript font name.', 'error');
        showFonts();
        return;
      }
      if (!fontLibrary.has(id)) fontLibrary.set(id, id);
      const builtIns = new Set(FONT_LIBRARY.map(([name]) => name));
      save('custom-font-library', JSON.stringify([...fontLibrary.keys()].filter(name => !builtIns.has(name))));
      buildFontDropdowns();
      use(id);
      showFonts();
    });
  }
  updateStyle();
}

function populateTracks(select, tracks, prefix) {
  const previous = select.value;
  while (select.firstChild) select.removeChild(select.firstChild);
  tracks.forEach(track => {
    const option = document.createElement('option');
    option.value = String(track.index);
    option.textContent = `${prefix}${track.index + 1} · ${track.name}`;
    select.appendChild(option);
  });
  if (tracks.some(track => String(track.index) === previous)) select.value = previous;
  else if (tracks.length) select.selectedIndex = 0;
}

async function refreshTracks() {
  const { sequence, tracks, videoTracks } = await bridge.getSequenceInfo(premiere);
  const id = String(sequence.guid ?? sequence.name);
  if (currentSequence !== id) {
    byId('audio-track').value = '';
    byId('zoom-track').value = '';
    currentSequence = id;
  }
  populateTracks(byId('audio-track'), tracks, 'A');
  populateTracks(byId('zoom-track'), videoTracks, 'V');
  return tracks.length;
}

async function refresh() {
  if (running) return;
  try {
    const available = await refreshTracks();
    status(available ? 'Ready to use Adobe Speech-to-Text.' : 'Add a clip with dialogue to the active sequence.');
  } catch (error) {
    status(error.message || String(error), 'error');
  }
}

async function generate() {
  if (running) return;
  running = true;
  const button = document.getElementById('generate');
  button.disabled = true;
  try {
    const style = byId('style').value;
    if (!await refreshTracks()) throw new Error('Add a clip with dialogue to the active sequence.');
    const audioTrackIndex = Number(document.getElementById('audio-track').value);
    const zoom = byId('zoom-enabled').checked && byId('zoom-track').value !== ''
      ? { trackIndex: Number(byId('zoom-track').value), amount: Number(byId('zoom-amount').value) } : null;
    const result = await bridge.run({
      app: premiere, storage, core, typography, style, audioTrackIndex, transcriptMode, timing,
      fontOptions: byId('font-unify').checked ? { all: fontOverrides.all } : { ...fontOverrides, all: undefined },
      mix: mixOptions(), zoom,
      report: (message, done) => status(message, done ? 'done' : '')
    });
    const extra = result.skippedClips ? ` ${result.skippedClips} unsupported or muted clips were skipped.` : '';
    status(`${result.titles} graphics with ${result.wordLayers} editable word layers.${extra} ${result.zoomStatus}`.trim(), 'done');
  } catch (error) {
    status(error.message || String(error), 'error');
    console.error('Caption Studio:', error.stack || error);
  } finally {
    running = false;
    button.disabled = false;
  }
}

function initialize() {
  if (initialized) {
    refresh();
    return;
  }
  initialized = true;
  function bindChoice(firstId, secondId, onChange) {
    const first = document.getElementById(firstId);
    const second = document.getElementById(secondId);
    function choose(isFirst) {
      if (running) return;
      first.setAttribute('aria-pressed', String(isFirst));
      second.setAttribute('aria-pressed', String(!isFirst));
      onChange(isFirst);
    }
    first.addEventListener('click', () => choose(true));
    second.addEventListener('click', () => choose(false));
  }
  bindChoice('language-premiere', 'language-hinglish', first => {
    transcriptMode = first ? 'premiere' : 'hinglish';
  });
  const timings = ['slide', 'word', 'static'];
  const preferredTiming = saved('timing');
  if (timings.includes(preferredTiming)) timing = preferredTiming;
  function selectTiming(next) {
    timing = next;
    timings.forEach(choice => byId(`timing-${choice}`).setAttribute('aria-pressed', String(choice === timing)));
  }
  selectTiming(timing);
  for (const choice of timings) {
    byId(`timing-${choice}`).addEventListener('click', () => {
      if (running) return;
      selectTiming(choice);
      save('timing', choice);
    });
  }
  document.getElementById('publisher').addEventListener('click', async () => {
    try {
      const error = await shell.openExternal('https://www.linkedin.com/in/kartikey-yadav-a84749215/',
        'Open Caption Studio publisher Kartikey Yadav’s LinkedIn profile.');
      if (error) console.warn('Caption Studio publisher link:', error);
    } catch (error) { console.warn('Caption Studio publisher link:', error); }
  });
  document.getElementById('refresh').addEventListener('click', refresh);
  document.getElementById('generate').addEventListener('click', generate);
  byId('zoom-enabled').addEventListener('change', () => {
    byId('zoom-options').style.display = byId('zoom-enabled').checked ? 'block' : 'none';
  });
  setupPresets();
  refresh();
}

entrypoints.setup({ panels: { captionStudio: { show: initialize } } });
