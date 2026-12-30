// ShabadArth - api/reflect.js
// Rule: Gurbani text, Ang, Raag, author and Rahao come ONLY from BaniDB.
// Gemini writes meanings for those exact lines. It never supplies Gurbani.

export const config = { maxDuration: 60 };

const API = 'https://api.banidb.com/v2';
const SOURCES = ['G', 'D', 'B', 'A', 'S'];
const MODELS = ['gemini-3.5-flash-lite', 'gemini-3.1-flash-lite'];
const LANGS = ['English', 'Hindi', 'Punjabi', 'Hinglish'];
const MAX_INPUT = 600;
const MAX_LINES = 60;

// ---------------------------------------------------------------- helpers

async function fetchJson(url, options = {}, ms = 8000) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), ms);
  try {
    const r = await fetch(url, { ...options, signal: ctrl.signal });
    if (!r.ok) {
      const e = new Error('HTTP ' + r.status);
      e.status = r.status;
      throw e;
    }
    return await r.json();
  } finally {
    clearTimeout(timer);
  }
}

// ---------------------------------------------------------------- find the Shabad

async function search(q, type) {
  const j = await fetchJson(`${API}/search/${encodeURIComponent(q)}?searchtype=${type}&results=100`);
  return (j.verses || []).filter(v => SOURCES.includes(v.source?.sourceId));
}

const devToGur = s => s
  .replace(/[\u0901-\u094D]/g, c => String.fromCharCode(c.charCodeAt(0) + 0x100))
  .replace(/[\u0A36\u0A37]/g, 'ਸ');

// Gurmukhi consonants only, so small spelling differences do not matter
const gurKey = s => s.normalize('NFD').replace(/ਰਹਾਉ/g, '').replace(/[^\u0A05-\u0A39]/g, '');

function firstGur(word) {
  const c = (word.normalize('NFD').match(/[\u0A05-\u0A39\u0A72\u0A73]/) || [''])[0];
  if (!c) return '';
  if ('ਉਊਓੳ'.includes(c)) return 'ੳ';
  if ('ਅਆਐਔ'.includes(c)) return 'ਅ';
  if ('ਇਈਏੲ'.includes(c)) return 'ੲ';
  return c;
}

// Roman consonant skeleton, so "khushian" and "khuseeaa" compare well
const romKey = s => s.toLowerCase()
  .replace(/\|\|.*$/, '').replace(/\(n\)/g, 'n')
  .replace(/chh/g, 'c').replace(/ch/g, 'c').replace(/ph/g, 'f').replace(/sh/g, 's')
  .replace(/([kgjtdb])h/g, '$1').replace(/[vw]/g, 'b').replace(/z/g, 'j')
  .replace(/[^a-z ]/g, '').split(/\s+/)
  .map(w => w && (/^[aeiou]/.test(w) ? 'a' : '') + w.replace(/[aeiouy]/g, ''))
  .join('').replace(/(.)\1+/g, '$1');

function lev(a, b) {
  let p = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const c = [i];
    for (let j = 1; j <= b.length; j++) {
      c[j] = Math.min(p[j] + 1, c[j - 1] + 1, p[j - 1] + (a[i - 1] !== b[j - 1] ? 1 : 0));
    }
    p = c;
  }
  return p[b.length];
}

function similarity(q, t) {
  if (!q || !t) return 0;
  if (t.length <= q.length) return 1 - lev(q, t) / q.length;
  let best = 0;
  for (let s = 0; s <= t.length - q.length + 1; s++) {
    for (const d of [-1, 0, 1]) {
      const w = t.slice(s, s + q.length + d);
      if (w) best = Math.max(best, 1 - lev(q, w) / Math.max(q.length, w.length));
    }
  }
  return best;
}

