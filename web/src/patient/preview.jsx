// Fixture states for `/?preview=<name>` (review and screenshots; loaded only when that parameter is set).
// Each returns the same shape useVoiceLoop returns, so PatientScreen draws it exactly as in a live
// conversation. `&lang=hi` fixes the start screen's greeting; `&still` freezes the kolam.
import { useRef, useState } from 'react';
import { PatientScreen } from '../screens/Patient.jsx';

const noop = () => {};

const HI = {
  lang: 'hi-IN',
  facts: [
    { kind: 'problem', text: 'पेट में जलन' },
    { kind: 'where', text: 'ऊपरी पेट' },
    { kind: 'since', text: '3 दिन से' },
    { kind: 'worse', text: 'खाने के बाद बढ़ती है' },
    { kind: 'tried', text: 'एंटासिड से थोड़ा आराम' },
  ],
  more: [
    { kind: 'other_symptoms', text: 'खट्टी डकार' },
    { kind: 'history', text: 'पहले भी एसिडिटी' },
    { kind: 'allergy', text: 'कोई एलर्जी नहीं' },
    { kind: 'name', text: 'सुनीता वर्मा' },
    { kind: 'phone', text: '98765 43210' },
  ],
  q1: 'जलन पेट के किस हिस्से में है?',
  a1: 'मुझे तीन दिन से पेट में बहुत जलन हो रही है, खाने के बाद और बढ़ जाती है।',
  a2: 'ऊपर… छाती के ठीक नीचे',
  q2: 'कोई दवा ली है इसके लिए?',
  a3: 'हाँ, कल एंटासिड ली थी, थोड़ा आराम मिला।',
  q3: 'क्या उल्टी, बुखार या काला मल भी हुआ है?',
  long: 'ठीक है, समझ गई। आपने बताया कि एंटासिड से थोड़ा आराम मिला, यह अच्छी बात है। अब यह बताइए कि क्या पिछले कुछ दिनों में उल्टी, बुखार, या काले रंग का मल भी हुआ है, या वज़न अपने आप कम हुआ है?',
  readback: ['सुनीता वर्मा, फ़ोन 98765 43210', 'ऊपरी पेट में जलन', '3 दिन से', 'खाने के बाद बढ़ती है', 'एंटासिड से थोड़ा आराम', 'उल्टी या बुखार नहीं'],
  confirmReply: 'मैं एक बार दोहरा देती हूँ। क्या यह सही है?',
  done: {
    stage: 'done', step: 3, language: 'hi-IN', token: 'GE-014', department: 'Gastroenterology', departmentLocal: 'पेट रोग विभाग',
    reason: 'ऊपरी पेट की जलन जो खाने के बाद बढ़ती है, इसे पेट के डॉक्टर अच्छे से देखते हैं।',
    doctor: { id: 'd_gastro', name: 'Dr. Arjun Rao', nameLocal: 'डॉक्टर अर्जुन राव', gender: 'm', department: 'Gastroenterology', mode: 'in_clinic' },
    reply: 'धन्यवाद सुनीता जी। आप पेट रोग विभाग में डॉ. अर्जुन राव से मिलेंगी। आपका टोकन GE-014 है।',
  },
  urgent: {
    stage: 'urgent', step: 3, language: 'hi-IN', token: 'CA-003', department: 'Cardiology',
    reply: 'आपने सीने में दर्द और साँस फूलने की बात कही। इसमें देर नहीं करनी चाहिए। कृपया अभी 108 पर कॉल करें।',
  },
};

