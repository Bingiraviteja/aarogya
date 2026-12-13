// The boilerplate caution the live model tacks on to the end of a turn ("this is not medical advice ... please
// consult a healthcare professional"), in English and in the Indian languages it has been heard in or is likely to
// use. Neither the talker nor the interpreter has any reason to say these words themselves, so a sentence carrying
// one of them is the caution, and it is cut from what the person hears.
export const CAUTION = new RegExp([
  'medical advice', 'health ?care professional', 'medical professional', 'not (a|an official) diagnosis', 'advice or diagnosis', 'does not constitute', 'informational purposes', 'not intended (to|as)',
  'चिकित्सा सलाह', 'चिकित्सीय सलाह', 'मेडिकल सलाह', 'स्वास्थ्य (सेवा )?पेशेवर', 'वैद्यकीय सल्ला',          // Hindi, Marathi
  'ವೈದ್ಯಕೀಯ ಸಲಹೆ', 'ಆರೋಗ್ಯ ವೃತ್ತಿಪರ',                                                                    // Kannada
  'மருத்துவ ஆலோசனை', 'சுகாதார நிபுணர்',                                                                  // Tamil
  'వైద్య సలహా', 'ఆరోగ్య నిపుణ',                                                                          // Telugu
  'വൈദ്യോപദേശ', 'ആരോഗ്യ വിദഗ്ദ്ധ', 'চিকিৎসা পরামর্শ', 'તબીબી સલાહ',                                      // Malayalam, Bengali, Gujarati
].join('|'), 'i');

// Where the sentence holding the caution begins in `text`, or -1 if there is none.
export function cautionStart(text) {
  const hit = (text || '').match(CAUTION);
  if (!hit) return -1;
  return Math.max(text.lastIndexOf('.', hit.index), text.lastIndexOf('?', hit.index), text.lastIndexOf('!', hit.index), text.lastIndexOf('।', hit.index)) + 1;
}
