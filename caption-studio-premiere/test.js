const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const zlib = require('node:zlib');
const core = require('./core.js');
const typography = require('./typography.js');

function readStoredEntry(zip, filename) {
  const bytes = Buffer.from(zip);
  let at = 0;
  while (at + 30 <= bytes.length && bytes.readUInt32LE(at) === 0x04034B50) {
    const length = bytes.readUInt32LE(at + 18);
    const nameLength = bytes.readUInt16LE(at + 26);
    const extraLength = bytes.readUInt16LE(at + 28);
    const name = bytes.toString('utf8', at + 30, at + 30 + nameLength);
    const start = at + 30 + nameLength + extraLength;
    if (name === filename) return bytes.subarray(start, start + length);
    at = start + length;
  }
  throw new Error(`Missing ZIP entry ${filename}`);
}

const samples = ['Hello, world', 'Café — résumé', 'नमस्ते दुनिया', '🎬 captions', '\uD800', '\uDC00'];
for (const sample of samples) {
  assert.deepEqual(Buffer.from(core._test.utf8(sample)), Buffer.from(sample, 'utf8'));
}
const savedTextEncoder = global.TextEncoder;
global.TextEncoder = undefined;
assert.equal(core._test.utf8('No browser encoder 🎬').length, Buffer.byteLength('No browser encoder 🎬'));

const transcript = {
  language: 'en-us', speakers: [], segments: [{ words: [
    { text: 'enjoys', start: 0.1, duration: 0.3, type: 'word' },
    { text: 'so', start: 0.4, duration: 0.2, type: 'word' },
    { text: 'Caption', start: 0.62, duration: 0.4, type: 'word' },
    { text: 'Studio', start: 1.03, duration: 0.28, type: 'word', eos: true },
    { text: '!', start: 1.31, duration: 0, type: 'punctuation' }
  ] }]
};
const words = core.normalizeTranscript(transcript);
assert.equal(words.length, 4);
assert.equal(words[3].text, 'Studio!');
const romanExamples = [
  ['मुझे कल दिल्ली जाना है।', 'mujhe kal Delhi jaana hai.'],
  ['आज Zoom कॉल है, link भेज देना।', 'aaj Zoom call hai, link bhej dena.'],
  ['प्रीमियर प्रो में कैप्शन्स बनाओ!', 'Premiere Pro mein captions banao!'],
  ['मेरा order अभी तक डिलीवर नहीं हुआ, please चेक करो।',
    'mera order abhi tak deliver nahi hua, please check karo.'],
  ['हिंदी १२३', 'Hindi 123'],
  ['साथ? 4K — वीडियो', 'saath? 4K — video']
];
for (const [input, expected] of romanExamples) {
  assert.equal(core.romanizeText(input), expected, input);
}
const hindiTranscript = {
  language: 'hi-in', speakers: [], segments: [{ words: [
    { text: 'मेरा', start: 0.1, duration: 0.3, type: 'word' },
    { text: 'order', start: 0.4, duration: 0.2, type: 'word' },
    { text: 'अभी', start: 0.62, duration: 0.4, type: 'word', eos: true },
    { text: '।', start: 1.02, duration: 0, type: 'punctuation' }
  ] }]
};
const hindiWords = core.normalizeTranscript(hindiTranscript);
const romanWords = core.romanizeWords(hindiWords);
assert.deepEqual(romanWords.map(word => word.text), ['mera', 'order', 'abhi.']);
assert.deepEqual(romanWords.map(({ start, end, eos }) => ({ start, end, eos })),
  hindiWords.map(({ start, end, eos }) => ({ start, end, eos })));
assert.equal(hindiWords[0].text, 'मेरा');
assert.equal(romanWords[1].text, 'order');
assert.equal(core.romanizeText('करेंटली बग्स फाइल्स सिलेक्ट डाइरैक्टली।'),
  'currently bugs files select directly.');

