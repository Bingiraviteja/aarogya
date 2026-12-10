// Scripted intake conversations from the wireframe (Talk.dc.html) plus the sample content every
// AI fallback uses. Plain JS: the server imports this too, so web and server agree on the samples.

import { fillName } from '../i18n/lines.js';

// Alternating lines: even index = nurse, odd index = patient. {name} = patient's first name.
export const INTAKE_SCRIPTS = {
  te: {
    latin: [
      'Cheppandi {name} garu, em ayyindi?',
      'Rendu rojula nunchi fever, jalubu undi.',
      'Ayyo. Fever entha undi, chusara?',
      'Haa, 101 undi.',
      'Inka emaina unda? Daggu, body pains?',
      'Body pains unnayi, konchem daggu kuda.',
      'BP, sugar lantivi emaina unnaya?',
      'Ledu, emi levu.',
      'Sare. General Medicine doctor ni chupisthanu.',
    ],
    native: [
      'చెప్పండి {name} గారు, ఏమైంది?',
      'రెండు రోజుల నుంచి ఫీవర్, జలుబు ఉంది.',
      'అయ్యో. ఫీవర్ ఎంత ఉంది, చూశారా?',
      'హా, 101 ఉంది.',
      'ఇంకా ఏమైనా ఉందా? దగ్గు, బాడీ పెయిన్స్?',
      'బాడీ పెయిన్స్ ఉన్నాయి, కొంచెం దగ్గు కూడా.',
      'బీపీ, షుగర్ లాంటివి ఏమైనా ఉన్నాయా?',
      'లేదు, ఏమీ లేవు.',
      'సరే. జనరల్ మెడిసిన్ డాక్టర్ ని చూపిస్తాను.',
    ],
  },
  hi: {
    latin: [
      'Bataiye {name} ji, kya hua?',
      'Do din se fever aur cold hai.',
      'Oho. Fever kitna hai, check kiya?',
      'Haan, 101 hai.',
      'Aur kuch? Khansi ya body pain?',
      'Body pain hai, thodi khansi bhi.',
      'BP ya sugar jaisi koi problem hai?',
      'Nahi, kuch nahi.',
      'Theek hai. General Medicine doctor dikhati hoon.',
    ],
    native: [
      'बताइए {name} जी, क्या हुआ?',
      'दो दिन से फीवर और कोल्ड है.',
      'ओहो. फीवर कितना है, चेक किया?',
      'हाँ, 101 है.',
      'और कुछ? खांसी या बॉडी पेन?',
      'बॉडी पेन है, थोड़ी खांसी भी.',
      'बीपी या शुगर जैसी कोई प्रॉब्लम है?',
      'नहीं, कुछ नहीं.',
      'ठीक है. जनरल मेडिसिन डॉक्टर दिखाती हूँ.',
    ],
  },
  ta: {
    latin: [
      'Sollunga {name} sir, enna aachu?',
      'Rendu naala fever, cold irukku.',
      'Aiyo. Fever evvalavu irukku, paathingala?',
      'Aama, 101 irukku.',
      'Vera edhavadhu irukka? Irumal, body pain?',
      'Body pain irukku, konjam irumal um.',
      'BP, sugar maadhiri edhavadhu irukka?',
      'Illa, edhuvum illa.',
      'Sari. General Medicine doctor kaatren.',
    ],
    native: [
      'சொல்லுங்க {name} சார், என்ன ஆச்சு?',
      'ரெண்டு நாளா ஃபீவர், கோல்ட் இருக்கு.',
      'ஐயோ. ஃபீவர் எவ்வளவு இருக்கு, பாத்தீங்களா?',
      'ஆமா, 101 இருக்கு.',
      'வேற எதாவது இருக்கா? இருமல், பாடி பெயின்?',
      'பாடி பெயின் இருக்கு, கொஞ்சம் இருமலும்.',
      'பீபி, சுகர் மாதிரி எதாவது இருக்கா?',
      'இல்ல, எதுவும் இல்ல.',
      'சரி. ஜெனரல் மெடிசின் டாக்டர் காட்டறேன்.',
    ],
  },
  en: {
    latin: [
      'Hi {name}, what happened?',
      'Fever and cold for two days.',
      'Oh no. How high is the fever?',
      'It is 101.',
      'Anything else? Cough or body pain?',
      'Body pain, and a little cough.',
      'Any BP, sugar or regular medicines?',
      'No, nothing.',
      'Okay. Finding a General Medicine doctor.',
    ],
  },
};

/** The scripted lines for a language/script as [{who, text}], with the name filled in. */
export function intakeScript(lang = 'te', script = 'latin', name = 'Ravi') {
  const set = INTAKE_SCRIPTS[lang] || INTAKE_SCRIPTS.en;
  const lines = set[script] || set.latin;
  return lines.map((text, i) => ({ who: i % 2 === 0 ? 'nurse' : 'patient', text: fillName(text, name) }));
}

