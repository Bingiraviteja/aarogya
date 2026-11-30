// The fixed department list from SPEC section 5, with the kind of problems each one sees.
// The descriptions are guidance for the model, not rules to recite to the patient.
export const DEPARTMENTS = [
  ['General Medicine', 'fever, infections, diabetes and blood pressure follow-up, tiredness, general or unclear problems in adults'],
  ['Gastroenterology', 'stomach pain, acidity, vomiting, loose motions, constipation, jaundice, liver and digestion problems'],
  ['Dermatology', 'skin rashes, itching, acne, hair and nail problems'],
  ['Gynaecology', 'periods, pregnancy, vaginal discharge, fertility, menopause, breast and other women\'s health concerns'],
  ['Orthopaedics', 'bone, joint, back and neck pain, injuries, fractures, sprains, arthritis'],
  ['Cardiology', 'non-emergency heart concerns: palpitations, known heart disease follow-up, high blood pressure that is hard to control'],
  ['ENT', 'ear pain or discharge, hearing loss, blocked nose, sinus, sore throat, tonsils, voice problems'],
  ['Paediatrics', 'any health problem in a child (roughly under 14 years), whatever the symptom'],
  ['Psychiatry', 'low mood, anxiety, stress, sleep problems, addiction, memory or behaviour concerns'],
  ['Neurology', 'headaches, migraines, fits, numbness, tingling, weakness, dizziness, tremor'],
  ['Pulmonology', 'long-lasting cough, wheezing, asthma, breathing problems that are not an emergency'],
];

export const DEPARTMENT_NAMES = DEPARTMENTS.map(([name]) => name);