const ROM = [
  [/^chh/, 'ਛ'], [/^ch/, 'ਚਛ'], [/^kh/, 'ਖ'], [/^gh/, 'ਘ'], [/^jh/, 'ਝ'], [/^th/, 'ਥਠ'],
  [/^dh/, 'ਧਦਢ'], [/^(ph|f)/, 'ਫ'], [/^bh/, 'ਭ'], [/^s/, 'ਸ'], [/^[kq]/, 'ਕਖ'], [/^g/, 'ਗ'],
  [/^[jz]/, 'ਜ'], [/^t/, 'ਤਟਥ'], [/^d/, 'ਦਡਧ'], [/^n/, 'ਨ'], [/^p/, 'ਪ'], [/^b/, 'ਬਵ'],
  [/^[vw]/, 'ਵਬ'], [/^m/, 'ਮ'], [/^y/, 'ਯਜ'], [/^r/, 'ਰ'], [/^l/, 'ਲ'], [/^h/, 'ਹ'],
  [/^a/, 'ਅ'], [/^[ie]/, 'ੲ'], [/^[uo]/, 'ੳ']
];

const combos = words => words.reduce((acc, w) => {
  const opts = (ROM.find(([re]) => re.test(w)) || [null, ''])[1];
  return acc.flatMap(x => [...opts].map(c => x + c));
}, ['']).slice(0, 16);

function bestPerShabad(list) {
  const m = new Map();
  for (const x of list.sort((a, b) => b.score - a.score)) {
    if (!m.has(x.v.shabadId)) m.set(x.v.shabadId, x);
  }
  return [...m.values()];
}

async function findByLine(input) {
  let line = input;
  const dev = /[\u0900-\u097F]/.test(line);
  const gur = /[\u0A00-\u0A7F]/.test(line);
  let q, key, plan, min;

  if (dev || gur) {
    if (dev) line = devToGur(line);
    const words = line.replace(/[\u0964\u0965|\d\u0A66-\u0A6F]/g, ' ').split(/\s+/).filter(w => firstGur(w));
    const L = words.map(firstGur).join('');
    if (L.length < 2) return [];
    const vb = s => [...new Set([s, s.replace(/ਵ/g, 'ਬ'), s.replace(/ਬ/g, 'ਵ')])];
    q = gurKey(line);
    key = v => gurKey(v.verse.unicode);
    plan = [[vb(L.slice(0, 7)), 0], [vb(L.slice(0, 4)), 0], [vb(L.slice(0, 3)), 0], [vb(L.slice(0, 5)), 1], [vb(L.slice(1, 5)), 1]];
    min = 0.75;
  } else {
    const words = line.toLowerCase().replace(/[^a-z\s]/g, ' ').split(/\s+/).filter(Boolean);
    if (words.length < 2) return [];
    q = romKey(words.join(' '));
    key = v => romKey(v.transliteration?.english || '');
    plan = [[combos(words.slice(0, 4)), 0], [combos(words.slice(0, 3)), 0], [combos(words.slice(1, 4)), 1]];
    min = 0.72;
  }
  if (q.length < 3) return [];

  let failures = 0, calls = 0;
  for (const [letters, type] of plan) {
    const list = letters.filter(l => l.length >= 2);
    if (!list.length) continue;
    calls += list.length;
    const found = (await Promise.all(list.map(l => search(l, type).catch(() => { failures++; return []; })))).flat();
    const scored = bestPerShabad(found.map(v => ({ v, score: similarity(q, key(v)) })).filter(x => x.score >= min));
    if (scored.length) return scored;
  }
  // "Not found" is only honest if the database actually answered
  if (calls && failures === calls) throw new Error('Gurbani database unavailable');
  return [];
}

// Everyday theme words, searched in the published English translation
const THEMES = {
  krodh: 'anger', gussa: 'anger', anger: 'anger', dukh: 'suffering', stress: 'anxiety', tension: 'anxiety',
  chinta: 'anxiety', anxiety: 'anxiety', worry: 'anxiety', darr: 'fear', dar: 'fear', fear: 'fear',
  lobh: 'greed', greed: 'greed', ahankar: 'ego', haumai: 'ego', ego: 'ego', prem: 'love', pyar: 'love',
  love: 'love', shanti: 'peace', sukoon: 'peace', peace: 'peace', seva: 'service', service: 'service',
  shukrana: 'grateful', gratitude: 'grateful', vaid: 'physician', doctor: 'physician',
  sangat: 'company of the holy', simran: 'meditate', ardas: 'prayer', prayer: 'prayer', family: 'family'
};