const mixed = ['मैंने', 'कैप्शन', 'टूल्स', 'यूज', 'किया।', 'आई', 'थिंक', 'इट', 'वर्क्स', 'वेरी', 'वेल।', 'YouTube'];
const timed = mixed.map((text, start) => ({ text, start, end: start + 0.85, eos: text.endsWith('।') }));
assert.deepEqual(core.romanizeWords(timed).map(word => word.text),
  ['maine', 'caption', 'tools', 'use', 'kiya.', 'I', 'think', 'it', 'works', 'very', 'well.', 'YouTube']);

assert.notEqual(romanWords[0], hindiWords[0]);
assert.throws(() => core.romanizeWords(null), /transcript words/);
const mapped = core.mapClipWords(words, { start: 10, end: 12, inPoint: 0, speed: 1, reversed: false });
assert.equal(mapped[0].start, 10.1);
const cards = core.cardsFromWords(mapped);
assert.equal(cards.length, 1);
assert.equal(cards[0].text, 'enjoys so Caption Studio!');
const serif = core.planCards(cards, 'serif');
const headline = core.planCards(cards, 'headline');
const compact = core.planCards(cards, 'compact');
const reveal = core.planCards(cards, 'serif', {}, true);
assert.deepEqual(reveal.map(item => item.text), ['enjoys', 'enjoys so', 'Caption', 'Caption Studio!']);
assert.ok(reveal.every((item, index) => item.start === mapped[index].start));
assert.equal(reveal[0].end, reveal[1].start);
assert.equal(reveal[1].end, reveal[3].end);

assert.deepEqual(serif.map(item => item.text), ['enjoys so', 'Caption Studio!']);
assert.equal(serif[1].color, 0xF0D488);
assert.deepEqual(headline.map(item => item.text), ['enjoys so Caption', 'Studio!']);
assert.equal(compact[1].layer, 1);
for (const plan of [serif, headline, compact]) {
  assert.equal(plan.length, 2);
  assert.ok(plan.every(item => item.start === cards[0].start && item.end === cards[0].end));
}
const overlappingCards = core.cardsFromWords([
  { text: 'One', start: 0, end: 0.48, eos: true },
  { text: 'Two', start: 0.42, end: 0.7 }
]);
assert.equal(overlappingCards[0].end, overlappingCards[1].start);
const serifFonts = core.planCards(cards, 'serif', {
  serifHeading: 'ExampleSans-Bold', serifAccent: 'IvyPresto-DisplayItalic'
});
assert.equal(serifFonts[0].font, 'ExampleSans-Bold');
assert.equal(serifFonts[1].font, 'IvyPresto-DisplayItalic');
const headlineFonts = core.planCards(cards, 'headline', {
  headline: 'ExampleSans-Regular', headlineEmphasis: 'ExampleSans-Italic'
});
assert.equal(headlineFonts[0].font, 'ExampleSans-Regular');
assert.equal(headlineFonts[0].emphasisFont, 'ExampleSans-Italic');
assert.equal(core.planCards(cards, 'compact', { compact: 'ExampleSans-Bold' })[0].font,
  'ExampleSans-Bold');
assert.throws(() => core.planCards(cards, 'headline', { headline: 'bad\nfont' }),
  /font name is invalid/);
assert.doesNotThrow(() => core.planCards(cards, 'headline', { serifAccent: 'bad\nfont' }));

if (process.argv.includes('--source-only')) {
  console.log('Caption Studio transcript, Hinglish, and timing checks passed.');
  process.exit(0);
}

