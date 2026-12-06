/* Caption layout in reference units. Native positions are resolved against the sequence canvas. */
'use strict';

const metrics = require('./font-metrics.json');
const FONT_LIBRARY = Object.entries(metrics).map(([id, profile]) => [id, profile.label || id])
  .sort((first, second) => first[1].localeCompare(second[1]));
const fontKey = name => name.toLowerCase().replace(/[\s_-]+/g, '');
const fontAliases = new Map(FONT_LIBRARY.flatMap(([id, label]) => [[fontKey(id), id], [fontKey(label), id]]));
fontAliases.set('poppins', 'Poppins-Regular');
fontAliases.set('montserrat', 'Montserrat-Regular');

function resolveFontName(value) {
  const name = String(value ?? '').trim();
  return fontAliases.get(fontKey(name)) || name;
}

const WHITE = 0xFFFFFF;
const GOLD = 0xF0D488;
const INK = 0x171717;
const BOLD = 'AvenirNext-Bold';
const REGULAR = 'AvenirNext-DemiBold';
const ITALIC = 'HelveticaNeue-BoldItalic';
const MEDIUM = 'HelveticaNeue-Medium';
const GEORGIA = 'Georgia-Italic';
const DIN = 'DINCondensed-Bold';
const BLACK = 'AvenirNextCondensed-Heavy';
const HAND = 'BradleyHandITCTT-Bold';
const CHALKDUSTER = 'Chalkduster';
const BUTTER = 0xFFE2A0;

const PRESETS = {
  mix: { name: 'Reel Mix' },
  dialogue: { name: 'Dialogue Line', main: REGULAR },
  beat: { name: 'Word Beat', main: BOLD },
  poster: { name: 'Condensed Poster', main: BOLD, accent: DIN, accentLabel: 'Display word' },
  paper: { name: 'White Hook Plate', main: BOLD },
  number: { name: 'Big Number', main: REGULAR, accent: BLACK, accentLabel: 'Number' },
  quote: { name: 'Centered List', main: BOLD },
  chalk: { name: 'Chalk Notes', main: HAND, accent: CHALKDUSTER, accentLabel: 'Chalk accent' },
  headline: { name: 'Headline Stack', main: REGULAR, accent: ITALIC, accentLabel: 'Emphasized word' },
  serif: { name: 'Serif Accent', main: BOLD, accent: GEORGIA, accentLabel: 'Gold serif words' },
  compact: { name: 'Compact Stack', main: MEDIUM }
};

const MIX_FIELDS = {
  opening: { label: 'Opening headline', default: 'poster', choices: ['poster', 'beat', 'headline', 'serif', 'paper', 'quote', 'chalk'] },
  numbers: { label: 'Numbers', default: 'number', choices: ['number', 'poster', 'beat', 'paper'] },
  dialogue: { label: 'Other captions', default: 'dialogue', choices: ['dialogue', 'compact', 'quote', 'serif', 'headline', 'beat', 'poster', 'paper', 'chalk'] }
};

const NUMBER_WORDS = /^(?:one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen|twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety|hundred|thousand|million|billion|ek|do|teen|chaar|paanch|chhe|saat|aath|nau|das|bees|tees|pachaas|sau|hazaar|lakh|crore)$/i;
const NUMBER_TOKEN = /^[+\-−~₹$€£¥(]*\p{Nd}[\p{Nd}.,:/+−–%\-]*(?:st|nd|rd|th|ms|sec|hrs?|s|min|k|m|b|x)?[)!?,.;:]?$/iu;
const EXTRA_METRIC_CHARACTERS = '£₹€—–’“”';

function numberIndex(words) {
  const digitIndex = words.findIndex(word => NUMBER_TOKEN.test(word.text));
  if (digitIndex !== -1) return digitIndex;
  return words.findIndex(word => {
    const bare = word.text.replace(/^[^\p{L}]+|[^\p{L}]+$/gu, '');
    // English "do" and "teen" are common words in their own right.
    return !/^(do|teen)$/i.test(bare) && NUMBER_WORDS.test(bare);
  });
}

function fontName(value, fallback) {
  const name = resolveFontName(value) || fallback || '';
  if (name.length > 128 || /[\u0000-\u001f<>]/.test(name)) {
    throw new Error('A caption font name is invalid. Use an installed font’s PostScript name.');
  }
  return name;
}