const KN = {
  lang: 'kn-IN',
  facts: [
    { kind: 'problem', text: 'ಬಲ ಭಾಗದ ತಲೆನೋವು' },
    { kind: 'since', text: 'ಒಂದು ವಾರದಿಂದ' },
    { kind: 'worse', text: 'ಬೆಳಕಿನಲ್ಲಿ ಹೆಚ್ಚು ನೋವು' },
    { kind: 'other_symptoms', text: 'ಸ್ವಲ್ಪ ವಾಕರಿಕೆ' },
    { kind: 'tried', text: 'ಇನ್ನೂ ಯಾವ ಮಾತ್ರೆಯೂ ಇಲ್ಲ' },
  ],
  a1: 'ಬಲ ಭಾಗದಲ್ಲಿ ತುಂಬಾ ನೋವು ಇದೆ. ಬೆಳಕು ನೋಡಿದರೆ ನೋವು ಜಾಸ್ತಿ ಆಗುತ್ತೆ.',
  q2: 'ಈ ನೋವು ದಿನನಿತ್ಯದ ಕೆಲಸಕ್ಕೆ ತೊಂದರೆ ಕೊಡುತ್ತಿದೆಯಾ?',
  q1: 'ನೋವು ತಲೆಯ ಯಾವ ಭಾಗದಲ್ಲಿ ಹೆಚ್ಚು ಇದೆ?',
  readback: ['ಲಕ್ಷ್ಮಿ, ಫೋನ್ 98450 00022', 'ಒಂದು ವಾರದಿಂದ ಬಲ ಭಾಗದ ತಲೆನೋವು', 'ಬೆಳಕಿನಲ್ಲಿ ನೋವು ಹೆಚ್ಚು, ಸ್ವಲ್ಪ ವಾಕರಿಕೆ', 'ಇನ್ನೂ ಯಾವ ಮಾತ್ರೆಯೂ ತೆಗೆದುಕೊಂಡಿಲ್ಲ'],
  idFacts: [{ kind: 'name', text: 'ಲಕ್ಷ್ಮಿ' }, { kind: 'phone', text: '98450 00022' }],
  done: {
    stage: 'done', step: 3, language: 'kn-IN', token: 'NE-007', department: 'Neurology', departmentLocal: 'ನರರೋಗ ವಿಭಾಗ (Neurology)',
    reason: 'ಒಂದು ವಾರದಿಂದ ಇರುವ ತಲೆನೋವು ಮತ್ತು ಬೆಳಕಿಗೆ ಹೆಚ್ಚುವ ನೋವನ್ನು ನರರೋಗ ವೈದ್ಯರು ಚೆನ್ನಾಗಿ ನೋಡುತ್ತಾರೆ.',
    doctor: { id: 'd_neuro', name: 'Dr. Vikram Shetty', gender: 'm', department: 'Neurology', mode: 'in_clinic' },
    reply: 'ತುಂಬಾ ಒಳ್ಳೆಯದು ಲಕ್ಷ್ಮಿ ಅವರೇ.',
  },
  urgent: {
    stage: 'urgent', step: 3, language: 'kn-IN', token: 'NE-002', department: 'Neurology',
    reply: 'ನೀವು ಹೇಳಿದ ಲಕ್ಷಣಗಳು ತುರ್ತು. ದಯವಿಟ್ಟು ಈಗಲೇ 108ಕ್ಕೆ ಕರೆ ಮಾಡಿ ಅಥವಾ ತುರ್ತು ವಿಭಾಗಕ್ಕೆ ಹೋಗಿ. ನಾನು ನಿಮ್ಮ ವೈದ್ಯರಿಗೆ ತಿಳಿಸುತ್ತಿದ್ದೇನೆ.',
  },
};

const TA = {
  lang: 'ta-IN',
  facts: [
    { kind: 'problem', text: 'மூட்டு வலி' },
    { kind: 'where', text: 'வலது முழங்கால்' },
    { kind: 'since', text: 'எட்டு மாதமாக' },
    { kind: 'worse', text: 'படி ஏறும்போது அதிகம்' },
    { kind: 'reports', text: 'MRI அறிக்கை உள்ளது' },
    { kind: 'second_opinion', text: 'இரண்டாவது கருத்து வேண்டும்' },
  ],
  a1: 'எட்டு மாதமா வலது முழங்கால்ல வலி இருக்கு. படி ஏறும்போது ரொம்ப வலிக்குது.',
  q1: 'வேறு மருத்துவர் என்ன சொன்னார்?',
  q2: 'காலையில் எழுந்தவுடன் வலி அதிகமாக இருக்கிறதா?',
  done: {
    stage: 'done', step: 3, language: 'ta-IN', token: 'OR-021', department: 'Orthopaedics', departmentLocal: 'Orthopaedics',
    reason: 'முழங்கால் வலிக்கு இரண்டாவது கருத்து பெற எலும்பு மருத்துவர் சரியானவர்.',
    doctor: { id: 'd_ortho', name: 'Dr. Priya Raman', gender: 'f', department: 'Orthopaedics', mode: 'online' },
    reply: 'நன்றி.',
  },
  urgent: {
    stage: 'urgent', step: 3, language: 'ta-IN', token: 'CA-004', department: 'Cardiology',
    reply: 'நீங்கள் சொன்ன நெஞ்சு வலி அவசரமானது. தயவுசெய்து உடனே 108-ஐ அழையுங்கள் அல்லது அவசர சிகிச்சைப் பிரிவுக்குச் செல்லுங்கள். உங்கள் மருத்துவருக்கு இப்போதே தெரிவிக்கிறேன்.',
  },
};