const assetsDir = path.join(__dirname, 'assets');
const assets = {
  plateXML: fs.readFileSync(path.join(assetsDir, 'plate-layer.xml'), 'utf8'),
  xml: fs.readFileSync(path.join(assetsDir, 'base.xml'), 'utf8'),
  definition: JSON.parse(fs.readFileSync(path.join(assetsDir, 'base-definition.json'), 'utf8')),
  projectName: fs.readFileSync(path.join(assetsDir, 'base-project-name.txt'), 'utf8'),
  thumb: new Uint8Array(fs.readFileSync(path.join(assetsDir, 'thumb.png')))
};
for (const item of [...serif, ...headline]) {
  const bytes = core.makeMogrt(assets, item);
  assert.ok(bytes.length > 30000);
}
const native = core.makeMogrt(assets, { ...headline[0], frameWidth: 1280, frameHeight: 720 });
const definition = JSON.parse(readStoredEntry(native, 'definition.json').toString('utf8'));
assert.deepEqual(definition.sourceInfoLocalized.en_US.framesize.size, { x: 1280, y: 720 });
const nested = readStoredEntry(native, 'project.prgraphic');
const xml = zlib.gunzipSync(readStoredEntry(nested, assets.projectName.trim())).toString('utf8');
assert.equal((xml.match(/<FrameRect>0,0,1280,720<\/FrameRect>/g) || []).length, 3);
assert.ok(!xml.includes('<FrameRect>0,0,1920,1080</FrameRect>'));
assert.ok(!xml.includes('<FrameSize>0,0,720,480</FrameSize>'));
assert.ok(!xml.includes('<PixelAspectRatio>10,11</PixelAspectRatio>'));
const payload = xml.match(/<Name>Source Text<\/Name>[\s\S]*?<StartKeyframeValue[^>]*>([\s\S]*?)<\/StartKeyframeValue>/);
assert.ok(payload);
const rawText = Buffer.from(payload[1], 'base64');
const titleData = JSON.parse(rawText.subarray(8).toString('utf16le'));
assert.equal(titleData.mTextParam.mStyleSheet.mText, headline[0].text);
assert.equal(titleData.mTextParam.mStyleSheet.mFontSize.mParamValues[0][1],
  Math.round(headline[0].size * 1280 / 1920 * 100) / 100);
const customTitle = core.makeMogrt(assets, { ...headlineFonts[0], frameWidth: 1280, frameHeight: 720 });
const customZip = readStoredEntry(customTitle, 'project.prgraphic');
const customXml = zlib.gunzipSync(readStoredEntry(customZip, assets.projectName.trim())).toString('utf8');
const customPayload = customXml.match(/<Name>Source Text<\/Name>[\s\S]*?<StartKeyframeValue[^>]*>([\s\S]*?)<\/StartKeyframeValue>/);
const customData = JSON.parse(Buffer.from(customPayload[1], 'base64').subarray(8).toString('utf16le'));
assert.deepEqual(customData.mTextParam.mStyleSheet.mFontName.mParamValues,
  [[0, 'ExampleSans-Italic'], [headlineFonts[0].emphasis.length, 'ExampleSans-Regular']]);
assert.throws(() => core.makeMogrt(assets, { ...headline[0], frameWidth: 0, frameHeight: 0 }),
  /unsupported frame size/);
const frameWidth = 1080;
const frameHeight = 1920;
const ticksPerFrame = 8467200000;
const testCards = [cards[0], { ...cards[0], words: [
  { text: 'in', start: 12, end: 12.2 }, { text: '30s', start: 12.2, end: 12.4 },
  { text: 'seconds', start: 12.4, end: 13 }], text: 'in 30 seconds', start: 12, end: 13 },
  cards[0]];
const mix = typography.planCards(testCards, { style: 'mix', frameWidth, frameHeight });
assert.deepEqual(mix.map(card => card.style), ['poster', 'number', 'dialogue']);
assert.ok(mix[0].layers[3].size > mix[0].layers[0].size * 2);
assert.ok(mix[1].layers[1].size > mix[1].layers[0].size * 2);
assert.deepEqual(typography.planCards(testCards, { style: 'mix', frameWidth, frameHeight,
  mix: { opening: 'paper', numbers: 'beat', dialogue: 'quote' } }).map(card => card.style),
['paper', 'beat', 'quote']);

