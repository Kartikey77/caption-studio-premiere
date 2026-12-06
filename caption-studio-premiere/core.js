/* Caption Studio: transcript planning and native Premiere MOGRT construction.
 * This module has no cloud services or external dependencies. */
(function (root, factory) {
  const api = factory();
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.CaptionStudioCore = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  const GOLD = 0xF0D488;
  const WHITE = 0xFFFFFF;
  const FONTS = {
    sans: 'HelveticaNeue-Bold',
    sansRegular: 'HelveticaNeue',
    sansItalic: 'HelveticaNeue-BoldItalic',
    serif: 'Georgia-Italic'
  };

  function fontName(value, fallback) {
    if (value == null || String(value).trim() === '') return fallback;
    const name = String(value).trim();
    if (name.length > 128 || /[\u0000-\u001f<>]/.test(name)) {
      throw new Error('A caption font name is invalid. Use an installed font’s PostScript name.');
    }
    return name;
  }

  function clamp(value, low, high) { return Math.min(high, Math.max(low, value)); }

  function normalizeTranscript(input) {
    const data = typeof input === 'string' ? JSON.parse(input) : input;
    if (!data || !Array.isArray(data.segments)) throw new Error('Adobe transcript has no segments.');
    const words = [];
    data.segments.forEach(segment => {
      (segment.words || []).forEach(word => {
        const text = String(word.text || '').trim();
        const start = Number(word.start);
        const duration = Number(word.duration);
        if (!text || !Number.isFinite(start) || !Number.isFinite(duration)) return;
        if (word.type === 'punctuation') {
          if (words.length) {
            words[words.length - 1].text += text;
            words[words.length - 1].eos ||= !!word.eos;
          }
          return;
        }
        if (word.type && word.type !== 'word') return;
        words.push({ text, start, end: start + Math.max(duration, 0.06), eos: !!word.eos });
      });
    });
    return words.sort((a, b) => a.start - b.start);
  }

  // Adobe's Hindi transcript uses Devanagari even when a speaker mixes Hindi
  // and English. Convert only Devanagari runs; an English word recognized in
  // Latin script remains exactly as Adobe wrote it. This is transliteration,
  // not translation, and operates after transcription so word times survive.
  const HINDI_ROMAN = Object.freeze({
    'अच्छा': 'accha', 'अच्छी': 'acchi', 'अच्छे': 'acche', 'अगर': 'agar',
    'अभी': 'abhi', 'अब': 'ab', 'आज': 'aaj', 'आप': 'aap', 'आपका': 'aapka',
    'आपकी': 'aapki', 'आपके': 'aapke', 'आपको': 'aapko', 'आना': 'aana',
    'आया': 'aaya', 'आए': 'aaye', 'और': 'aur', 'एक': 'ek', 'ऐसा': 'aisa',
    'ऐसे': 'aise', 'कब': 'kab', 'कम': 'kam', 'कर': 'kar', 'करना': 'karna',
    'करनी': 'karni', 'करता': 'karta', 'करती': 'karti', 'करते': 'karte',
    'करो': 'karo', 'करूँगा': 'karunga', 'करूंगा': 'karunga',
    'करेंगे': 'karenge', 'किया': 'kiya', 'कितना': 'kitna', 'कितनी': 'kitni',
    'कितने': 'kitne', 'कि': 'ki', 'की': 'ki', 'कुछ': 'kuch', 'क्यों': 'kyun',
    'क्योंकि': 'kyunki', 'क्या': 'kya', 'कैसे': 'kaise', 'का': 'ka',
    'कहाँ': 'kahan', 'कहां': 'kahan', 'कौन': 'kaun', 'कल': 'kal',
    'को': 'ko', 'कोई': 'koi', 'गया': 'gaya', 'गई': 'gayi', 'गए': 'gaye',
    'चार': 'chaar', 'चाहिए': 'chahiye', 'चाहते': 'chahte', 'छोटा': 'chhota',
    'छोटी': 'chhoti', 'जब': 'jab', 'जाना': 'jaana', 'जाएगा': 'jayega',
    'जैसे': 'jaise', 'ज्यादा': 'zyada', 'ज़्यादा': 'zyada', 'जो': 'jo',
    'तक': 'tak', 'तब': 'tab', 'तुम': 'tum', 'तुम्हें': 'tumhe',
    'तुम्हारा': 'tumhara', 'तुम्हारी': 'tumhari', 'तुम्हारे': 'tumhare',
    'तो': 'to', 'थोड़ा': 'thoda', 'थोड़ी': 'thodi', 'था': 'tha',
    'थी': 'thi', 'थे': 'the', 'देख': 'dekh', 'देखना': 'dekhna',
    'देखो': 'dekho', 'दिल्ली': 'Delhi', 'दो': 'do', 'धन्यवाद': 'dhanyavaad',
    'नमस्ते': 'namaste', 'नहीं': 'nahi',
    'नही': 'nahi', 'ना': 'na', 'पर': 'par', 'पाँच': 'paanch',
    'पांच': 'paanch', 'पहले': 'pehle', 'पे': 'pe', 'फिर': 'phir',
    'बड़ा': 'bada', 'बड़ी': 'badi', 'बता': 'bata', 'बताओ': 'batao',
    'बनाओ': 'banao', 'बनाना': 'banana', 'भेजना': 'bhejna',
    'बात': 'baat', 'बातें': 'baatein', 'बाद': 'baad', 'बहुत': 'bahut',
    'भारत': 'Bharat', 'भी': 'bhi', 'में': 'mein', 'मैं': 'main',
    'मेरा': 'mera', 'मेरी': 'meri', 'मेरे': 'mere', 'मुझे': 'mujhe',
    'मुझसे': 'mujhse', 'मिल': 'mil', 'या': 'ya', 'यह': 'ye',
    'यहाँ': 'yahan', 'यहां': 'yahan', 'ये': 'ye', 'रहा': 'raha',
    'रही': 'rahi', 'रहे': 'rahe', 'लगता': 'lagta', 'लगती': 'lagti',
    'लगा': 'laga', 'लगी': 'lagi', 'लेकिन': 'lekin', 'लोग': 'log',
    'लोगों': 'logon', 'वह': 'vo', 'वो': 'vo', 'वहाँ': 'wahan',
    'वहां': 'wahan', 'वैसे': 'vaise', 'सही': 'sahi', 'सब': 'sab',
    'साथ': 'saath', 'से': 'se', 'हमें': 'humein', 'हम': 'hum',
    'हमारा': 'hamara', 'हमारी': 'hamari', 'हमारे': 'hamare',
    'शुरू': 'shuru', 'शुक्रिया': 'shukriya', 'ठीक': 'theek',
    'है': 'hai', 'हैं': 'hain', 'हाँ': 'haan', 'हां': 'haan',
    'हूँ': 'hoon', 'हूं': 'hoon', 'ही': 'hi', 'हो': 'ho',
    'हुआ': 'hua', 'हुई': 'hui', 'हुए': 'hue',
    'हिंदी': 'Hindi', 'हिन्दी': 'Hindi',
    'होगा': 'hoga', 'होगी': 'hogi', 'होंगे': 'honge',
    // English loans are sometimes written phonetically by Hindi ASR.
    'एडोबी': 'Adobe', 'एडिट': 'edit', 'एडिटिंग': 'editing',
    'ऑडियो': 'audio', 'ऑनलाइन': 'online', 'ऑर्डर': 'order',
    'ऐप': 'app', 'एक्सपोर्ट': 'export', 'इम्पोर्ट': 'import',
    'इंटरनेट': 'internet', 'इन्टरनेट': 'internet',
    'इंग्लिश': 'English', 'कॉल': 'call', 'कैप्शन': 'caption',
    'कैप्शंस': 'captions', 'कैप्शन्स': 'captions', 'क्लिक': 'click',
    'क्लिप': 'clip', 'ग्राफिक': 'graphic', 'ग्राफिक्स': 'graphics',
    'चेक': 'check', 'टेक्स्ट': 'text', 'डाउनलोड': 'download',
    'डेडलाइन': 'deadline', 'टीम': 'team',
    'डिलीवर': 'deliver', 'डिलीवरी': 'delivery', 'नंबर': 'number',
    'प्लीज': 'please', 'प्लीज़': 'please', 'प्रीमियर': 'Premiere',
    'प्रो': 'Pro', 'प्रोजेक्ट': 'project', 'प्लगइन': 'plugin',
    'फ्लाइट': 'flight', 'बुक': 'book',
    'फाइल': 'file', 'फ़ाइल': 'file', 'फोन': 'phone', 'फॉन्ट': 'font',
    'बिजनेस': 'business', 'मीटिंग': 'meeting', 'ऑफिस': 'office',
    'वीडियो': 'video', 'वाट्सएप': 'WhatsApp',
    'व्हाट्सएप': 'WhatsApp', 'सीक्वेंस': 'sequence', 'स्टाइल': 'style',
    'लिंक': 'link', 'सर्वर': 'server', 'सपोर्ट': 'support',
    'ज़ूम': 'Zoom', 'जूम': 'Zoom',
    'टाइम': 'time', 'टूल': 'tool', 'टूल्स': 'tools', 'टुल्स': 'tools',
    'यूज': 'use', 'यूज़': 'use', 'यूस': 'use', 'यूजर': 'user', 'यूज़र': 'user',
    'जेनरेट': 'generate', 'जनरेट': 'generate', 'जेनरेशन': 'generation',
    'कंप्लीटली': 'completely', 'कम्प्लीटली': 'completely', 'कंपलीटली': 'completely',
    'कम्पलीटली': 'completely', 'फ्री': 'free', 'पेड': 'paid',
    'एक्सट्रैक्ट': 'extract', 'एक्सट्रेक्ट': 'extract', 'एक्सट्रेकट': 'extract',
    'डायरेक्टली': 'directly', 'डायरेक्ट': 'direct', 'डायरेक्ट्ली': 'directly',
    'प्रॉब्लम': 'problem', 'प्रॉब्लम्स': 'problems', 'प्रोब्लम': 'problem',
    'प्लगिन': 'plugin', 'प्लगइनस्': 'plugins',
    'सेटअप': 'setup', 'गाइड': 'guide', 'चार्ट': 'chart', 'चैट': 'chat',
    'लाइक': 'like', 'फॉलो': 'follow', 'फोलो': 'follow', 'फॉर': 'for',
    'मोर': 'more', 'वॉइस': 'voice', 'क्वालिटी': 'quality',
    'रेंडर': 'render', 'एनीमेशन': 'animation', 'एनिमेशन': 'animation',
    'वर्ड': 'word', 'वर्ड्स': 'words', 'फेड': 'fade',
    'स्मूथ': 'smooth', 'ट्रांसक्रिप्ट': 'transcript', 'ट्रांसक्रिप्शन': 'transcription',
    'लैंग्वेज': 'language', 'कन्वर्ट': 'convert', 'फीचर': 'feature',
    'वर्जन': 'version', 'वर्ज़न': 'version', 'बग': 'bug', 'बग्स': 'bugs', 'फिक्स': 'fix',
    'डाइरैक्टली': 'directly', 'डायरेक्टली': 'directly', 'डायर्क्टली': 'directly',
    'करेंटली': 'currently', 'करंटली': 'currently', 'कमेंट': 'comment',
    'कॉमेंट': 'comment', 'एनीथिंग': 'anything', 'मल्टीपल': 'multiple',
    'फाइल्स': 'files', 'फ़ाइल्स': 'files', 'बेसिकली': 'basically',
    'कॉम्पैक्ट': 'compact', 'कम्पैक्ट': 'compact', 'टाइप': 'type',
    'सिलेक्ट': 'select', 'सेलेक्ट': 'select', 'बिल्ड': 'build',
    'स्टूडियो': 'studio', 'फोकस': 'focus', 'फ़ोकस': 'focus',
    'फ्रीडम': 'freedom', 'प्लस': 'plus', 'चेंजेस': 'changes', 'चेंजेज': 'changes',
    'एंड': 'and', 'शो': 'show', 'बट': 'but', 'इट्स': "it's",
    'विजुअल': 'visual', 'टेम्पलेट': 'template', 'फ्रेम': 'frame',
    'इसमें': 'ismein', 'इसको': 'isko', 'इसके': 'iske',
    'उसमें': 'usmein', 'उसके': 'uske', 'वाला': 'wala', 'वाली': 'wali',
    'करके': 'karke', 'सकते': 'sakte', 'सकती': 'sakti', 'सकता': 'sakta',
    'दूंगा': 'dunga', 'दूँगा': 'dunga', 'देखा': 'dekha', 'मैंने': 'maine'
  });
  const DEV_CONSONANTS = Object.freeze({
    'क': 'k', 'ख': 'kh', 'ग': 'g', 'घ': 'gh', 'ङ': 'ng',
    'च': 'ch', 'छ': 'chh', 'ज': 'j', 'झ': 'jh', 'ञ': 'ny',
    'ट': 't', 'ठ': 'th', 'ड': 'd', 'ढ': 'dh', 'ण': 'n',
    'त': 't', 'थ': 'th', 'द': 'd', 'ध': 'dh', 'न': 'n',
    'प': 'p', 'फ': 'ph', 'ब': 'b', 'भ': 'bh', 'म': 'm',
    'य': 'y', 'र': 'r', 'ल': 'l', 'व': 'v', 'श': 'sh',
    'ष': 'sh', 'स': 's', 'ह': 'h', 'ळ': 'l',
    'क़': 'q', 'ख़': 'kh', 'ग़': 'gh', 'ज़': 'z',
    'ड़': 'r', 'ढ़': 'rh', 'फ़': 'f', 'य़': 'y'
  });
  const DEV_NUKTA = Object.freeze({ 'क': 'q', 'ख': 'kh', 'ग': 'gh', 'ज': 'z',
    'ड': 'r', 'ढ': 'rh', 'फ': 'f', 'य': 'y' });
  const DEV_VOWELS = Object.freeze({
    'अ': 'a', 'आ': 'aa', 'इ': 'i', 'ई': 'i', 'उ': 'u', 'ऊ': 'oo',
    'ऋ': 'ri', 'ए': 'e', 'ऐ': 'ai', 'ओ': 'o', 'औ': 'au',
    'ऑ': 'o', 'ऍ': 'e', 'ॠ': 'ri', 'ॐ': 'om'
  });
  const DEV_MATRAS = Object.freeze({
    'ा': 'aa', 'ि': 'i', 'ी': 'i', 'ु': 'u', 'ू': 'oo',
    'ृ': 'ri', 'े': 'e', 'ै': 'ai', 'ो': 'o', 'ौ': 'au',
    'ॅ': 'e', 'ॉ': 'o', 'ॆ': 'e', 'ॊ': 'o'
  });
  const DEV_DIGITS = '०१२३४५६७८९';
  // Keep danda outside word runs so it cannot make a final vowel look medial.
  const DEV_RUN = /[\u0900-\u0963\u0966-\u096F\u0970-\u097F]+|[\u0964-\u0965]/g;

  function romanizeDevanagari(run) {
    const override = HINDI_ROMAN[run];
    if (override) return override;
    let result = '';
    for (let i = 0; i < run.length; i++) {
      const char = run[i];
      const consonant = DEV_CONSONANTS[char];
      if (consonant) {
        let base = consonant;
        if (run[i + 1] === '़') { base = DEV_NUKTA[char] || base; i++; }
        let vowel = 'a';
        if (run[i + 1] === '्') { vowel = ''; i++; }
        else if (Object.prototype.hasOwnProperty.call(DEV_MATRAS, run[i + 1])) {
          const sign = run[++i];
          vowel = DEV_MATRAS[sign];
          // A final आ is usually written a in casual Roman Hindi (mera,
          // karna); a non-final आ stays aa (jaana, baat).
          if (sign === 'ा' && i === run.length - 1) vowel = 'a';
        } else if (i === run.length - 1) vowel = '';
        result += base + vowel;
      } else if (Object.prototype.hasOwnProperty.call(DEV_VOWELS, char)) {
        result += DEV_VOWELS[char];
      } else if (char === 'ं' || char === 'ँ') {
        result += /[पफबभम]/.test(run[i + 1] || '') ? 'm' : 'n';
      } else if (char === 'ः') result += 'h';
      else if (char === 'ऽ' || char === '\u200C' || char === '\u200D') continue;
      else if (char === '।') result += '.';
      else if (char === '॥') result += '..';
      else {
        const digit = DEV_DIGITS.indexOf(char);
        result += digit >= 0 ? String(digit) : char;
      }
    }
    return result;
  }

  function romanizeText(text) {
    return String(text).replace(DEV_RUN, romanizeDevanagari);
  }

  const ENGLISH_PHRASES = [
    [['यूट्यूब'], ['YouTube']],
    [['व्हाट', 'आई', 'डेड'], ['what', 'I', 'did']],
    [['लेट', 'मी', 'शो', 'टू', 'यू'], ['let', 'me', 'show', 'to', 'you']],
    [['मोस्ट', 'ऑफ'], ['most', 'of']],
    [['कैप्शन', 'स्टूडियो'], ['Caption', 'Studio']],
    [['पेट', 'कैप्शन', 'टूल्स'], ['paid', 'caption', 'tools']],
    [['एनिमेशन', 'ऐड'], ['animation', 'add']],
    [['द', 'कमेंट'], ['the', 'comment']],
    [['द', 'कैप्शन'], ['the', 'caption']],
    [['यू', 'कमेंट'], ['you', 'comment']],
    [['आई', 'थिंक'], ['I', 'think']],
    [['आइ', 'थिंक'], ['I', 'think']],
    [['यू', 'कैन'], ['you', 'can']],
    [['यू', 'कैन्ट'], ['you', "can't"]],
    [['इट', 'वर्क्स'], ['it', 'works']],
    [['वेरी', 'वेल'], ['very', 'well']],
    [['वेरी', 'वेरी'], ['very', 'very']],
    [['मी', 'फॉर', 'मोर'], ['me', 'for', 'more']],
    [['फॉलो', 'मी'], ['follow', 'me']],
    [['फोलो', 'मी'], ['follow', 'me']],
    [['सेट', 'अप'], ['set', 'up']],
    [['टू', 'यूज'], ['to', 'use']],
    [['टू', 'यूज़'], ['to', 'use']],
    [['आई', 'वांट'], ['I', 'want']],
    [['थैंक', 'यू'], ['thank', 'you']],
    [['फॉर', 'एग्जांपल'], ['for', 'example']],
    [['वर्ड', 'बाय', 'वर्ड'], ['word', 'by', 'word']]
  ];

  function romanizeWords(words) {
    if (!Array.isArray(words)) throw new Error('Romanization needs transcript words.');
    const converted = words.map(word => ({ ...word, text: romanizeText(word.text.normalize('NFC')) }));
    const tokens = words.map(word => word.text.normalize('NFC').match(/^([\u0900-\u0963\u0970-\u097F]+)(.*)$/));
    for (let i = 0; i < words.length; i++) {
      const phrase = ENGLISH_PHRASES.find(([source]) => source.every((token, offset) =>
        tokens[i + offset]?.[1] === token && (!offset ||
          (!words[i + offset - 1].eos && words[i + offset].start - words[i + offset - 1].end <= 0.3))));
      if (!phrase) continue;
      phrase[1].forEach((word, offset) => {
        converted[i + offset].text = word + romanizeText(tokens[i + offset][2]);
      });
      i += phrase[0].length - 1;
    }
    return converted;
  }

  function mapClipWords(words, clip) {
    if (!Number.isFinite(clip.speed) || clip.speed <= 0 || clip.reversed) return [];
    return words.map(word => {
      const start = clip.start + (word.start - clip.inPoint) / clip.speed;
      const end = clip.start + (word.end - clip.inPoint) / clip.speed;
      return { text: word.text, start, end, eos: word.eos };
    }).filter(word => word.end > clip.start && word.start < clip.end)
      .map(word => ({ ...word, start: Math.max(word.start, clip.start), end: Math.min(word.end, clip.end) }));
  }

  function cardsFromWords(input, options) {
    const opts = Object.assign({ maxWords: 6, maxGap: 0.7, maxDuration: 3.5, tail: 0.35 }, options || {});
    const words = input.slice().sort((a, b) => a.start - b.start);
    const cards = [];
    let group = [];
    function flush() {
      if (!group.length) return;
      cards.push({
        words: group,
        start: group[0].start,
        end: Math.max(...group.map(word => word.end)) + opts.tail,
        text: group.map(w => w.text).join(' ')
      });
      group = [];
    }
    words.forEach(word => {
      if (group.length) {
        const previous = group[group.length - 1];
        if (group.length >= opts.maxWords || word.start - previous.end > opts.maxGap ||
            word.end - group[0].start > opts.maxDuration || previous.eos) flush();
      }
      group.push(word);
    });
    flush();
    for (let i = 0; i < cards.length - 1; i++) {
      cards[i].end = Math.min(cards[i].end, cards[i + 1].start);
    }
    return cards;
  }

  function splitSerif(words) {
    const pivot = clamp(Math.ceil(words.length * 0.42), 1, Math.max(1, words.length - 1));
    return [words.slice(0, pivot).join(' '), words.slice(pivot).join(' ')];
  }

  function planCards(cards, style, fontOptions, wordReveal = false) {
    if (!['headline', 'serif', 'compact'].includes(style)) throw new Error('Unknown caption style.');
    const requested = fontOptions || {};
    const fonts = {
      headline: style === 'headline' ? fontName(requested.headline, FONTS.sansRegular) : FONTS.sansRegular,
      headlineEmphasis: style === 'headline' ? fontName(requested.headlineEmphasis, FONTS.sansItalic) : FONTS.sansItalic,
      serifHeading: style === 'serif' ? fontName(requested.serifHeading, FONTS.sans) : FONTS.sans,
      serifAccent: style === 'serif' ? fontName(requested.serifAccent, FONTS.serif) : FONTS.serif,
      compact: style === 'compact' ? fontName(requested.compact, FONTS.sans) : FONTS.sans
    };
    const plan = [];
    cards.forEach((card, cardIndex) => {
      if (card.end <= card.start || !card.words.length) return;
      const words = card.words;
      const compact = style === 'compact';
      const serif = style === 'serif';
      const pivot = serif
        ? clamp(Math.ceil(words.length * 0.42), 1, Math.max(1, words.length - 1))
        : Math.min(3, words.length);
      const font = serif ? fonts.serifHeading : compact ? fonts.compact : fonts.headline;
      const firstLineSize = serif ? 120 : compact ? 88 : 166;
      const secondLineSize = serif ? 157 : firstLineSize;
      const blockY = serif ? 0.27 : compact ? 0.72 : 0.32;
      const addLine = (first, last, appearance) => {
        if (first >= last) return;
        const firstState = wordReveal ? first : last - 1;
        for (let index = firstState; index < last; index++) {
          const start = wordReveal ? Math.max(card.start, words[index].start) : card.start;
          const end = wordReveal && index + 1 < last
            ? Math.min(card.end, words[index + 1].start) : card.end;
          if (end <= start) continue;
          const text = words.slice(first, index + 1).map(word => word.text).join(' ');
          plan.push({ cardIndex, start, end, text, align: 0, ...appearance });
        }
      };
      addLine(0, pivot, {
        layer: 0, font, size: firstLineSize, color: WHITE,
        x: serif ? 0.10 : compact ? 0.14 : 0.12,
        y: blockY,
        emphasis: style === 'headline' ? words[0].text : null,
        emphasisFont: fonts.headlineEmphasis
      });
      addLine(pivot, words.length, {
        layer: 1, font: serif ? fonts.serifAccent : font,
        size: secondLineSize, color: serif ? GOLD : WHITE,
        x: serif ? 0.19 : compact ? 0.14 : 0.12,
        y: blockY,
        lineAdvance: Math.max(firstLineSize, secondLineSize) * 1.06
      });
    });
    return plan;
  }

  // Premiere's UXP runtime does not expose the browser TextEncoder global.
  // Encode by code point so accented text, Indic scripts, and emoji survive
  // both the MOGRT's ZIP entry names and its JSON/XML payloads.
  function utf8(s) {
    const out = [];
    for (let i = 0; i < s.length; i++) {
      let cp = s.charCodeAt(i);
      if (cp >= 0xD800 && cp <= 0xDBFF) {
        const low = i + 1 < s.length ? s.charCodeAt(i + 1) : 0;
        if (low >= 0xDC00 && low <= 0xDFFF) {
          cp = 0x10000 + ((cp - 0xD800) << 10) + (low - 0xDC00);
          i++;
        } else cp = 0xFFFD;
      } else if (cp >= 0xDC00 && cp <= 0xDFFF) cp = 0xFFFD;
      if (cp < 0x80) out.push(cp);
      else if (cp < 0x800) out.push(0xC0 | (cp >> 6), 0x80 | (cp & 0x3F));
      else if (cp < 0x10000) out.push(0xE0 | (cp >> 12), 0x80 | ((cp >> 6) & 0x3F), 0x80 | (cp & 0x3F));
      else out.push(0xF0 | (cp >> 18), 0x80 | ((cp >> 12) & 0x3F),
        0x80 | ((cp >> 6) & 0x3F), 0x80 | (cp & 0x3F));
    }
    return Uint8Array.from(out);
  }
  function utf16le(s) {
    const out = new Uint8Array(s.length * 2);
    for (let i = 0; i < s.length; i++) { const c = s.charCodeAt(i); out[2 * i] = c & 255; out[2 * i + 1] = c >>> 8; }
    return out;
  }
  function bytesToBase64(bytes) {
    const table = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
    let result = '';
    for (let i = 0; i < bytes.length; i += 3) {
      const a = bytes[i], b = i + 1 < bytes.length ? bytes[i + 1] : 0, c = i + 2 < bytes.length ? bytes[i + 2] : 0;
      result += table[a >>> 2] + table[((a & 3) << 4) | (b >>> 4)] +
        (i + 1 < bytes.length ? table[((b & 15) << 2) | (c >>> 6)] : '=') +
        (i + 2 < bytes.length ? table[c & 63] : '=');
    }
    return result;
  }
  function base64ToBytes(s) {
    const table = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
    const clean = s.replace(/\s/g, '');
    const out = [];
    for (let i = 0; i < clean.length; i += 4) {
      const a = table.indexOf(clean[i]), b = table.indexOf(clean[i + 1]);
      const c = clean[i + 2] === '=' ? 0 : table.indexOf(clean[i + 2]);
      const d = clean[i + 3] === '=' ? 0 : table.indexOf(clean[i + 3]);
      out.push((a << 2) | (b >>> 4));
      if (clean[i + 2] !== '=') out.push(((b & 15) << 4) | (c >>> 2));
      if (clean[i + 3] !== '=') out.push(((c & 3) << 6) | d);
    }
    return Uint8Array.from(out);
  }
  function join(chunks) {
    const size = chunks.reduce((n, x) => n + x.length, 0);
    const out = new Uint8Array(size); let offset = 0;
    chunks.forEach(chunk => { out.set(chunk, offset); offset += chunk.length; });
    return out;
  }
  const crcTable = (() => {
    const table = new Uint32Array(256);
    for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; table[n] = c >>> 0; }
    return table;
  })();
  function crc32(bytes) {
    let c = 0xFFFFFFFF;
    for (const byte of bytes) c = crcTable[(c ^ byte) & 255] ^ (c >>> 8);
    return (c ^ 0xFFFFFFFF) >>> 0;
  }
  function le16(n) { return Uint8Array.of(n & 255, (n >>> 8) & 255); }
  function le32(n) { return Uint8Array.of(n & 255, (n >>> 8) & 255, (n >>> 16) & 255, (n >>> 24) & 255); }

  function gzipStored(bytes) {
    const blocks = [Uint8Array.of(31, 139, 8, 0, 0, 0, 0, 0, 0, 3)];
    for (let at = 0; at < bytes.length; at += 65535) {
      const chunk = bytes.subarray(at, at + 65535), final = at + chunk.length >= bytes.length;
      blocks.push(Uint8Array.of(final ? 1 : 0), le16(chunk.length), le16(~chunk.length & 65535), chunk);
    }
    if (!bytes.length) blocks.push(Uint8Array.of(1, 0, 0, 255, 255));
    blocks.push(le32(crc32(bytes)), le32(bytes.length));
    return join(blocks);
  }

  function zipStored(entries) {
    const locals = [], central = []; let offset = 0;
    entries.forEach(entry => {
      const name = utf8(entry.name), data = entry.data instanceof Uint8Array ? entry.data : new Uint8Array(entry.data);
      const crc = crc32(data);
      const local = join([le32(0x04034B50), le16(20), le16(0x0800), le16(0), le16(0), le16(0),
        le32(crc), le32(data.length), le32(data.length), le16(name.length), le16(0), name, data]);
      locals.push(local);
      central.push(join([le32(0x02014B50), le16(20), le16(20), le16(0x0800), le16(0), le16(0), le16(0),
        le32(crc), le32(data.length), le32(data.length), le16(name.length), le16(0), le16(0), le16(0),
        le16(0), le32(0), le32(offset), name]));
      offset += local.length;
    });
    const directory = join(central);
    return join([...locals, directory, le32(0x06054B50), le16(0), le16(0), le16(entries.length),
      le16(entries.length), le32(directory.length), le32(offset), le16(0)]);
  }

  function uuid() {
    return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, c => {
      const n = Math.floor(Math.random() * 16); return (c === 'x' ? n : (n & 3) | 8).toString(16);
    });
  }
  function escapeXml(s) { return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;'); }
  function setStyle(style, key, values) { if (style[key]) style[key].mParamValues = values; }

  function makeMogrt(assets, spec) {
    const definition = JSON.parse(JSON.stringify(assets.definition));
    const frameWidth = spec.frameWidth == null ? 1920 : Number(spec.frameWidth);
    const frameHeight = spec.frameHeight == null ? 1080 : Number(spec.frameHeight);
    if (!Number.isInteger(frameWidth) || !Number.isInteger(frameHeight) ||
        frameWidth < 320 || frameHeight < 240 || frameWidth > 8192 || frameHeight > 8192) {
      throw new Error('The active sequence has an unsupported frame size.');
    }
    const title = `Caption Studio ${spec.cardIndex + 1} · ${spec.styleName || 'Caption'} · ${spec.text.slice(0, 48)}`;
    definition.capsuleID = uuid();
    definition.capsuleName = title;
    definition.description = 'Caption Studio by Kartikey Yadav | https://www.linkedin.com/in/kartikey-yadav-a84749215/';
    (definition.capsuleNameLocalized?.strDB || []).forEach(item => { item.str = title; });
    const templateControl = definition.clientControls?.find(control => control.type === 6);
    // Premiere binds exposed text controls in the serialized layer order.
    const textLayers = spec.layers ? spec.layers.slice().reverse() : [spec];
    const fontNames = [...new Set(textLayers.flatMap(layer =>
      [layer.font, layer.emphasis && (layer.emphasisFont || FONTS.sansItalic)].filter(Boolean)))];
    // Adobe's font preflight reads this list before opening and rendering a graphic.
    definition.usedFontsLocalized = { en_US: fontNames };
    if (!templateControl) throw new Error('Adobe Basic Title has no exposed text control.');
    const shapes = [
      ...(spec.plates || []).map(plate => ({ name: 'White backdrop', points: rectangle(plate) })),
      ...(spec.doodles || [])
    ];
    const shapeControls = shapes.map((shape, index) => ({
      id: String(3 + textLayers.length + index), type: 8, hidden: true, canAnimate: false,
      uiName: { strDB: [{ localeString: 'en_US', str: 'LayerName' }] },
      uiSuffix: { strDB: [] }, uiToolTip: { strDB: [] },
      value: { strDB: [{ localeString: 'en_US', str: shape.name }] }
    }));
    const wordControls = textLayers.map((layer, index) => {
      const control = JSON.parse(JSON.stringify(templateControl));
      control.id = String(3 + index);
      if (spec.layers && control.fonteditinfo) {
        Object.assign(control.fonteditinfo, {
          capPropFontEdit: true, fontEditValue: layer.font
        });
      }
      if (spec.layers) {
        control.uiName.strDB.forEach(item => { item.str = `${textLayers.length - index}. ${layer.text}`; });
      }
      control.value.strDB.forEach(item => { item.str = layer.text; });
      return control;
    });
    definition.clientControls = [...wordControls, ...shapeControls];
    let xml = assets.xml;
    // Every title needs its own sequence identity. This ID is stored in both
    // definition.json and project.prgraphic; changing only one makes a blank
    // title, while reusing it across titles can make Premiere dereference null.
    const source = definition.sourceInfoLocalized && definition.sourceInfoLocalized.en_US;
    if (!source || !source.id || !xml.includes(source.id)) {
      throw new Error('Adobe Basic Title has no matching source sequence ID.');
    }
    const newSourceId = uuid();
    xml = xml.split(source.id).join(newSourceId);
    source.id = newSourceId;
    // Match the native graphic canvas to the active sequence. A fixed 1080p
    // graphic gets resampled in HD/4K and can look soft, especially in preview.
    source.framesize.size.x = frameWidth;
    source.framesize.size.y = frameHeight;
    xml = xml.split('0,0,1920,1080').join(`0,0,${frameWidth},${frameHeight}`);
    xml = xml.split('0,0,720,480').join(`0,0,${frameWidth},${frameHeight}`);
    xml = xml.split('<PixelAspectRatio>10,11</PixelAspectRatio>')
      .join('<PixelAspectRatio>1,1</PixelAspectRatio>');
    const fontScale = Math.min(frameWidth / 1920, frameHeight / 1080);
    xml = spec.layers ? assembleLayers(xml, assets, spec, shapes) : styleText(xml, {
      ...spec,
      size: spec.size * fontScale,
      y: spec.y + (spec.lineAdvance || 0) * fontScale / frameHeight
    });
    const nested = zipStored([{ name: assets.projectName.trim(), data: gzipStored(utf8(xml)) }]);
    return zipStored([
      { name: 'definition.json', data: utf8(JSON.stringify(definition)) },
      { name: 'project.prgraphic', data: nested },
      { name: 'thumb.png', data: assets.thumb }
    ]);
  }

  function setPayload(xml, bytes) {
    const hash = uuid().slice(0, -8) + (bytes.length + 12).toString(16).padStart(8, '0');
    return xml.replace(/(<StartKeyframeValue[^>]*BinaryHash=")[^"]+("[^>]*>)[\s\S]*?(<\/StartKeyframeValue>)/,
      (_, open, attributes, close) => open + hash + attributes + bytesToBase64(bytes) + close);
  }

  function positionLayer(xml, x, y) {
    const position = /(<Name>Position<\/Name>[\s\S]*?<StartKeyframe>[^,]*,)[^,]*,[^,]*/;
    if (!position.test(xml)) throw new Error('Adobe title has no Position control.');
    return xml.replace(position, (_, before) => `${before}${x},${y}`);
  }

  function decodeTextPayload(value) {
    const raw = base64ToBytes(value);
    if (raw.length < 8) throw new Error('Adobe title data is invalid.');
    let text = '';
    for (let i = 8; i + 1 < raw.length; i += 2) text += String.fromCharCode(raw[i] | raw[i + 1] << 8);
    return JSON.parse(text);
  }

  function encodeTextPayload(value) {
    const bytes = utf16le(JSON.stringify(value));
    return join([le32(bytes.length), le32(0), bytes]);
  }

  function styleText(xml, spec) {
    const match = /<Name>Source Text<\/Name>[\s\S]*?<StartKeyframeValue[^>]*>([\s\S]*?)<\/StartKeyframeValue>/.exec(xml);
    if (!match) throw new Error('Adobe Basic Title is missing its editable Source Text field.');
    const data = decodeTextPayload(match[1]);
    const text = data.mTextParam;
    const style = text.mStyleSheet;
    text.mAlignment = spec.align ?? 0;
    // Keep the source text and exposed control identical. Premiere renders an
    // empty graphic when only one of these two text fields is changed.
    style.mText = spec.text;
    setStyle(style, 'mFontName', [[0, spec.font]]);
    setStyle(style, 'mFontSize', [[0, Math.round(spec.size * 100) / 100]]);
    setStyle(style, 'mFillColor', [[0, spec.color]]);
    setStyle(style, 'mFauxBold', [[0, false]]);
    setStyle(style, 'mFauxItalic', [[0, false]]);
    if (spec.emphasis && spec.text.startsWith(spec.emphasis)) {
      const offset = spec.emphasis.length;
      setStyle(style, 'mFontName', [[0, spec.emphasisFont || FONTS.sansItalic], [offset, spec.font]]);
    }
    if (spec.stroke) {
      setStyle(style, 'mStrokeColor', [[0, 0x101010]]);
      setStyle(style, 'mStrokeVisible', [[0, true]]);
      setStyle(style, 'mStrokeWidth', [[0, spec.stroke]]);
    }
    text.mShadowVisible = spec.shadow ?? text.mShadowVisible;
    const payload = encodeTextPayload(data);
    // Only replace Source Text, since the full base document can contain other
    // arbitrary data fields. Each layer supplies its own text payload.
    xml = xml.replace(match[0], source => setPayload(source, payload));
    xml = xml.replace('<InstanceName>Your Title Here</InstanceName>', () =>
      `<InstanceName>${escapeXml(spec.text)}</InstanceName>`);
    return positionLayer(xml, spec.x, spec.y);
  }

  function xmlObject(xml, id) {
    const match = new RegExp(`<(\\w+) ObjectID="${id}"[^>]*>[\\s\\S]*?</\\1>`).exec(xml);
    if (!match) throw new Error(`Adobe graphic has a missing layer object (${id}).`);
    return match[0];
  }

  function wordOpacity(parameter, frameOffset, frameDuration, sourceIn) {
    if (!(frameOffset > 0)) return parameter;
    const reveal = sourceIn + frameOffset * frameDuration;
    const hold = reveal - frameDuration;
    const key = (at, value) => `${at},${value}.,0,0,0,0.16666666666666666,0,0.16666666666666666;`;
    const keys = key(sourceIn, 0) + (hold > sourceIn ? key(hold, 0) : '') + key(reveal, 100);
    return parameter.replace('<IsTimeVarying>false</IsTimeVarying>', '<IsTimeVarying>true</IsTimeVarying>')
      .replace(/(<StartKeyframe>[^,]*,)100\./, (_, prefix) => prefix + '0.')
      .replace('</StartKeyframe>', `</StartKeyframe><Keyframes>${keys}</Keyframes>`);
  }

  function setNativeKeys(parameter, keys) {
    return parameter.replace('<IsTimeVarying>false</IsTimeVarying>', '<IsTimeVarying>true</IsTimeVarying>')
      .replace('</StartKeyframe>', `</StartKeyframe><Keyframes>${keys.join('')}</Keyframes>`);
  }

  function slideWord(position, opacity, layer, spec, sourceIn) {
    const start = layer.revealFrame;
    const duration = layer.slideFrames;
    const distance = Math.min(0.025, layer.size * 0.29 / spec.frameHeight);
    const ticks = frame => sourceIn + frame * spec.ticksPerFrame;
    const pointKeys = [];
    const opacityKeys = start ? [`${ticks(0)},0.,0,0,0,0.16666666666666666,0,0.16666666666666666;`] : [];
    // Sample a short ease-out at every frame so Premiere can interpolate the
    // native keyframes without a separate effect or extra timeline graphics.
    for (let i = 0; i <= duration; i++) {
      const progress = i / duration;
      const remaining = (1 - progress) ** 3;
      const y = layer.y + distance * remaining;
      const alpha = 100 * progress * progress * (3 - 2 * progress);
      const at = ticks(start + i);
      pointKeys.push(`${at},${layer.x},${y},0,0,0,0.16666666666666666,0,0.16666666666666666,5,4,0,0,0,0;`);
      opacityKeys.push(`${at},${alpha.toFixed(4)},0,0,0,0.16666666666666666,0,0.16666666666666666;`);
    }
    return [
      setNativeKeys(positionLayer(position, layer.x, layer.y + distance), pointKeys),
      setNativeKeys(opacity.replace(/(<StartKeyframe>[^,]*,)100\./, (_, prefix) => prefix + '0.'), opacityKeys)
    ];
  }

  function rectangle({ left, top, width, height }) {
    return [[left, top], [left + width, top], [left + width, top + height], [left, top + height]];
  }

  function shapePath(points) {
    // Each vector knot contains flags and three pairs of coordinates.
    // Coincident handles make each segment straight.
    const bytes = new Uint8Array(9 + points.length * 28);
    const view = new DataView(bytes.buffer);
    view.setUint32(0, 2, true);
    view.setUint32(4, points.length, true);
    points.forEach(([x, y], index) => {
      for (let handle = 0; handle < 3; handle++) {
        const offset = 12 + index * 28 + handle * 8;
        view.setFloat32(offset, x, true);
        view.setFloat32(offset + 4, y, true);
      }
    });
    bytes[bytes.length - 1] = 1;
    return bytes;
  }

  function assembleLayers(xml, assets, spec, shapes) {
    const baseText = xmlObject(xml, 71);
    const paramIds = filter => Array.from(filter.matchAll(/<Param Index="\d+" ObjectRef="(\d+)"/g),
      match => Number(match[1]));
    const originalParams = paramIds(baseText).map(id => xmlObject(xml, id));
    const sourceIn = Number(/<InPoint>(\d+)<\/InPoint>/.exec(xmlObject(xml, 72))?.[1]);
    if (!Number.isSafeInteger(sourceIn)) throw new Error('Adobe title has no graphics source start.');
    let nextObjectId = Math.max(...Array.from(xml.matchAll(/ObjectID="(\d+)"/g), match => Number(match[1]))) + 1;
    const effects = [];
    const appended = [];
    function append(effect, ids, params) {
      const newIds = new Map(ids.map(id => [id, nextObjectId++]));
      effects.push(newIds.get(ids[0]));
      const componentId = 8 + effects.length - 1;
      const rename = block => block.replace(/(ObjectID|ObjectRef)="(\d+)"/g, (original, field, id) =>
        newIds.has(Number(id)) ? `${field}="${newIds.get(Number(id))}"` : original);
      appended.push(rename(effect.replace(/<ID>\d+<\/ID>/, `<ID>${componentId}</ID>`)),
        ...params.map(rename));
    }

    // Text goes before the backdrop shapes in the component chain so it renders above them.
    for (const layer of spec.layers.slice().reverse()) {
      const styled = styleText([baseText, ...originalParams].join('\n'), layer);
      const params = paramIds(baseText).map(id => xmlObject(styled, id));
      if (layer.slideFrames > 0) {
        [params[2], params[7]] = slideWord(params[2], params[7], layer, spec, sourceIn);
      } else {
        params[7] = wordOpacity(params[7], layer.revealFrame, spec.ticksPerFrame, sourceIn);
      }
      append(xmlObject(styled, 71), [71, ...paramIds(baseText)], params);
    }

    for (const shape of shapes) {
      const effect = xmlObject(assets.plateXML, 74).replace('<InstanceName>Line Upper</InstanceName>',
        () => `<InstanceName>${escapeXml(shape.name)}</InstanceName>`);
      const shapeIds = paramIds(effect);
      const shapeParams = shapeIds.map(id => xmlObject(assets.plateXML, id));
      shapeParams[0] = setPayload(shapeParams[0], shapePath(shape.points));
      if (shape.color != null) {
        const rawAppearance = /<StartKeyframeValue[^>]*>([\s\S]*?)<\/StartKeyframeValue>/.exec(shapeParams[1]);
        const appearance = decodeTextPayload(rawAppearance[1]);
        appearance.mStyle.mFillColor = shape.color;
        shapeParams[1] = setPayload(shapeParams[1], encodeTextPayload(appearance));
      }
      shapeParams[3] = positionLayer(shapeParams[3], 0, 0);
      shapeParams[8] = wordOpacity(shapeParams[8], shape.revealFrame, spec.ticksPerFrame, sourceIn);
      append(effect, [74, ...shapeIds], shapeParams);
    }

    const chain = xmlObject(xml, 65);
    const components = effects.map((id, index) => `<Component Index="${index}" ObjectRef="${id}"/>`);
    xml = xml.replace(chain, () => chain
      .replace('<Component Index="0" ObjectRef="71"/>', components.join('\n'))
      .replace('<MZ.ComponentChain.ActiveComponentID>7</MZ.ComponentChain.ActiveComponentID>',
        `<MZ.ComponentChain.ActiveComponentID>${8 + effects.length - 1}</MZ.ComponentChain.ActiveComponentID>`));
    xml = xml.replace(baseText, () => appended.join('\n'));
    originalParams.forEach(parameter => { xml = xml.replace(parameter, ''); });
    return xml;
  }

  return { normalizeTranscript, romanizeText, romanizeWords, mapClipWords, cardsFromWords, planCards, makeMogrt, zipStored,
    _test: { crc32, gzipStored, utf8, bytesToBase64, base64ToBytes, splitSerif } };
});