// Malayalam has no label set: labels fall back to English, Aarogya's words stay in Malayalam.
const ML = {
  lang: 'ml-IN',
  facts: [
    { kind: 'problem', text: 'കൈയിൽ ചൊറിച്ചിൽ' },
    { kind: 'since', text: 'രണ്ടാഴ്ചയായി' },
    { kind: 'worse', text: 'രാത്രി കൂടുതൽ' },
  ],
  a1: 'രണ്ടാഴ്ചയായി കൈയിൽ നല്ല ചൊറിച്ചിലുണ്ട്, രാത്രി കൂടുതലാണ്.',
  q1: 'ചുവന്ന പാടുകളോ കുമിളകളോ ഉണ്ടോ?',
  done: {
    stage: 'done', step: 3, language: 'ml-IN', token: 'DE-011', department: 'Dermatology', departmentLocal: 'ത്വക്ക് രോഗ വിഭാഗം (Dermatology)',
    reason: 'ചർമ്മത്തിലെ ചൊറിച്ചിലും പാടുകളും ത്വക്ക് രോഗ വിദഗ്ധർ നന്നായി പരിശോധിക്കും.',
    doctor: { id: 'd_derm', name: 'Dr. Anjali Nair', gender: 'f', department: 'Dermatology', mode: 'in_clinic' },
    reply: 'നന്ദി.',
  },
};

const line = (text, lang, id = 1) => ({ text, lang, id });