assert.equal(typography.resolveFontName('Poppins'), 'Poppins-Regular');
assert.equal(typography.resolveFontName('Poppins semibold'), 'Poppins-SemiBold');
assert.equal(typography.resolveFontName('poppins semi bold italic'), 'Poppins-SemiBoldItalic');
const poppinsMix = typography.planCards(testCards, { style: 'mix', frameWidth, frameHeight,
  fonts: { all: { main: 'Poppins semibold' } } });
for (const card of poppinsMix) {
  assert.ok(card.layers.every(layer => layer.font === 'Poppins-SemiBold'));
  const file = core.makeMogrt(assets, { ...card, frameWidth, frameHeight, ticksPerFrame });
  const def = JSON.parse(readStoredEntry(file, 'definition.json').toString('utf8'));
  assert.deepEqual(def.usedFontsLocalized.en_US, ['Poppins-SemiBold']);
  assert.ok(def.clientControls.filter(c => c.type === 6).every(c => c.fonteditinfo.fontEditValue === 'Poppins-SemiBold'));
}
assert.equal(typography.resolveFontName('mont serrat'), 'Montserrat-Regular');
assert.equal(typography.resolveFontName('Montserrat Semibold'), 'Montserrat-SemiBold');
const [slide] = typography.planCards(cards, { style: 'headline', frameWidth, frameHeight,
  fonts: { headline: { main: 'Montserrat Medium', accent: 'Poppins Bold Italic' } } });
slide.layers.forEach((word, index) => { word.revealFrame = index * 4; word.slideFrames = 5; });
const slidePackage = core.makeMogrt(assets, { ...slide, frameWidth, frameHeight, ticksPerFrame });
const slideGraph = zlib.gunzipSync(readStoredEntry(readStoredEntry(slidePackage, 'project.prgraphic'),
  assets.projectName.trim())).toString('utf8');
const slideDefinition = JSON.parse(readStoredEntry(slidePackage, 'definition.json').toString('utf8'));
assert.ok(slideDefinition.usedFontsLocalized.en_US.includes('Montserrat-Medium'));
assert.ok(slideDefinition.usedFontsLocalized.en_US.includes('Poppins-BoldItalic'));
const positionStreams = Array.from(slideGraph.matchAll(/<PointComponentParam\b[^>]*>([\s\S]*?)<\/PointComponentParam>/g))
  .map(match => match[1]).filter(body => body.includes('<Name>Position</Name>'));
const opacityStreams = Array.from(slideGraph.matchAll(/<VideoComponentParam\b[^>]*>([\s\S]*?)<\/VideoComponentParam>/g))
  .map(match => match[1]).filter(body => body.includes('<Name>Opacity</Name>') && body.includes('<Keyframes>'));
const readKeys = xml => xml.match(/<Keyframes>(.*?)<\/Keyframes>/)[1].split(';').filter(Boolean)
  .map(key => key.split(',').map(Number));
assert.equal(positionStreams.length, slide.layers.length);
assert.equal(opacityStreams.length, slide.layers.length);
for (const [index, layer] of slide.layers.slice().reverse().entries()) {
  const positions = readKeys(positionStreams[index]);
  const alpha = readKeys(opacityStreams[index]);
  assert.equal(positions.length, 6);
  assert.equal(positions[0][0], 914450328792000 + layer.revealFrame * ticksPerFrame);
  assert.ok(positions.every(key => key[1] === layer.x));
  assert.ok(positions[0][2] > layer.y && positions.at(-1)[2] === layer.y);
  assert.equal(alpha[0][1], 0);
  assert.equal(alpha.at(-1)[1], 100);
}
const [sharedFont] = typography.planCards(cards, { style: 'serif', frameWidth, frameHeight,
  fonts: { all: { main: 'Futura-Medium' }, serif: { main: 'ArialMT', accent: 'Georgia-Italic' } } });
assert.ok(sharedFont.layers.every(word => word.font === 'Futura-Medium'));
const [individualFont] = typography.planCards(cards, { style: 'serif', frameWidth, frameHeight,
  fonts: { serif: { main: 'AvenirNext-DemiBold', accent: 'BodoniSvtyTwoITCTT-BookIta' } } });