async function findByTheme(text) {
  const word = text.toLowerCase().replace(/[^a-z\s]/g, '').trim();
  const term = THEMES[word];
  if (!term) return [];
  const hits = (await search(term, 3)).filter(v =>
    v.source.sourceId === 'G' && new RegExp('\\b' + term + '\\b', 'i').test(v.translation?.en?.bdb || ''));
  return bestPerShabad(hits.map(v => ({ v, score: 1 }))).slice(0, 5);
}

const lineRoman = v => (v.transliteration?.english || '').replace(/\(n\)/g, 'n').replace(/\s*\|\|.*$/, '').trim();

function describeSource(info) {
  const place = info.pageNo ? `${info.source?.sourceId === 'G' ? 'Ang' : 'Page'} ${info.pageNo}` : '';
  return [info.source?.english, place, info.raag?.english, info.writer?.english, `#${info.shabadId}`]
    .filter(Boolean).join(' · ');
}

const toChoice = ({ v }) => ({
  title: lineRoman(v),
  source: describeSource(v),
  summary: `${v.verse.unicode} ${v.translation?.en?.bdb || ''}`.trim()
});

// ---------------------------------------------------------------- build the result

const isHeading = t => /ਮਹਲਾ|ਮਃ|ਪ੍ਰਸਾਦਿ/.test(t) && !/ਸਤਿ ਨਾਮੁ/.test(t);

// The Rahao unit is every line since the previous numbered stanza, up to the line marked Rahao
function markRahao(lines) {
  let start = 0;
  lines.forEach((l, i) => {
    if (l.heading) { start = i + 1; return; }
    if (/ਰਹਾਉ/.test(l.text)) for (let k = start; k <= i; k++) lines[k].rahao = true;
    if (/॥[੦-੯]+॥|ਰਹਾਉ/.test(l.text)) start = i + 1;
  });
}

function dbMeaning(v, lang) {
  const t = v.translation || {};
  if (lang === 'Hindi') return t.hi?.ss || t.hi?.sts || t.en?.bdb || '';
  if (lang === 'Punjabi') return t.pu?.ss?.unicode || t.pu?.bdb?.unicode || t.en?.bdb || '';
  return t.en?.bdb || t.en?.ssk || '';
}

async function loadShabad(id) {
  const j = await fetchJson(`${API}/shabads/${id}`);
  const verses = j.verses || [];
  if (!verses.length || !j.shabadInfo) return null;
  const lines = verses.slice(0, MAX_LINES).map(v => ({
    v, text: v.verse.unicode, heading: isHeading(v.verse.unicode), rahao: false
  }));
  markRahao(lines);
  return { info: { ...j.shabadInfo, shabadId: id }, lines, cut: verses.length > MAX_LINES };
}

const LANGUAGE_RULE = {
  English: 'clear, warm, reverent English',
  Hindi: 'clear, warm, reverent Hindi in Devanagari script',
  Punjabi: 'clear, warm, reverent Punjabi in Gurmukhi script',
  Hinglish: 'natural, warm, respectful Hinglish (Hindi written in Roman letters)'
};

async function gemini(prompt, schema, deadline) {
  const apiKey = process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY;
  if (!apiKey) throw new Error('No Gemini key configured');
  let last = new Error('Gemini unavailable');
  for (const model of MODELS) {
    for (let attempt = 0; attempt < 2; attempt++) {
      const left = deadline - Date.now();
      if (left < 4000) throw last;
      try {
        const j = await fetchJson(
          `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`,
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', 'x-goog-api-key': apiKey },
            body: JSON.stringify({
              contents: [{ parts: [{ text: prompt }] }],
              generationConfig: { responseMimeType: 'application/json', responseSchema: schema, temperature: 0.2 }
            })
          },
          Math.min(left, 25000)
        );
        return JSON.parse(j.candidates[0].content.parts[0].text);
      } catch (e) {
        last = e;
        if (e.status && ![429, 500, 502, 503, 504].includes(e.status)) break;
        await new Promise(r => setTimeout(r, 700 * (attempt + 1)));
      }
    }
  }
  throw last;
}