// What the patient sees and hears for each department: a fixed, reviewed name per supported language,
// in plain everyday words a patient would recognise (the hospital signboard carries the official
// English name, which the UI has in `department`). Department names are a closed list, so they are
// never generated: a generated name once came back as "ನರರೋಗ ವಿಭಾಗ (Neurology)".
// Languages: the 11 that Sarvam speaks. Any other language falls back to the plain English name.
const LOCAL = {
  'General Medicine': {
    en: 'General medicine', hi: 'सामान्य रोग विभाग', mr: 'सामान्य रोग विभाग', kn: 'ಸಾಮಾನ್ಯ ವೈದ್ಯಕೀಯ ವಿಭಾಗ', ta: 'பொது மருத்துவப் பிரிவு',
    te: 'సాధారణ వైద్య విభాగం', bn: 'সাধারণ চিকিৎসা বিভাগ', gu: 'સામાન્ય રોગ વિભાગ', ml: 'പൊതു ചികിത്സാ വിഭാഗം', pa: 'ਆਮ ਰੋਗ ਵਿਭਾਗ', od: 'ସାଧାରଣ ଚିକିତ୍ସା ବିଭାଗ',
  },
  Gastroenterology: {
    en: 'Stomach and digestion', hi: 'पेट रोग विभाग', mr: 'पोटाच्या आजारांचा विभाग', kn: 'ಹೊಟ್ಟೆ ರೋಗ ವಿಭಾಗ', ta: 'வயிற்று நோய் பிரிவு',
    te: 'కడుపు వ్యాధుల విభాగం', bn: 'পেটের রোগ বিভাগ', gu: 'પેટના રોગોનો વિભાગ', ml: 'വയറു രോഗ വിഭാഗം', pa: 'ਪੇਟ ਰੋਗ ਵਿਭਾਗ', od: 'ପେଟ ରୋଗ ବିଭାଗ',
  },
  Dermatology: {
    en: 'Skin care', hi: 'त्वचा रोग विभाग', mr: 'त्वचारोग विभाग', kn: 'ಚರ್ಮ ರೋಗ ವಿಭಾಗ', ta: 'தோல் நோய் பிரிவு',
    te: 'చర్మ వ్యాధుల విభాగం', bn: 'চর্মরোগ বিভাগ', gu: 'ચામડીના રોગોનો વિભાગ', ml: 'ത്വക്ക് രോഗ വിഭാഗം', pa: 'ਚਮੜੀ ਰੋਗ ਵਿਭਾਗ', od: 'ଚର୍ମ ରୋଗ ବିଭାଗ',
  },
  Gynaecology: {
    en: "Women's health", hi: 'स्त्री रोग विभाग', mr: 'स्त्रीरोग विभाग', kn: 'ಸ್ತ್ರೀ ರೋಗ ವಿಭಾಗ', ta: 'மகளிர் நலப் பிரிவு',
    te: 'స్త్రీల వ్యాధుల విభాగం', bn: 'স্ত্রীরোগ বিভাগ', gu: 'સ્ત્રી રોગ વિભાગ', ml: 'സ്ത്രീരോഗ വിഭാഗം', pa: 'ਇਸਤਰੀ ਰੋਗ ਵਿਭਾਗ', od: 'ସ୍ତ୍ରୀ ରୋଗ ବିଭାଗ',
  },
  Orthopaedics: {
    en: 'Bones and joints', hi: 'हड्डी रोग विभाग', mr: 'हाडांच्या आजारांचा विभाग', kn: 'ಮೂಳೆ ಮತ್ತು ಕೀಲು ವಿಭಾಗ', ta: 'எலும்பு மற்றும் மூட்டு பிரிவு',
    te: 'ఎముకల విభాగం', bn: 'হাড়ের রোগ বিভাগ', gu: 'હાડકાંના રોગોનો વિભાગ', ml: 'അസ്ഥി രോഗ വിഭാഗം', pa: 'ਹੱਡੀ ਰੋਗ ਵਿਭਾਗ', od: 'ହାଡ଼ ରୋଗ ବିଭାଗ',
  },
  Cardiology: {
    en: 'Heart care', hi: 'हृदय रोग विभाग', mr: 'हृदयरोग विभाग', kn: 'ಹೃದಯ ರೋಗ ವಿಭಾಗ', ta: 'இதய நோய் பிரிவு',
    te: 'గుండె వ్యాధుల విభాగం', bn: 'হৃদরোগ বিভাগ', gu: 'હૃદય રોગ વિભાગ', ml: 'ഹൃദ്രോഗ വിഭാഗം', pa: 'ਦਿਲ ਦੇ ਰੋਗਾਂ ਦਾ ਵਿਭਾਗ', od: 'ହୃଦରୋଗ ବିଭାଗ',
  },
  ENT: {
    en: 'Ear, nose and throat', hi: 'नाक, कान, गला विभाग', mr: 'नाक, कान, घसा विभाग', kn: 'ಕಿವಿ, ಮೂಗು, ಗಂಟಲು ವಿಭಾಗ', ta: 'காது, மூக்கு, தொண்டை பிரிவு',
    te: 'చెవి, ముక్కు, గొంతు విభాగం', bn: 'নাক, কান, গলা বিভাগ', gu: 'નાક, કાન, ગળાનો વિભાગ', ml: 'ചെവി, മൂക്ക്, തൊണ്ട വിഭാഗം', pa: 'ਨੱਕ, ਕੰਨ, ਗਲਾ ਵਿਭਾਗ', od: 'ନାକ, କାନ, ଗଳା ବିଭାଗ',
  },
  Paediatrics: {
    en: "Children's health", hi: 'बच्चों का विभाग', mr: 'लहान मुलांचा विभाग', kn: 'ಮಕ್ಕಳ ವಿಭಾಗ', ta: 'குழந்தைகள் நலப் பிரிவு',
    te: 'పిల్లల విభాగం', bn: 'শিশু বিভাগ', gu: 'બાળકોનો વિભાગ', ml: 'കുട്ടികളുടെ വിഭാഗം', pa: 'ਬੱਚਿਆਂ ਦਾ ਵਿਭਾਗ', od: 'ଶିଶୁ ବିଭାଗ',
  },
  Psychiatry: {
    en: 'Mental health', hi: 'मानसिक स्वास्थ्य विभाग', mr: 'मानसिक आरोग्य विभाग', kn: 'ಮಾನಸಿಕ ಆರೋಗ್ಯ ವಿಭಾಗ', ta: 'மனநலப் பிரிவு',
    te: 'మానసిక ఆరోగ్య విభాగం', bn: 'মানসিক স্বাস্থ্য বিভাগ', gu: 'માનસિક સ્વાસ્થ્ય વિભાગ', ml: 'മാനസികാരോഗ്യ വിഭാഗം', pa: 'ਮਾਨਸਿਕ ਸਿਹਤ ਵਿਭਾਗ', od: 'ମାନସିକ ସ୍ୱାସ୍ଥ୍ୟ ବିଭାଗ',
  },
  Neurology: {
    en: 'Brain and nerves', hi: 'दिमाग और नसों का विभाग', mr: 'मेंदू व मज्जातंतू विभाग', kn: 'ನರರೋಗ ವಿಭಾಗ', ta: 'மூளை மற்றும் நரம்பு பிரிவு',
    te: 'నరాల వ్యాధుల విభాగం', bn: 'স্নায়ুরোগ বিভাগ', gu: 'મગજ અને નસોનો વિભાગ', ml: 'നാഡീരോഗ വിഭാഗം', pa: 'ਦਿਮਾਗ਼ ਅਤੇ ਨਸਾਂ ਦਾ ਵਿਭਾਗ', od: 'ସ୍ନାୟୁ ରୋଗ ବିଭାଗ',
  },
  Pulmonology: {
    en: 'Lungs and breathing', hi: 'फेफड़े और साँस का विभाग', mr: 'फुफ्फुस व श्वसन विभाग', kn: 'ಶ್ವಾಸಕೋಶ ವಿಭಾಗ', ta: 'நுரையீரல் பிரிவு',
    te: 'ఊపిరితిత్తుల విభాగం', bn: 'ফুসফুস ও শ্বাসরোগ বিভাগ', gu: 'ફેફસાં અને શ્વાસનો વિભાગ', ml: 'ശ്വാസകോശ വിഭാഗം', pa: 'ਫੇਫੜਿਆਂ ਅਤੇ ਸਾਹ ਦਾ ਵਿਭਾਗ', od: 'ଫୁସଫୁସ ରୋଗ ବିଭାଗ',
  },
};

// "hi-IN" -> "hi". Odia is "od-IN" in Sarvam's codes; "or-IN" (the ISO code) is accepted too.
export const baseLanguage = (code) => {
  const b = String(code || '').split('-')[0].toLowerCase();
  return b === 'or' ? 'od' : b;
};

// The department's name for a patient speaking `language`; the plain English name for any language
// without a reviewed entry (and for an unknown department, the department itself).
export function departmentLocal(department, language) {
  const names = LOCAL[department];
  if (!names) return department || null;
  return names[baseLanguage(language)] || names.en;
}

// Doctor names in the patient's script, from the doctor record (seed/doctors.json, `nameLocal`, keyed
// by base language like the departments). Falls back to the Latin name.
export function doctorNameLocal(doctor, language) {
  if (!doctor) return null;
  return doctor.nameLocal?.[baseLanguage(language)] || doctor.name;
}