/** What the doctor sees after the wireframe conversation (Waiting / MySummary / Doctor / Room). */
export const SAMPLE_INTAKE = {
  concern: 'Fever and cold',
  since: '2 days',
  fever: '101 °F, measured',
  also: 'Body pains, a little cough',
  bpSugar: 'None',
};

export function briefFor(intake, patient) {
  const who = patient?.name ? `${patient.name}${patient.age ? `, ${patient.age}` : ''}` : 'The patient';
  const i = { ...SAMPLE_INTAKE, ...(intake || {}) };
  const bp = !i.bpSugar || /none|no/i.test(i.bpSugar) ? 'No BP or sugar problems.' : `BP or sugar: ${i.bpSugar}.`;
  return `${who}. ${i.concern} for ${i.since}. Fever ${i.fever}. Also ${String(i.also).toLowerCase()}. ${bp}`;
}

export function sampleIntake(lang = 'te', script = 'latin', name = 'Ravi') {
  return { ...SAMPLE_INTAKE, language: lang, transcript: intakeScript(lang, script, name), briefText: '', briefAudioUrl: null };
}

// ---- After the call: the doctor's side (DocAfter, DocRx, Transcript, PrescriptionDoc) ----

export const SAMPLE_SUMMARY_DOCTOR =
  'Fever and cold for 2 days, 101 °F. Body pains and a mild cough. No BP or diabetes. Advised rest and plenty of fluids. Review if the fever stays after 3 days.';

export const SAMPLE_SUMMARY_PATIENT =
  'Fever and cold for 2 days. Rest and drink plenty of fluids. Take the medicines for 3 days. Call back if the fever stays after that.';

export const SAMPLE_RX = {
  items: [
    { name: 'Paracetamol', strength: '650 mg', amount: '1 tablet', times: ['morning', 'afternoon', 'night'], food: 'after', days: 3 },
    { name: 'Cetirizine', strength: '10 mg', amount: '1 tablet', times: ['night'], food: 'any', days: 3 },
  ],
  advice: 'Rest and plenty of fluids. Review if the fever stays after 3 days.',
};

export const SAMPLE_RX_SPOKEN =
  'Paracetamol 650, three times a day after food, for three days. Cetirizine 10 at night, three days. Rest and fluids.';

export const SAMPLE_CALL_TRANSCRIPT = [
  { who: 'doctor', t: '0:04', text: 'Hello Ravi. I saw your summary. Fever for two days?', textLocal: 'Hello Ravi garu. Mee summary chusanu. Rendu rojula nunchi fever aa?' },
  { who: 'patient', t: '0:11', text: 'Yes doctor. It is 101 since yesterday, with a cold.', textLocal: 'Avunu doctor. Ninna nunchi 101 undi, jalubu kuda.' },
  { who: 'doctor', t: '0:25', text: 'Any trouble breathing, or chest pain?', textLocal: 'Swasa teesukovadam lo ibbandi, leda chest pain unda?' },
  { who: 'patient', t: '0:31', text: 'No. Only body pains and a little cough.', textLocal: 'Ledu. Body pains, konchem daggu matrame.' },
  { who: 'doctor', t: '0:48', text: 'Take paracetamol 650 three times a day after food, and cetirizine at night, for three days.', textLocal: 'Paracetamol 650 roju ki moodu sarlu bhojanam tarvata, cetirizine rathri, moodu rojulu teesukondi.' },
  { who: 'doctor', t: '1:10', text: 'Rest and drink plenty of fluids. Call back if the fever stays after three days.', textLocal: 'Rest teesukondi, neellu baaga thagandi. Moodu rojula tarvata kuda fever unte malli call cheyandi.' },
];

// ---- "Say it" inputs (useVoiceInput tasks) ----

export const VOICE_SAMPLES = {
  area: { text: 'Madhapur, Hyderabad', area: 'Madhapur, Hyderabad' },
  address: { text: 'Flat 302, Sai Residency, near Image Gardens, Madhapur', house: 'Flat 302, Sai Residency', landmark: 'Near Image Gardens', area: 'Madhapur' },
  language: { text: 'Telugu', language: 'te' },
  aftercall: { text: 'Repu udayam appointment book cheyyi.', intent: 'book', when: 'tomorrow 9:00' },
  schedule: { text: 'Day after tomorrow, evening', when: 'day after tomorrow 18:00' },
  report: { text: 'Blood test report' },
  concern: { text: 'Rendu rojula nunchi fever, jalubu undi.' },
  rx: { text: SAMPLE_RX_SPOKEN, items: SAMPLE_RX.items, advice: 'Rest and plenty of fluids' },
  summary: { text: SAMPLE_SUMMARY_DOCTOR + ' No known allergies.' },
};