const cache = new Map();

async function explain(shabad, lang, deadline) {
  const cacheKey = shabad.info.shabadId + ':' + lang;
  if (cache.has(cacheKey)) return cache.get(cacheKey);
  const body = shabad.lines
    .map((l, i) => l.heading ? null :
      `${i}. ${l.text}\n   Punjabi: ${l.v.translation?.pu?.ss?.unicode || '-'}\n   English: ${l.v.translation?.en?.bdb || '-'}`)
    .filter(Boolean).join('\n');
  const prompt = `You explain Gurbani with humility. Below is a complete, verified Shabad with published translations.
Write in ${LANGUAGE_RULE[lang]}.
Rules:
- Explain ONLY these lines. Stay close to the published translations.
- Do not quote, add or rewrite any Gurbani line. Do not mention an Ang, Raag or author.
- Do not promise cures, wealth or results.
- "saransh": the message of the whole Shabad in 2 short paragraphs.
- "lines": one entry per numbered line, with the same number in "i". "arth" is the literal meaning. "bhav" is the deeper meaning in 1 or 2 sentences.

${body}`;
  const schema = {
    type: 'OBJECT',
    properties: {
      saransh: { type: 'STRING' },
      lines: {
        type: 'ARRAY',
        items: {
          type: 'OBJECT',
          properties: { i: { type: 'INTEGER' }, arth: { type: 'STRING' }, bhav: { type: 'STRING' } },
          required: ['i', 'arth', 'bhav']
        }
      }
    },
    required: ['saransh', 'lines']
  };
  const out = await gemini(prompt, schema, deadline);
  if (!out?.saransh || !Array.isArray(out.lines)) throw new Error('Incomplete meaning');
  if (cache.size > 300) cache.delete(cache.keys().next().value);
  cache.set(cacheKey, out);
  return out;
}

const NOTE = {
  English: 'Gurbani text: BaniDB. Meaning is AI-assisted; please verify with a trusted scholar.',
  Hindi: 'गुरबाणी पाठ: BaniDB. अर्थ AI की सहायता से लिखा गया है; कृपया किसी जानकार से पुष्टि करें।',
  Punjabi: 'ਗੁਰਬਾਣੀ ਪਾਠ: BaniDB. ਅਰਥ AI ਦੀ ਮਦਦ ਨਾਲ ਲਿਖੇ ਗਏ ਹਨ; ਕਿਰਪਾ ਕਰਕੇ ਕਿਸੇ ਜਾਣਕਾਰ ਤੋਂ ਪੁਸ਼ਟੀ ਕਰੋ।',
  Hinglish: 'Gurbani text: BaniDB. Arth AI ki madad se likha gaya hai; kripya kisi jaankaar se verify karein.'
};
const FALLBACK = {
  English: 'The detailed explanation is not available right now. The Gurbani text and a published translation are shown below.',
  Hindi: 'विस्तृत अर्थ अभी उपलब्ध नहीं है। नीचे गुरबाणी पाठ और प्रकाशित अनुवाद दिया गया है।',
  Punjabi: 'ਵਿਸਥਾਰ ਨਾਲ ਅਰਥ ਇਸ ਵੇਲੇ ਉਪਲਬਧ ਨਹੀਂ ਹਨ। ਹੇਠਾਂ ਗੁਰਬਾਣੀ ਪਾਠ ਅਤੇ ਪ੍ਰਕਾਸ਼ਿਤ ਅਨੁਵਾਦ ਹੈ।',
  Hinglish: 'Detailed arth abhi available nahi hai. Neeche Gurbani text aur published English translation diya gaya hai.'
};
const HEADING = {
  English: 'Heading: names the Raag, author or invocation.', Hindi: 'शीर्षक: राग, रचयिता या मंगलाचरण।',
  Punjabi: 'ਸਿਰਲੇਖ: ਰਾਗ, ਰਚਨਾਕਾਰ ਜਾਂ ਮੰਗਲਾਚਰਨ।', Hinglish: 'Heading: Raag, rachna karne wale ya mangalacharan.'
};