assert.deepEqual([...new Set(individualFont.layers.map(word => word.font))],
  ['AvenirNext-DemiBold', 'BodoniSvtyTwoITCTT-BookIta']);

for (const style of Object.keys(typography.PRESETS)) {
  const [graphic] = typography.planCards(cards, { style, frameWidth, frameHeight });
  if (style === 'chalk') {
    assert.deepEqual(graphic.doodles.map(shape => shape.revealDelay), [2, 4, 6]);
    assert.ok(graphic.doodles.every(shape => shape.points.length >= 4));
    assert.equal(graphic.layers[0].font, 'BradleyHandITCTT-Bold');
    assert.equal(graphic.layers.at(-1).font, 'Chalkduster');
  }
  assert.equal(graphic.layers.length, words.length, style);
  assert.ok(graphic.layers.every(word => word.x > 0 && word.x < 1 && word.y > 0 && word.y < 1));
  graphic.layers.forEach((layer, index) => { layer.revealFrame = 6 * index; });
  graphic.doodles.forEach(shape => { shape.revealFrame = shape.revealDelay; });
  const file = core.makeMogrt(assets, { ...graphic, frameWidth, frameHeight, ticksPerFrame });
  const def = JSON.parse(readStoredEntry(file, 'definition.json').toString('utf8'));
  const project = readStoredEntry(file, 'project.prgraphic');
  const graph = zlib.gunzipSync(readStoredEntry(project, assets.projectName.trim())).toString('utf8');
  assert.deepEqual(def.usedFontsLocalized.en_US, [...new Set(graphic.layers.slice().reverse().map(layer => layer.font))]);
  const shapeControls = def.clientControls.filter(ctrl => ctrl.type === 8);
  assert.equal(shapeControls.length, graphic.plates.length + graphic.doodles.length);
  const wordControls = def.clientControls.filter(ctrl => ctrl.type === 6);
  assert.equal(wordControls.length, words.length);
  assert.deepEqual(wordControls.map(control => control.fonteditinfo.fontEditValue),
    graphic.layers.slice().reverse().map(layer => layer.font));
  const nativeText = Array.from(graph.matchAll(/<Name>Source Text<\/Name>[\s\S]*?<StartKeyframeValue[^>]*>([\s\S]*?)<\/StartKeyframeValue>/g),
    match => JSON.parse(Buffer.from(match[1], 'base64').subarray(8).toString('utf16le')).mTextParam.mStyleSheet.mText);
  assert.deepEqual(wordControls.map(ctrl => ctrl.value.strDB[0].str), nativeText, style);
  assert.deepEqual(nativeText.slice().reverse(), graphic.layers.map(layer => layer.text), style);
  assert.equal((graph.match(/<Keyframes>/g) || []).length, words.length - 1 + graphic.doodles.length);
  assert.equal((graph.match(/<MatchName>AE.ADBE Shape<\/MatchName>/g) || []).length, shapeControls.length);
  if (style === 'paper') {
    const path = graph.match(/<Name>Path<\/Name>[\s\S]*?<StartKeyframeValue[^>]*>([\s\S]*?)<\/StartKeyframeValue>/);
    const geometry = Buffer.from(path[1], 'base64');
    assert.equal(geometry.readUInt32LE(4), 4);
    assert.ok(geometry.readFloatLE(40) > geometry.readFloatLE(12));
    assert.ok(geometry.readFloatLE(72) > geometry.readFloatLE(16));
    assert.ok(Number(wordControls.at(-1).id) < Number(shapeControls[0].id));
  }
  const objectIds = Array.from(graph.matchAll(/ ObjectID="(\d+)"/g), match => match[1]);
  assert.equal(new Set(objectIds).size, objectIds.length, style);
}

global.TextEncoder = savedTextEncoder;
console.log('Caption Studio core tests passed.');
