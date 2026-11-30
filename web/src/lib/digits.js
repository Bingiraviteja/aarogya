// Spoken digits -> "9876543210". Handles numerals in any Indian script, and the digit words a patient says in
// English, Hindi, Kannada, Tamil, Telugu and Bengali (including "double 5" / "डबल पाँच").
const SCRIPT_ZERO = [0x0966, 0x09e6, 0x0a66, 0x0ae6, 0x0b66, 0x0be6, 0x0c66, 0x0ce6, 0x0d66];

const WORDS = {
  0: ['zero', 'oh', 'shunya', 'शून्य', 'जीरो', 'ज़ीरो', 'सिफ़र', 'ಸೊನ್ನೆ', 'ಶೂನ್ಯ', 'ಜೀರೋ', 'பூஜ்ஜியம்', 'சைபர்', 'ஜீரோ', 'సున్నా', 'జీరో', 'শূন্য', 'জিরো'],
  1: ['one', 'ek', 'एक', 'ಒಂದು', 'ஒன்று', 'ஒண்ணு', 'ఒకటి', 'এক'],
  2: ['two', 'do', 'दो', 'ಎರಡು', 'இரண்டு', 'ரெண்டு', 'రెండు', 'দুই', 'দু'],
  3: ['three', 'teen', 'तीन', 'ಮೂರು', 'மூன்று', 'மூணு', 'మూడు', 'তিন'],
  4: ['four', 'char', 'चार', 'ನಾಲ್ಕು', 'நான்கு', 'நாலு', 'నాలుగు', 'চার'],
  5: ['five', 'paanch', 'पाँच', 'पांच', 'ಐದು', 'ஐந்து', 'அஞ்சு', 'ఐదు', 'পাঁচ'],
  6: ['six', 'chhe', 'छह', 'छः', 'छे', 'ಆರು', 'ஆறு', 'ఆరు', 'ছয়'],
  7: ['seven', 'saat', 'सात', 'ಏಳು', 'ஏழு', 'ఏడు', 'সাত'],
  8: ['eight', 'aath', 'आठ', 'ಎಂಟು', 'எட்டு', 'ఎనిమిది', 'আট'],
  9: ['nine', 'nau', 'नौ', 'ಒಂಬತ್ತು', 'ಒಂಭತ್ತು', 'ஒன்பது', 'తొమ్మిది', 'নয়'],
};
const LOOKUP = new Map();
for (const [d, list] of Object.entries(WORDS)) list.forEach((w) => LOOKUP.set(w.toLowerCase(), d));
const DOUBLE = new Set(['double', 'डबल', 'ಡಬಲ್', 'டபுள்', 'డబుల్', 'ডাবল']);
const TRIPLE = new Set(['triple', 'ट्रिपल', 'ಟ್ರಿಪಲ್', 'ட்ரிபிள்', 'ట్రిపుల్', 'ট্রিপল']);

export function spokenDigits(text) {
  let s = String(text || '');
  for (const z of SCRIPT_ZERO) s = s.replace(new RegExp(`[\\u${z.toString(16).padStart(4, '0')}-\\u${(z + 9).toString(16).padStart(4, '0')}]`, 'g'), (c) => String(c.charCodeAt(0) - z));
  const tokens = s.toLowerCase().split(/[\s,.\-।|/]+/).filter(Boolean);
  let out = '';
  let repeat = 1;
  for (const tok of tokens) {
    if (DOUBLE.has(tok)) { repeat = 2; continue; }
    if (TRIPLE.has(tok)) { repeat = 3; continue; }
    const num = tok.replace(/\D/g, '');
    const word = LOOKUP.get(tok);
    if (num && num.length === tok.replace(/[^\p{L}\p{N}]/gu, '').length) {
      out += num[0].repeat(repeat) + num.slice(1);
    } else if (word) {
      out += word.repeat(repeat);
    } else if (num) {
      out += num;
    }
    repeat = 1;
  }
  return out;
}