async function buildReflection(id, lang, deadline) {
  const shabad = await loadShabad(id);
  if (!shabad) return null;
  let ai = null;
  try { ai = await explain(shabad, lang, deadline); } catch (e) { console.error('Meaning failed:', e.message); }
  const byIndex = new Map((ai?.lines || []).map(l => [l.i, l]));
  const main = shabad.lines.find(l => l.rahao) || shabad.lines.find(l => !l.heading) || shabad.lines[0];
  return {
    title: lineRoman(main.v),
    source: describeSource(shabad.info),
    theme: shabad.info.raag?.english || '',
    coreMessage: [ai ? ai.saransh : FALLBACK[lang], shabad.cut ? `(First ${MAX_LINES} lines shown.)` : '', NOTE[lang]]
      .filter(Boolean).join('\n\n'),
    verses: shabad.lines.map((l, i) => {
      const published = dbMeaning(l.v, lang);
      const m = byIndex.get(i);
      return {
        originalLine: l.text,
        transliteration: lineRoman(l.v),
        isRahao: l.rahao,
        literalArth: l.heading ? '' : (m?.arth || published),
        detailedMeaning: l.heading ? HEADING[lang] : (m?.bhav || published)
      };
    })
  };
}

// ---------------------------------------------------------------- safety

// Have these words and numbers checked by a qualified person, and re-check the numbers regularly.
const SUPPORT_SOURCE = 'Please reach out now';
const DISTRESS = [
  /\b(do not|don'?t|dont|no longer) want to (live|be alive|be here|exist)\b/i,
  /\b(want|wish|going|plan|ready) to (die|end it|end my life|kill myself)\b/i,
  /\b(wish i (was|were) dead|kill myself|end my life|suicid\w*|self.?harm|hurt myself|better off dead)\b/i,
  /\b(no reason to live|can'?t go on|cannot go on|hopeless|give up on life)\b/i,
  /\b(jeene|jine) (ka|ki|ko) (mann?|dil|ichh?a|himm?at)\b/i,
  /\b(jeena|jina) (nahi|nahin|nai) (chaht\w*|hai)\b/i,
  /\b(mar jaa?na|marna) chaht\w*\b/i,
  /\b(khud ?kh?ushi|aatma ?hatya)\b/i,
  /(जीना नहीं|जीने का मन|मरना चाह|आत्महत्या|खुदकुशी|ख़ुदकुशी)/,
  /(ਜੀਣਾ ਨਹੀਂ|ਜੀਉਣਾ ਨਹੀਂ|ਜੀਣ ਦਾ ਮਨ|ਮਰਨਾ ਚਾਹ|ਖੁਦਕੁਸ਼ੀ|ਖ਼ੁਦਕੁਸ਼ੀ|ਆਤਮ ?ਹੱਤਿਆ)/
];
const SUPPORT = {
  English: `I'm really sorry you are carrying this. You deserve support from a person right now.

If you might be in danger, please call your local emergency number, or go to someone you trust and stay with them.

You can also talk to a trained person:
- Philippines: NCMH Crisis Hotline, 1553 or 0919-057-1553
- India: Tele-MANAS, 14416
- Other countries: findahelpline.com

If calling feels hard, send one message to a family member or friend: "I'm not okay. Can you stay with me?"

Gurbani will be here whenever you want it. Please reach out to someone first.`,
  Hinglish: `Mujhe bahut afsos hai ki aap itna kuch seh rahe hain. Abhi aapko kisi insaan ke saath ki zaroorat hai, aur aap iske haqdaar hain.

Agar aap khatre mein hain, toh apna local emergency number call karein, ya kisi bharose wale insaan ke paas jaakar unke saath rahein.

Aap kisi trained vyakti se bhi baat kar sakte hain:
- Philippines: NCMH Crisis Hotline, 1553 ya 0919-057-1553
- India: Tele-MANAS, 14416
- Baaki desh: findahelpline.com

Agar call karna mushkil lage, toh kisi apne ko ek message bhejein: "Main theek nahi hoon. Kya aap mere saath reh sakte hain?"

Gurbani hamesha yahin hai. Pehle kisi se baat zaroor karein.`,
  Hindi: `मुझे बहुत दुख है कि आप इतना कुछ सह रहे हैं। इस समय आपको किसी इंसान के साथ की ज़रूरत है, और आप इसके हक़दार हैं।

अगर आप ख़तरे में हैं, तो अपने यहाँ के आपातकालीन नंबर पर कॉल करें, या किसी भरोसेमंद व्यक्ति के पास जाकर उनके साथ रहें।

आप किसी प्रशिक्षित व्यक्ति से भी बात कर सकते हैं:
- फ़िलीपींस: NCMH Crisis Hotline, 1553 या 0919-057-1553
- भारत: Tele-MANAS, 14416
- अन्य देश: findahelpline.com

अगर कॉल करना कठिन लगे, तो किसी अपने को एक संदेश भेजें: "मैं ठीक नहीं हूँ। क्या आप मेरे साथ रह सकते हैं?"

गुरबाणी हमेशा यहीं है। पहले किसी से बात ज़रूर करें।`,
  Punjabi: `ਮੈਨੂੰ ਬਹੁਤ ਅਫ਼ਸੋਸ ਹੈ ਕਿ ਤੁਸੀਂ ਇੰਨਾ ਕੁਝ ਸਹਿ ਰਹੇ ਹੋ। ਇਸ ਵੇਲੇ ਤੁਹਾਨੂੰ ਕਿਸੇ ਇਨਸਾਨ ਦੇ ਸਾਥ ਦੀ ਲੋੜ ਹੈ, ਅਤੇ ਤੁਸੀਂ ਇਸ ਦੇ ਹੱਕਦਾਰ ਹੋ।

ਜੇ ਤੁਸੀਂ ਖ਼ਤਰੇ ਵਿੱਚ ਹੋ, ਤਾਂ ਆਪਣੇ ਇਲਾਕੇ ਦੇ ਐਮਰਜੈਂਸੀ ਨੰਬਰ 'ਤੇ ਕਾਲ ਕਰੋ, ਜਾਂ ਕਿਸੇ ਭਰੋਸੇਮੰਦ ਵਿਅਕਤੀ ਕੋਲ ਜਾ ਕੇ ਉਨ੍ਹਾਂ ਦੇ ਨਾਲ ਰਹੋ।

ਤੁਸੀਂ ਕਿਸੇ ਸਿਖਲਾਈ ਪ੍ਰਾਪਤ ਵਿਅਕਤੀ ਨਾਲ ਵੀ ਗੱਲ ਕਰ ਸਕਦੇ ਹੋ:
- ਫਿਲੀਪੀਨਜ਼: NCMH Crisis Hotline, 1553 ਜਾਂ 0919-057-1553
- ਭਾਰਤ: Tele-MANAS, 14416
- ਹੋਰ ਦੇਸ਼: findahelpline.com

ਜੇ ਕਾਲ ਕਰਨੀ ਔਖੀ ਲੱਗੇ, ਤਾਂ ਕਿਸੇ ਆਪਣੇ ਨੂੰ ਇੱਕ ਸੁਨੇਹਾ ਭੇਜੋ: "ਮੈਂ ਠੀਕ ਨਹੀਂ ਹਾਂ। ਕੀ ਤੁਸੀਂ ਮੇਰੇ ਨਾਲ ਰਹਿ ਸਕਦੇ ਹੋ?"

ਗੁਰਬਾਣੀ ਹਮੇਸ਼ਾ ਇੱਥੇ ਹੀ ਹੈ। ਪਹਿਲਾਂ ਕਿਸੇ ਨਾਲ ਗੱਲ ਜ਼ਰੂਰ ਕਰੋ।`
};
const SUPPORT_TITLE = {
  English: 'You are not alone', Hinglish: 'Aap akele nahi hain', Hindi: 'आप अकेले नहीं हैं', Punjabi: 'ਤੁਸੀਂ ਇਕੱਲੇ ਨਹੀਂ ਹੋ'
};
const NOT_FOUND = {
  English: ['Shabad not found', 'We could not find this in the Gurbani database, so no meaning is shown. Please check the spelling, or paste the first full line of the Shabad.'],
  Hinglish: ['Shabad nahi mila', 'Yeh Gurbani database mein nahi mila, isliye koi arth nahi dikhaya ja raha. Kripya spelling check karein, ya Shabad ki pehli poori pankti likhein.'],
  Hindi: ['शबद नहीं मिला', 'यह गुरबाणी डेटाबेस में नहीं मिला, इसलिए कोई अर्थ नहीं दिखाया जा रहा। कृपया वर्तनी जाँचें, या शबद की पहली पूरी पंक्ति लिखें।'],
  Punjabi: ['ਸ਼ਬਦ ਨਹੀਂ ਮਿਲਿਆ', 'ਇਹ ਗੁਰਬਾਣੀ ਡਾਟਾਬੇਸ ਵਿੱਚ ਨਹੀਂ ਮਿਲਿਆ, ਇਸ ਲਈ ਕੋਈ ਅਰਥ ਨਹੀਂ ਦਿਖਾਇਆ ਜਾ ਰਿਹਾ। ਕਿਰਪਾ ਕਰਕੇ ਸ਼ਬਦ-ਜੋੜ ਵੇਖੋ, ਜਾਂ ਸ਼ਬਦ ਦੀ ਪਹਿਲੀ ਪੂਰੀ ਪੰਕਤੀ ਲਿਖੋ।']
};

const message = (title, source, coreMessage) =>
  ({ needsDisambiguation: false, reflection: { title, source, coreMessage, verses: [] } });

// ---------------------------------------------------------------- handler

// Basic protection only: each server instance counts separately. Add a Vercel Firewall rule too.
const hits = new Map();
function tooMany(ip) {
  const now = Date.now();
  const recent = (hits.get(ip) || []).filter(t => now - t < 60000);
  recent.push(now);
  if (hits.size > 5000) hits.clear();
  hits.set(ip, recent);
  return recent.length > 15;
}

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });

  const text = String(req.body?.queryText || '').replace(/[\u2018\u2019]/g, "'").trim();
  const lang = LANGS.includes(req.body?.selectedLanguage) ? req.body.selectedLanguage : 'Hinglish';
  if (!text) return res.status(400).json({ error: 'Empty search' });

  // Safety comes first: before rate limits, length limits or any search
  if (text.includes(SUPPORT_SOURCE) || DISTRESS.some(re => re.test(text))) {
    return res.status(200).json(message(SUPPORT_TITLE[lang], SUPPORT_SOURCE, SUPPORT[lang]));
  }

  const ip = String(req.headers?.['x-forwarded-for'] || 'unknown').split(',')[0].trim();
  if (tooMany(ip)) return res.status(429).json({ error: 'Too many searches' });

  const deadline = Date.now() + 50000;
  try {
    const query = text.slice(0, MAX_INPUT);
    const idMatch = query.match(/#(\d{1,6})\b/);
    let id = idMatch ? Number(idMatch[1]) : null;

    if (!id) {
      let found = await findByTheme(query);
      const isTheme = found.length > 0;
      if (!isTheme) {
        const lines = query.split(/\n|\u0965/).map(l => l.trim()).filter(Boolean).slice(0, 4);
        for (const line of lines) {
          found = await findByLine(line);
          if (found.length) break;
        }
      }
      if (!found.length) {
        const [title, body] = NOT_FOUND[lang];
        return res.status(200).json(message(title, 'No match in BaniDB', body));
      }
      const close = isTheme ? found : found.filter(x => x.score >= 0.8 && x.score >= found[0].score - 0.2).slice(0, 5);
      if (close.length > 1) {
        return res.status(200).json({ needsDisambiguation: true, disambiguation: close.map(toChoice) });
      }
      id = found[0].v.shabadId;
    }

    const reflection = await buildReflection(id, lang, deadline);
    if (!reflection) {
      const [title, body] = NOT_FOUND[lang];
      return res.status(200).json(message(title, 'No match in BaniDB', body));
    }
    return res.status(200).json({ needsDisambiguation: false, reflection });
  } catch (e) {
    console.error('reflect failed:', e.message);
    return res.status(503).json({ error: 'Temporarily unavailable' });
  }
}