function previewState(name, { levelRef, speechRef, still }) {
  const base = {
    orb: 'listening', stage: 'asking', language: HI.lang, aiLine: null, heard: null, history: [], result: null,
    readOnScreen: false, offerTyping: false, typing: false, micBlocked: false, noKey: false, hint: null, started: true,
    sample: false, levelRef, speechRef, facts: [], freshFacts: [], step: 1, turn: null, still,
    tap: noop, submitText: noop, setTyping: noop, retryMic: noop, reset: noop,
  };
  const fresh = (f) => [`${f.kind}|${f.text}`];
  const hiTalk = { aiLine: line(HI.q1, HI.lang), history: [{ role: 'patient', text: HI.a1, lang: HI.lang }], facts: HI.facts.slice(0, 3) };
  switch (name) {
    case 'start': return { ...base, started: false, orb: 'idle', language: null };
    case 'nokey': return { ...base, started: false, orb: 'idle', language: null, noKey: true };
    case 'first': return { ...base, language: null, orb: 'listening' };
    case 'listening': return { ...base, ...hiTalk };
    case 'listening-first': return { ...base, aiLine: line(HI.q1, HI.lang), facts: HI.facts.slice(0, 1), freshFacts: fresh(HI.facts[0]) };
    case 'silence': return { ...base, ...hiTalk, hint: 'takeTime', aiLine: line('कोई जल्दी नहीं है। जब आप तैयार हों, बताइए।', HI.lang, 2) };
    case 'fallback': return { ...base, ...hiTalk, hint: 'takeTime', offerTyping: true, aiLine: line('माफ़ कीजिए, मैं ठीक से सुन नहीं पाई। आप लिखकर भी बता सकते हैं।', HI.lang, 3) };
    case 'thinking': return { ...base, ...hiTalk, orb: 'thinking', heard: { text: HI.a2, lang: HI.lang } };
    case 'speaking':
      return {
        ...base, orb: 'speaking', aiLine: line(HI.q3, HI.lang, 9),
        history: [{ role: 'ai', text: HI.q2, lang: HI.lang }, { role: 'patient', text: HI.a3, lang: HI.lang }],
        facts: HI.facts, freshFacts: fresh(HI.facts[4]),
      };
    case 'speaking-long':
      return { ...base, orb: 'speaking', aiLine: line(HI.long, HI.lang, 10), history: [{ role: 'ai', text: HI.q2, lang: HI.lang }, { role: 'patient', text: HI.a3, lang: HI.lang }], facts: HI.facts };
    case 'many':
      return { ...base, orb: 'speaking', aiLine: line(HI.q3, HI.lang, 11), history: [{ role: 'patient', text: HI.a3, lang: HI.lang }], facts: [...HI.facts, ...HI.more.slice(0, 3)], freshFacts: fresh(HI.more[2]) };
    case 'kn':
      return { ...base, orb: 'speaking', language: KN.lang, aiLine: line(KN.q2, KN.lang, 12), history: [{ role: 'ai', text: KN.q1, lang: KN.lang }, { role: 'patient', text: KN.a1, lang: KN.lang }], facts: KN.facts, freshFacts: fresh(KN.facts[4]) };
    case 'kn-thinking':
      return { ...base, orb: 'thinking', language: KN.lang, aiLine: line(KN.q1, KN.lang, 13), heard: { text: KN.a1, lang: KN.lang }, facts: KN.facts.slice(0, 2) };
    case 'ta':
      return { ...base, orb: 'listening', language: TA.lang, aiLine: line(TA.q2, TA.lang, 14), history: [{ role: 'ai', text: TA.q1, lang: TA.lang }, { role: 'patient', text: TA.a1, lang: TA.lang }], facts: TA.facts, freshFacts: fresh(TA.facts[5]) };
    case 'readonscreen': return { ...base, ...hiTalk, orb: 'speaking', readOnScreen: 'note', aiLine: line(HI.q2, HI.lang, 15) };
    case 'sorry': return { ...base, ...hiTalk, orb: 'paused', aiLine: line('माफ़ कीजिए, फिर से कोशिश करते हैं।', HI.lang, 16) };
    case 'typing': return { ...base, ...hiTalk, orb: 'paused', typing: true };
    case 'micblocked': return { ...base, ...hiTalk, orb: 'paused', micBlocked: true };
    case 'confirm':
    case 'confirm-speaking': {
      const facts = [...HI.facts, HI.more[3], HI.more[4]];
      const turn = { stage: 'confirming', step: 2, readback: HI.readback, reply: HI.confirmReply, language: HI.lang, facts };
      return { ...base, stage: 'confirming', orb: name === 'confirm' ? 'listening' : 'speaking', step: 2, facts, result: turn, turn };
    }
    case 'confirm-kn': {
      const facts = [...KN.facts, ...KN.idFacts];
      const turn = { stage: 'confirming', step: 2, readback: KN.readback, reply: '', language: KN.lang, facts };
      return { ...base, language: KN.lang, stage: 'confirming', orb: 'listening', step: 2, facts, result: turn, turn };
    }
    case 'pass': return { ...base, stage: 'done', orb: 'done', step: 3, facts: [...HI.facts, HI.more[3]], result: HI.done, turn: HI.done };
    case 'pass-kn': return { ...base, language: KN.lang, stage: 'done', orb: 'done', step: 3, facts: [...KN.facts, ...KN.idFacts], result: KN.done, turn: KN.done };
    case 'pass-ta': return { ...base, language: TA.lang, stage: 'done', orb: 'done', step: 3, facts: [...TA.facts, { kind: 'name', text: 'முருகன்' }], result: TA.done, turn: TA.done };
    case 'emergency': return { ...base, ...hiTalk, stage: 'urgent', orb: 'speaking', step: 3, result: HI.urgent };
    case 'emergency-kn': return { ...base, language: KN.lang, stage: 'urgent', orb: 'speaking', step: 3, facts: KN.facts.slice(0, 2), result: KN.urgent };
    case 'emergency-ta': return { ...base, language: TA.lang, stage: 'urgent', orb: 'speaking', step: 3, facts: TA.facts.slice(0, 2), result: TA.urgent };
    case 'ml': return { ...base, orb: 'speaking', language: ML.lang, aiLine: line(ML.q1, ML.lang, 20), history: [{ role: 'patient', text: ML.a1, lang: ML.lang }], facts: ML.facts, freshFacts: fresh(ML.facts[2]) };
    case 'pass-ml': return { ...base, language: ML.lang, stage: 'done', orb: 'done', step: 3, facts: ML.facts, result: ML.done, turn: ML.done };
    case 'ended': return { ...base, ...hiTalk, orb: 'done', aiLine: line('ठीक है, कोई बात नहीं। अपना ध्यान रखिए, नमस्ते।', HI.lang, 21) };
    case 'offline': return { ...base, ...hiTalk, orb: 'paused', aiLine: line('अभी इंटरनेट नहीं है। फिर से कोशिश के लिए दबाइए।', 'hi', 22) };
    case 'slow': return { ...base, ...hiTalk, orb: 'thinking', slow: true, heard: { text: HI.a2, lang: HI.lang } };
    case 'sample': return { ...base, ...hiTalk, sample: true, orb: 'speaking' };
    default: return { ...base, started: false, orb: 'idle', language: null };
  }
}

export default function PatientPreview({ name, kiosk, params }) {
  const levelRef = useRef(0.55);
  const speechRef = useRef(null);
  const [round, setRound] = useState(0);
  const v = previewState(name, { levelRef, speechRef, still: params.has('still') });
  return <PatientScreen key={round} v={v} kiosk={kiosk} cycleFixed={params.get('lang') || (name.startsWith('start') ? 'hi' : undefined)} onRestart={() => setRound((r) => r + 1)} sampleReady onSample={noop} />;
}