function metricIndex(char) {
  const ascii = char.charCodeAt(0) - 32;
  const extra = EXTRA_METRIC_CHARACTERS.indexOf(char);
  return ascii >= 0 && ascii < 95 ? ascii : extra < 0 ? -1 : 95 + extra;
}

function measure(text, font) {
  const profile = metrics[font];
  let advance = 0;
  let left = Infinity;
  let right = -Infinity;
  let above = 0;
  let below = 0;
  let previous = '';
  for (const glyph of text.normalize('NFC')) {
    if (/\p{Mark}/u.test(glyph)) continue;
    const base = glyph.normalize('NFD')[0];
    const direct = metricIndex(glyph);
    const index = direct >= 0 ? direct : metricIndex(base);
    const width = profile?.widths[index];
    const fallbackWidth = /[ilI1.,!':;]/.test(glyph) ? 340 : /[mwMW@]/.test(glyph) ? 970
      : /[\p{ASCII}\p{Script=Latin}]/u.test(glyph) ? 680 : 1020;
    const box = width > 0 && profile?.ink?.[index] || [0, -220, width || fallbackWidth, 810];
    advance += profile?.pairs?.[previous + base] || 0;
    left = Math.min(left, advance + box[0]);
    right = Math.max(right, advance + box[2]);
    above = Math.max(above, box[3] + (direct >= 0 || base === glyph ? 0 : 110));
    below = Math.max(below, -box[1]);
    advance += width || fallbackWidth;
    previous = base;
  }
  if (!Number.isFinite(left)) return { left: 0, right: 0.4, above: 0.7, below: 0.2 };
  return { left: left / 1000, right: right / 1000, above: above / 1000, below: below / 1000 };
}

const UNBREAKABLE = /^(?:a|an|the|to|of|in|with|at|for|my|your|our|from|and|or|is|are|ka|ki|ke|ko|se|pe|aur|mein|par)$/i;

function rowLayout(row) {
  let span = 0;
  let above = 0;
  let below = 0;
  let previous;
  const words = row.map(word => {
    const ink = measure(word.text, word.font);
    const spacing = (metrics[word.font]?.widths[0] || 300) / 1000;
    if (previous) span += Math.max(0.23, Math.min(0.42, spacing)) * Math.min(previous.size, word.size);
    const x = span - ink.left * word.size;
    span += Math.max(0.15, ink.right - ink.left) * word.size;
    above = Math.max(above, ink.above * word.size);
    below = Math.max(below, ink.below * word.size);
    previous = word;
    return { ...word, x };
  });
  return { words, span, above, below, em: Math.max(...row.map(word => word.size)) };
}

function chooseBreak(words, first, second, desired = 0.5) {
  if (words.length < 2) return words.length;
  let best = 1;
  let score = Infinity;
  for (let index = 1; index < words.length; index++) {
    const a = rowLayout(words.slice(0, index).map(word => ({ ...word, ...first }))).span;
    const b = rowLayout(words.slice(index).map(word => ({ ...word, ...second }))).span;
    const looseEnd = UNBREAKABLE.test(words[index - 1].text) ? 0.24 : 0;
    const isolatedWord = words.length > 3 && (index === 1 || index === words.length - 1) ? 0.20 : 0;
    const stop = /[,;:!?]$/.test(words[index - 1].text) ? 0.10 : 0;
    const cost = Math.abs(a / (a + b) - desired) + looseEnd + isolatedWord - stop;
    if (cost < score) { best = index; score = cost; }
  }
  return best;
}

function breakdown(words, style, fonts, numeric, fromMix, fontScale, available) {
  const main = (size, color = WHITE, stroke = 0) => ({ font: fonts.main, size, color, stroke });
  const accent = (size, color = WHITE, stroke = 0) => ({ font: fonts.accent, size, color, stroke });
  const row = (input, look) => input.map(word => ({ ...word, ...look }));
  const pair = (split, first, second = first) => [
    row(words.slice(0, split), first), row(words.slice(split), second)
  ];
  const balanced = (first, second = first, desired) =>
    pair(chooseBreak(words, first, second, desired), first, second);

  switch (style) {
    case 'headline': {
      const key = words.findIndex(word => word.text.replace(/[^\p{L}]/gu, '').length >= 4);
      const look = main(153, WHITE, 1.6);
      const rows = balanced(look, look, 0.53);
      Object.assign(rows.flat()[Math.max(0, key)], accent(153, WHITE, 1.6));
      return rows;
    }
    case 'serif': {
      const lead = main(116, WHITE, 1.7);
      const focus = accent(169, GOLD, 1.8);
      return words.length === 1 ? [row(words, focus)] : balanced(lead, focus, 0.42);
    }
    case 'compact':
    case 'dialogue': {
      const look = style === 'compact' ? main(86, WHITE, 3) : main(106, WHITE, 3.5);
      return rowLayout(row(words, look)).span * fontScale <= available
        ? [row(words, look)] : balanced(look);
    }
    case 'beat':
      if (numeric !== -1 && fromMix) {
        return [row(words.slice(0, numeric), main(106)), row([words[numeric]], main(270)),
          row(words.slice(numeric + 1), main(109))];
      }
      return balanced(main(154, WHITE, 2.2));
    case 'poster': {
      const lead = main(104, WHITE, 1.6);
      const display = accent(294, WHITE, 1.7);
      if (numeric !== -1 && fromMix) {
        return [row(words.slice(0, numeric), lead), row([words[numeric]], display), row(words.slice(numeric + 1), lead)];
      }
      const last = words.length - 1;
      const split = last >= 2 && UNBREAKABLE.test(words[last - 1].text) ? last - 1 : last;
      const rows = pair(split, lead, display);
      rows[1].forEach(word => { word.text = word.text.toLocaleUpperCase(); });
      return rows;
    }
    case 'paper': {
      const look = main(114, INK);
      if (numeric !== -1 && fromMix) {
        return [row(words.slice(0, numeric), look), row([words[numeric]], main(244, INK)),
          row(words.slice(numeric + 1), look)];
      }
      return balanced(look);
    }
    case 'number': {
      const look = main(109, WHITE, 1.8);
      if (numeric === -1) return balanced(look);
      const suffix = words[numeric + 1];
      const keepUnit = /^(?:seconds?|secs?|mins?|minutes?|hours?|days?|weeks?|months?|years?|percent|crore|lakh|million|billion|rupees?)\b/i.test(suffix?.text);
      return [row(words.slice(0, numeric), look),
        [...row([words[numeric]], accent(305, GOLD, 1.9)), ...row(keepUnit ? [suffix] : [], main(123))],
        row(words.slice(numeric + (keepUnit ? 2 : 1)), look)];
    }
    case 'chalk': {
      const notes = main(137, 0xFFF9F0, 2);
      const chalk = accent(159, BUTTER, 2);
      return words.length < 2 ? [row(words, chalk)] : balanced(notes, chalk, 0.50);
    }
    default:
      return balanced(main(130, WHITE, 2.4));
  }
}

const COMPOSITION = {
  headline: { anchor: 0.39, align: 'left', margin: 0.12 },
  serif: { anchor: 0.42, align: 'left', margin: 0.12 },
  beat: { anchor: 0.43, align: 'left', margin: 0.12 },
  poster: { anchor: 0.42, align: 'left', margin: 0.12 },
  paper: { anchor: 0.35, margin: 0.15 },
  number: { anchor: 0.53, margin: 0.13 },
  quote: { anchor: 0.59, margin: 0.15 },
  chalk: { anchor: 0.66, margin: 0.15 },
  compact: { anchor: 0.75, margin: 0.14 },
  dialogue: { anchor: 0.73, margin: 0.14 }
};

function layout(card, style, numeric, fromMix, width, height, fontOptions) {
  const preset = PRESETS[style];
  const overrides = fontOptions?.[style] || {};
  const shared = fontOptions?.all || {};
  const fonts = {
    main: fontName(shared.main || overrides.main, preset.main),
    accent: preset.accent ? fontName(shared.accent || shared.main || overrides.accent, preset.accent) : ''
  };
  const composition = COMPOSITION[style];
  const baseScale = Math.min(width / 1920, height / 1080);
  const safeWidth = width * (1 - 2 * composition.margin);
  const rows = breakdown(card.words, style, fonts, numeric, fromMix, baseScale, safeWidth)
    .filter(row => row.length).map(rowLayout);
  const steps = rows.slice(1).map((current, i) => {
    const previous = rows[i];
    return previous.below + current.above + Math.min(previous.em, current.em) * (style === 'paper' ? 0.24 : 0.17);
  });
  const first = rows[0];
  const last = rows[rows.length - 1];
  const heightInUnits = Math.max(first.em * 0.20, first.above + steps.reduce((sum, step) => sum + step, 0) + last.below);
  const scale = Math.min(baseScale, safeWidth / Math.max(...rows.map((row, index) =>
    row.span + (style === 'serif' && index === 1 ? row.em * 0.46 : 0))), 0.34 * height / heightInUnits);
  const blockHeight = heightInUnits * scale;
  const targetCenter = (style === 'number' && fromMix ? 0.57 : composition.anchor) * height;
  const top = Math.min(0.79 * height - blockHeight, Math.max(0.14 * height, targetCenter - blockHeight / 2));
  let baseline = top + first.above * scale;
  const plates = [];
  let doodles = [];
  const layers = rows.flatMap((row, index) => {
    if (index > 0) baseline += steps[index - 1] * scale;
    const span = row.span * scale;
    let x = composition.align === 'left' ? composition.margin * width : (width - span) / 2;
    if (style === 'serif' && index === 1) x += row.em * scale * 0.46;
    if (style === 'paper') {
      const pad = row.em * scale;
      plates.push({ left: x - pad * 0.18, top: baseline - row.above * scale - pad * 0.13,
        width: span + pad * 0.36, height: (row.above + row.below) * scale + pad * 0.26 });
    }
    if (style === 'chalk' && index === rows.length - 1) {
      const em = row.em * scale;
      doodles = chalkArrow(Math.min(width * 0.84, x + span - em * 0.18), baseline + row.below * scale + em * 0.30, em);
    }
    return row.words.map(word => ({
      text: word.text, start: word.start, font: word.font, size: word.size * scale,
      color: word.color, stroke: word.stroke * scale, x: (x + word.x * scale) / width, y: baseline / height,
      shadow: !['paper', 'poster'].includes(style)
    }));
  });
  return { layers, plates, doodles };
}

function chalkArrow(x, y, em) {
  // Three slightly irregular filled strokes reveal in drawing order.
  const strokes = [
    [[0.53, -0.23], [0.48, -0.02], [0.28, 0.13], [0, 0.13], [-0.23, 0.01],
      [-0.27, -0.05], [-0.20, -0.07], [0.01, 0.06], [0.25, 0.06], [0.42, -0.07], [0.47, -0.24]],
    [[-0.29, -0.10], [-0.05, -0.15], [-0.04, -0.08], [-0.22, -0.03], [-0.22, 0.01]],
    [[-0.27, -0.08], [-0.19, -0.02], [-0.17, 0.14], [-0.23, 0.16], [-0.31, -0.05]]
  ];
  const scale = em * 1.08;
  return strokes.map((points, index) => ({
    name: `Chalk arrow ${index + 1}`, color: 0xFFC6C9, revealDelay: 2 + 2 * index,
    points: points.map(([dx, dy]) => [x + dx * scale, y + dy * scale])
  }));
}

function planCards(cards, { style, frameWidth, frameHeight, fonts, mix }) {
  if (!Object.hasOwn(PRESETS, style)) throw new Error('Choose a caption style.');
  const mixStyle = key => {
    const field = MIX_FIELDS[key];
    return field.choices.includes(mix?.[key]) ? mix[key] : field.default;
  };
  return cards.map((card, cardIndex) => {
    const numeric = numberIndex(card.words);
    const selected = style === 'mix'
      ? mixStyle(numeric !== -1 ? 'numbers' : cardIndex === 0 ? 'opening' : 'dialogue') : style;
    return { cardIndex, text: card.text, style: selected, styleName: PRESETS[selected].name,
      start: card.start, end: card.end, layer: 0,
      ...layout(card, selected, numeric, style === 'mix', frameWidth, frameHeight, fonts) };
  });
}

module.exports = { PRESETS, MIX_FIELDS, FONT_LIBRARY, resolveFontName, planCards };
