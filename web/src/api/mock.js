// In-browser mock of the API (SPEC section 5 + SPEC_V3), enabled with VITE_MOCK=1. Same method names and
// response shapes as ./http.js so every screen can be built and seen without the backend.
// Optional scenario via the URL: ?mock=nokey | urgent | tts422 | kn
// Tokens are stateless ("mock.d.<doctorId>", "mock.p.<phone>") so a reload keeps you signed in.
import { ApiError } from './http.js';
import { auth } from './auth.js';

const scenario = new URLSearchParams(location.search).get('mock') || '';
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const ago = (min) => new Date(Date.now() - min * 60000).toISOString();
const keyed = () => {
  if (scenario === 'nokey') throw new ApiError(503, 'key_not_set');
};

const doctors = {
  gyn: { id: 'd_gyn', name: 'Dr. Meera Iyer', nameLocal: 'डॉक्टर मीरा अय्यर', gender: 'f', department: 'Gynaecology', mode: 'in_clinic', languages: ['en-IN', 'hi-IN', 'kn-IN', 'ta-IN'] },
  gas: { id: 'd_gastro', name: 'Dr. Arjun Rao', nameLocal: 'डॉक्टर अर्जुन राव', gender: 'm', department: 'Gastroenterology', mode: 'in_clinic', languages: ['en-IN', 'hi-IN', 'te-IN'] },
  car: { id: 'd_car', name: 'Dr. Kavya Nair', gender: 'f', department: 'Cardiology', mode: 'in_clinic', languages: ['en-IN', 'ml-IN', 'ta-IN'] },
  ort: { id: 'd_ort', name: 'Dr. Sameer Khan', gender: 'm', department: 'Orthopaedics', mode: 'online', languages: ['en-IN', 'hi-IN', 'te-IN'] },
  gen: { id: 'd_gm', name: 'Dr. Ravi Menon', gender: 'm', department: 'General Medicine', mode: 'in_clinic', languages: ['en-IN', 'kn-IN', 'ml-IN'] },
  neu: { id: 'd_neu', name: 'Dr. Vikram Shetty', gender: 'm', department: 'Neurology', mode: 'in_clinic', languages: ['en-IN', 'kn-IN', 'hi-IN'] },
};
const doctorById = (id) => Object.values(doctors).find((d) => d.id === id);
const DEPARTMENTS = ['General Medicine', 'Gastroenterology', 'Dermatology', 'Gynaecology', 'Orthopaedics', 'Cardiology', 'ENT', 'Paediatrics', 'Psychiatry', 'Neurology', 'Pulmonology'];

const patients = {
  p1: { id: '9000000101', name: 'Basavaraj Patil', nameNative: 'ಬಸವರಾಜ ಪಾಟೀಲ', displayName: 'Basavaraj Patil', age: 68, phone: '9000000101', language: 'kn-IN' },
  p2: { id: '9000000102', name: 'Sunita Verma', nameNative: 'सुनीता वर्मा', displayName: 'Sunita Verma', age: 34, phone: '9000000102', language: 'hi-IN' },
  p3: { id: '9000000103', name: 'Venkatesh Naidu', nameNative: 'వెంకటేశ్ నాయుడు', displayName: 'Venkatesh Naidu', age: 52, phone: '9000000103', language: 'te-IN' },
  p4: { id: '9000000106', name: 'Anil Verma', nameNative: 'अनिल वर्मा', displayName: 'Anil Verma', age: 59, phone: '9000000106', language: 'hi-IN' },
  p5: { id: '9000000104', name: 'Murugan Selvam', nameNative: 'முருகன் செல்வம்', displayName: 'Murugan Selvam', age: 61, phone: '9000000104', language: 'ta-IN' },
};
const patientByPhone = (phone) => Object.values(patients).find((p) => p.phone === phone);

const visits = [
  {
    visitId: 'v_urgent', token: 'CA-003', reasonEn: 'Chest pain and sweating', reasonLine: 'Heavy chest pressure · 20 minutes',
    facts: [{ kind: 'problem', text: 'सीने में भारी दबाव' }, { kind: 'since', text: '20 मिनट से' }, { kind: 'other_symptoms', text: 'बाएँ हाथ तक दर्द' }, { kind: 'history', text: 'हाई बीपी' }],
    factsEn: [{ kind: 'problem', text: 'Heavy pressure in the chest' }, { kind: 'since', text: '20 minutes' }, { kind: 'other_symptoms', text: 'Pain spreading to left arm' }, { kind: 'history', text: 'High blood pressure' }],
    quotes: [{ text: 'सीने पर भारी दबाव जैसा लग रहा है', language: 'hi-IN', english: 'It feels like heavy pressure on my chest' }],
    patient: patients.p4, department: 'Cardiology', departmentLocal: 'हृदय रोग विभाग', language: 'hi-IN', mode: 'in_clinic',
    secondOpinion: false, urgent: true, urgentReason: 'Chest pain spreading to the left arm for 20 minutes, sweating.',
    createdAt: ago(4), briefPlayed: false, feedback: null, doctor: doctors.car,
    reason: 'सीने में दर्द और पसीना',
    brief: 'Anil Verma, 59, reports chest pain that started 20 minutes ago and spreads to his left arm, with sweating. He described it as heavy pressure. He has high blood pressure. The conversation was stopped and he was told to get emergency help. Please see him immediately.',
    record: { chief_complaint: 'Chest pain spreading to left arm', onset: '20 minutes ago', past_history: 'High blood pressure', patient_phrases: ['सीने पर भारी दबाव जैसा लग रहा है'] },
  },
  {
    visitId: 'v_gyn', token: 'GY-005', reasonEn: 'Irregular periods for three months', reasonLine: 'Irregular, heavier periods · 3 months',
    facts: [{ kind: 'problem', text: 'पीरियड्स अनियमित' }, { kind: 'since', text: '3 महीने से' }, { kind: 'severity', text: 'दर्द 6/10' }, { kind: 'better', text: 'आराम से ठीक' }, { kind: 'allergy', text: 'कोई एलर्जी नहीं' }],
    factsEn: [{ kind: 'problem', text: 'Irregular, heavier periods' }, { kind: 'since', text: '3 months' }, { kind: 'severity', text: 'Pain 6 out of 10' }, { kind: 'better', text: 'Eases with rest' }, { kind: 'allergy', text: 'No known allergies' }],
    quotes: [{ text: 'पिछले तीन महीने से पीरियड्स ठीक से नहीं आ रहे', language: 'hi-IN', english: 'For three months my periods have not been coming properly' }],
    patient: patients.p2, department: 'Gynaecology', departmentLocal: 'स्त्री रोग विभाग', language: 'hi-IN', mode: 'in_clinic',
    secondOpinion: false, urgent: false, createdAt: ago(18), briefPlayed: false, feedback: null, doctor: doctors.gyn,
    reason: 'महीने की तकलीफ़ के लिए',
    brief: 'Sunita Verma, 34, has had irregular periods for three months with heavier bleeding and lower belly pain on the first two days. Pain is about 6 out of 10 and eases with rest. No fever. She has taken nothing for it. No known allergies. She asked that this stays private.',
    record: { chief_complaint: 'Irregular periods, heavier bleeding', onset: '3 months ago', severity: '6 / 10', allergies: 'None known', patient_phrases: ['पिछले तीन महीने से पीरियड्स ठीक से नहीं आ रहे'] },
  },
  {
    visitId: 'v_gas_old', token: 'GE-009', reasonEn: 'Burning upper stomach', reasonLine: 'Burning upper stomach · 3 days',
    facts: [{ kind: 'problem', text: 'पेट में जलन' }, { kind: 'since', text: '3 दिन से' }],
    factsEn: [{ kind: 'problem', text: 'Burning upper stomach' }, { kind: 'since', text: '3 days' }, { kind: 'worse', text: 'After meals' }],
    quotes: [], patient: patients.p2, department: 'Gastroenterology', departmentLocal: 'पेट रोग विभाग', language: 'hi-IN', mode: 'in_clinic',
    secondOpinion: false, urgent: false, createdAt: ago(60 * 24 * 6), briefPlayed: true, feedback: { accurate: true }, doctor: doctors.gas,
    reason: 'पेट की जलन',
    brief: 'Sunita Verma, 34, has had a burning feeling in the upper stomach for three days, worse after meals. An antacid helped a little. No vomiting. No known allergies.',
    record: { chief_complaint: 'Burning upper stomach', onset: '3 days ago' },
  },
  {
    visitId: 'v_gas', token: 'GE-016', reasonEn: 'Stomach pain after food', reasonLine: 'Stomach pain after food · 1 week',
    facts: [{ kind: 'problem', text: 'சாப்பிட்ட பிறகு வயிற்று வலி' }, { kind: 'since', text: 'ஒரு வாரமாக' }],
    factsEn: [{ kind: 'problem', text: 'Stomach pain after food' }, { kind: 'since', text: '1 week' }, { kind: 'history', text: 'Smoker' }],
    quotes: [{ text: 'சாப்பிட்டதும் வயிறு எரியுது', language: 'ta-IN', english: 'My stomach burns as soon as I eat' }],
    patient: patients.p5, department: 'Gastroenterology', departmentLocal: 'வயிறு நோய் பிரிவு', language: 'ta-IN', mode: 'in_clinic',
    secondOpinion: false, urgent: false, createdAt: ago(9), briefPlayed: false, feedback: null, doctor: doctors.gas,
    reason: 'வயிற்று வலி',
    brief: 'Murugan Selvam, 61, has had stomach pain after food for a week, a burning feeling soon after eating. He smokes. No vomiting or black stools. He has not taken anything for it.',
    record: { chief_complaint: 'Stomach pain after food', onset: '1 week ago' },
  },
  {
    visitId: 'v_knee', token: 'OR-021', reasonEn: 'Second opinion on knee pain', reasonLine: 'Right knee pain · 8 months',
    facts: [{ kind: 'problem', text: 'మోకాలి నొప్పి' }, { kind: 'since', text: '8 నెలలుగా' }, { kind: 'worse', text: 'మెట్లు ఎక్కేటప్పుడు' }, { kind: 'reports', text: 'MRI రిపోర్ట్' }, { kind: 'second_opinion', text: 'రెండో అభిప్రాయం' }],
    factsEn: [{ kind: 'problem', text: 'Right knee pain' }, { kind: 'since', text: '8 months' }, { kind: 'worse', text: 'Climbing stairs' }, { kind: 'reports', text: 'MRI report' }, { kind: 'second_opinion', text: 'Wants a second opinion' }],
    quotes: [{ text: 'మెట్లు ఎక్కేటప్పుడు చాలా నొప్పి', language: 'te-IN', english: 'It hurts a lot when climbing stairs' }],
    patient: patients.p3, department: 'Orthopaedics', language: 'te-IN', mode: 'online',
    secondOpinion: true, urgent: false, createdAt: ago(42), briefPlayed: true, feedback: { accurate: true }, doctor: doctors.ort,
    reason: 'మోకాలి నొప్పికి రెండో అభిప్రాయం',
    brief: 'Venkatesh Naidu, 52, wants a second opinion on right knee pain for eight months. Another doctor suggested surgery after an MRI. Pain is worse on stairs and in the morning. He brings the MRI report. No injury he remembers.',
    record: { chief_complaint: 'Right knee pain', onset: '8 months ago', second_opinion: true, reports: 'MRI', patient_phrases: ['మెట్లు ఎక్కేటప్పుడు చాలా నొప్పి'] },
  },
  {
    visitId: 'v_dia', token: 'GM-011', reasonEn: 'Diabetes check, high sugar', reasonLine: 'Tiredness · 2 weeks',
    facts: [{ kind: 'problem', text: 'ಸುಸ್ತು' }, { kind: 'since', text: 'ಎರಡು ವಾರದಿಂದ' }, { kind: 'history', text: '12 ವರ್ಷದ ಸಕ್ಕರೆ ಕಾಯಿಲೆ' }, { kind: 'other_symptoms', text: 'ಕಾಲುಗಳಲ್ಲಿ ಜುಮ್ಮು' }],
    factsEn: [{ kind: 'problem', text: 'Tiredness' }, { kind: 'since', text: '2 weeks' }, { kind: 'history', text: 'Diabetes, 12 years' }, { kind: 'other_symptoms', text: 'Tingling in both feet' }],
    quotes: [{ text: 'ಕಾಲುಗಳಲ್ಲಿ ಜುಮ್ಮೆನಿಸುತ್ತದೆ', language: 'kn-IN', english: 'My feet feel tingly' }],
    patient: patients.p1, department: 'General Medicine', departmentLocal: 'ಸಾಮಾನ್ಯ ವೈದ್ಯಕೀಯ ವಿಭಾಗ', language: 'kn-IN', mode: 'in_clinic',
    secondOpinion: false, urgent: false, createdAt: ago(60 * 24 * 10), briefPlayed: true, feedback: null, doctor: doctors.gen,
    reason: 'ಸಕ್ಕರೆ ಕಾಯಿಲೆ ತಪಾಸಣೆ',
    brief: 'Basavaraj Patil, 68, with diabetes for 12 years, feels more tired over two weeks and his home sugar readings are around 220 fasting. He takes his tablets but sometimes misses the evening dose. Mild tingling in both feet.',
    record: { chief_complaint: 'Tiredness, high sugar readings', onset: '2 weeks ago', medicines_taken: 'Diabetes tablets, evening dose sometimes missed', patient_phrases: ['ಕಾಲುಗಳಲ್ಲಿ ಜುಮ್ಮೆನಿಸುತ್ತದೆ'] },
  },
];

const prescriptions = [
  { id: 'rx_1', visitId: 'v_dia', medicine: 'Metformin 500 mg', dose: '1 tablet twice a day after food', days: 30, createdAt: ago(60 * 24 * 10) },
  { id: 'rx_2', visitId: 'v_gas_old', medicine: 'Pantoprazole 40 mg', dose: '1 tablet every morning before breakfast', days: 14, createdAt: ago(60 * 24 * 6) },
  { id: 'rx_3', visitId: 'v_gas_old', medicine: 'Iron tablet', dose: '1 tablet once a day after lunch', days: 30, createdAt: ago(60 * 24 * 6) },
];
const checkins = [
  { id: 'c1', prescriptionId: 'rx_1', visitId: 'v_dia', status: 'missed', createdAt: ago(60 * 24 * 2) },
  { id: 'c2', prescriptionId: 'rx_1', visitId: 'v_dia', status: 'missed', createdAt: ago(60 * 24) },
];
const alerts = [
  { id: 'a1', visitId: 'v_dia', patient: patients.p1, language: 'kn-IN', type: 'missed_doses', detail: 'Missed the evening dose two days in a row.', createdAt: ago(60 * 20), resolved: false },
];
const doses = {}; // `${rxId}|${yyyy-mm-dd}|${slot}` -> 'taken' | 'missed'
const ringing = {}; // phone -> { checkinId, prescriptionId }
const failedPins = {};

// ---------- auth ----------
function me(side) {
  const token = side === 'doctor' ? auth.doctorToken() : auth.patientToken();
  const m = token && token.match(side === 'doctor' ? /^mock\.d\.(.+)$/ : /^mock\.p\.(\d{10})$/);
  if (!m) {
    if (token) auth.expired(side);
    throw new ApiError(401, 'unauthorized');
  }
  if (side === 'doctor') {
    const d = doctorById(m[1]);
    if (!d) {
      auth.expired('doctor');
      throw new ApiError(401, 'unauthorized');
    }
    return d;
  }
  return patientByPhone(m[1]) || newPatient(m[1]);
}
function newPatient(phone) {
  const p = { id: phone, name: null, nameNative: null, displayName: 'New patient', age: null, phone, language: null };
  patients[`p_${phone}`] = p;
  return p;
}
const mine = (d) => visits.filter((v) => v.doctor?.id === d.id);
const visitOf = (id) => visits.find((x) => x.visitId === id);

function addVisit(s, { department, departmentLocal = null, doctorKey, token, reason = null, urgent = false }) {
  const name = s.facts.find((f) => f.kind === 'name')?.text;
  const patient = s.known || { id: `anon_${Date.now()}`, name: null, nameNative: name || null, displayName: name || `Walk-in patient (${script.language === 'kn-IN' ? 'Kannada' : 'Hindi'})`, phone: null };
  const v = {
    visitId: `v_${Date.now()}`, token, reasonEn: null, reasonLine: null, facts: s.facts, factsEn: [], quotes: [],
    patient, department, departmentLocal, language: script.language, mode: 'in_clinic', secondOpinion: false, urgent,
    urgentReason: urgent ? 'Chest pain with breathlessness.' : null, createdAt: new Date().toISOString(), briefPlayed: false,
    feedback: null, doctor: doctors[doctorKey], reason, brief: 'A new patient just finished talking to Aarogya.', record: {},
  };
  visits.unshift(v);
  return v;
}

// ---------- medicines ----------
const SLOT_HOUR = { morning: 8, afternoon: 14, night: 21 };
function timesFor(dose) {
  const d = String(dose).toLowerCase();
  if (/three times|thrice|3 times/.test(d)) return ['morning', 'afternoon', 'night'];
  if (/twice|two times|2 times/.test(d)) return ['morning', 'night'];
  if (/lunch|afternoon/.test(d)) return ['afternoon'];
  if (/night|bed|dinner|evening/.test(d)) return ['night'];
  return ['morning'];
}
const dayKey = (d = new Date()) => d.toISOString().slice(0, 10);
function medicinesFor(p) {
  const pv = visits.filter((v) => v.patient?.id === p.id).map((v) => v.visitId);
  const hour = new Date().getHours() + new Date().getMinutes() / 60;
  return prescriptions
    .filter((rx) => pv.includes(rx.visitId))
    .map((rx) => {
      const v = visitOf(rx.visitId);
      const dayNumber = Math.floor((Date.now() - new Date(rx.createdAt)) / 864e5) + 1;
      const times = timesFor(rx.dose);
      const today = times.map((slot) => {
        const mark = doses[`${rx.id}|${dayKey()}|${slot}`];
        const h = SLOT_HOUR[slot];
        return { slot, status: mark || (hour < h - 1 ? 'upcoming' : hour > h + 4 ? 'missed' : 'due') };
      });
      return {
        prescriptionId: rx.id, medicine: rx.medicine, dose: rx.dose, days: rx.days, dayNumber: Math.min(dayNumber, rx.days), times, today,
        doctorName: v?.doctor?.name, department: v?.department, startedAt: rx.createdAt, active: dayNumber <= rx.days,
      };
    });
}
function meResponse(p) {
  const own = visits.filter((v) => v.patient?.id === p.id).sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));
  const open = own.find((v) => Date.now() - new Date(v.createdAt) < 12 * 36e5);
  const medicines = medicinesFor(p).filter((m) => m.active);
  const next = new Date();
  next.setHours(20, 30, 0, 0);
  if (next < new Date()) next.setDate(next.getDate() + 1);
  return {
    patient: { name: p.name, nameNative: p.nameNative, phone: p.phone, language: p.language },
    openVisit: open
      ? { visitId: open.visitId, token: open.token, department: open.department, departmentLocal: open.departmentLocal || null, doctor: open.doctor, createdAt: open.createdAt, reasonLine: open.reasonLine, urgent: open.urgent }
      : null,
    medicines,
    prescriptions: medicinesFor(p),
    visits: own.map((v) => ({ visitId: v.visitId, date: v.createdAt, department: v.department, departmentLocal: v.departmentLocal || null, doctorName: v.doctor?.name, doctorNameLocal: v.doctor?.nameLocal || null, reasonLine: v.reasonLine, token: v.token })),
    nextCheckin: medicines.length ? { prescriptionId: medicines[0].prescriptionId, dueAt: next.toISOString() } : null,
    ringing: ringing[p.phone] || null,
  };
}

// ---------- scripted patient conversations (v2 shapes: facts, step, departmentLocal, token, readback) ----------
// ?mock=kn runs the Kannada script; ?mock=urgent turns the first answer into an emergency.
const SCRIPTS = {
  hi: {
    language: 'hi-IN',
    heard: ['नमस्ते, मुझे तीन दिन से पेट में जलन है, खाने के बाद बढ़ जाती है', 'ऊपर की तरफ़, छाती के ठीक नीचे', 'कल एंटासिड ली थी, थोड़ा आराम मिला', 'मेरा नाम सुनीता वर्मा है, नंबर 98765 43210', 'हाँ, सही है'],
    replies: ['जलन पेट के किस हिस्से में है?', 'कोई दवा ली है इसके लिए?', 'अच्छा। आपका नाम और फ़ोन नंबर बताइए।'],
    facts: [
      [{ kind: 'problem', text: 'पेट में जलन' }, { kind: 'since', text: '3 दिन से' }, { kind: 'worse', text: 'खाने के बाद बढ़ती है' }],
      [{ kind: 'where', text: 'ऊपरी पेट' }],
      [{ kind: 'tried', text: 'एंटासिड से थोड़ा आराम' }],
      [{ kind: 'name', text: 'सुनीता वर्मा' }, { kind: 'phone', text: '98765 43210' }],
    ],
    confirm: 'मैं एक बार दोहरा देती हूँ। आप सुनीता वर्मा हैं, नंबर 98765 43210। तीन दिन से ऊपरी पेट में जलन है जो खाने के बाद बढ़ती है। क्या यह सही है?',
    readback: ['सुनीता वर्मा, फ़ोन 98765 43210', 'ऊपरी पेट में जलन', '3 दिन से', 'खाने के बाद बढ़ती है', 'एंटासिड से थोड़ा आराम'],
    change: 'ज़रूर। बताइए, क्या बदलना है?',
    done: { department: 'Gastroenterology', departmentLocal: 'पेट रोग विभाग', token: 'GE-014', reason: 'ऊपरी पेट की जलन जो खाने के बाद बढ़ती है, इसे पेट के डॉक्टर अच्छे से देखते हैं।', doctorKey: 'gas',
      reply: 'धन्यवाद सुनीता जी। आप पेट रोग विभाग में डॉ. अर्जुन राव से मिलेंगी। आपका टोकन GE-014 है।' },
    silence: 'कोई जल्दी नहीं है। जब आप तैयार हों, बताइए।',
    unclear: 'माफ़ कीजिए, मैं ठीक से सुन नहीं पाई। क्या आप एक बार फिर बता सकते हैं?',
    urgent: 'आपने सीने में दर्द और साँस फूलने की बात कही। इसमें देर नहीं करनी चाहिए। कृपया अभी 108 पर कॉल करें।',
  },
  kn: {
    language: 'kn-IN',
    heard: ['ನಮಸ್ಕಾರ, ನನಗೆ ಒಂದು ವಾರದಿಂದ ತಲೆನೋವು ಇದೆ', 'ಬಲ ಭಾಗದಲ್ಲಿ, ಬೆಳಕು ನೋಡಿದರೆ ಜಾಸ್ತಿ ಆಗುತ್ತೆ', 'ಇಲ್ಲ, ಯಾವ ಮಾತ್ರೆಯೂ ತೆಗೆದುಕೊಂಡಿಲ್ಲ', 'ನನ್ನ ಹೆಸರು ಲಕ್ಷ್ಮಿ, ನಂಬರ್ 98450 00022', 'ಹೌದು, ಸರಿ'],
    replies: ['ನೋವು ತಲೆಯ ಯಾವ ಭಾಗದಲ್ಲಿ ಹೆಚ್ಚು ಇದೆ?', 'ಇದಕ್ಕೆ ಏನಾದರೂ ಮಾತ್ರೆ ತೆಗೆದುಕೊಂಡಿದ್ದೀರಾ?', 'ಸರಿ. ನಿಮ್ಮ ಹೆಸರು ಮತ್ತು ಫೋನ್ ನಂಬರ್ ಹೇಳಿ.'],
    facts: [
      [{ kind: 'problem', text: 'ತಲೆನೋವು' }, { kind: 'since', text: 'ಒಂದು ವಾರದಿಂದ' }],
      [{ kind: 'where', text: 'ತಲೆಯ ಬಲ ಭಾಗ' }, { kind: 'worse', text: 'ಬೆಳಕಿನಲ್ಲಿ ಹೆಚ್ಚು ನೋವು' }],
      [{ kind: 'tried', text: 'ಇನ್ನೂ ಯಾವ ಮಾತ್ರೆಯೂ ಇಲ್ಲ' }],
      [{ kind: 'name', text: 'ಲಕ್ಷ್ಮಿ' }, { kind: 'phone', text: '98450 00022' }],
    ],
    confirm: 'ಒಮ್ಮೆ ಹೇಳುತ್ತೇನೆ. ನೀವು ಲಕ್ಷ್ಮಿ, ನಂಬರ್ 98450 00022. ಒಂದು ವಾರದಿಂದ ಬಲ ಭಾಗದಲ್ಲಿ ತಲೆನೋವು. ಇದು ಸರಿಯೇ?',
    readback: ['ಲಕ್ಷ್ಮಿ, ಫೋನ್ 98450 00022', 'ಒಂದು ವಾರದಿಂದ ಬಲ ಭಾಗದ ತಲೆನೋವು', 'ಬೆಳಕಿನಲ್ಲಿ ನೋವು ಹೆಚ್ಚು', 'ಇನ್ನೂ ಯಾವ ಮಾತ್ರೆಯೂ ತೆಗೆದುಕೊಂಡಿಲ್ಲ'],
    change: 'ಖಂಡಿತ. ಏನು ಬದಲಿಸಬೇಕು?',
    done: { department: 'Neurology', departmentLocal: 'ನರರೋಗ ವಿಭಾಗ', token: 'NE-007', reason: 'ಒಂದು ವಾರದ ತಲೆನೋವನ್ನು ನರರೋಗ ವೈದ್ಯರು ಚೆನ್ನಾಗಿ ನೋಡುತ್ತಾರೆ.', doctorKey: 'neu',
      reply: 'ಧನ್ಯವಾದ ಲಕ್ಷ್ಮಿ ಅವರೇ. ನೀವು ನರರೋಗ ವಿಭಾಗದಲ್ಲಿ ಡಾಕ್ಟರ್ ವಿಕ್ರಮ್ ಶೆಟ್ಟಿ ಅವರನ್ನು ಭೇಟಿಯಾಗುತ್ತೀರಿ.' },
    silence: 'ಪರವಾಗಿಲ್ಲ, ನಿಧಾನವಾಗಿ ಹೇಳಿ.',
    unclear: 'ಕ್ಷಮಿಸಿ, ಸರಿಯಾಗಿ ಕೇಳಿಸಲಿಲ್ಲ. ಮತ್ತೊಮ್ಮೆ ಹೇಳುತ್ತೀರಾ?',
    urgent: 'ನೀವು ಹೇಳಿದ್ದು ತುರ್ತು ವಿಷಯ. ದಯವಿಟ್ಟು ಈಗಲೇ 108ಗೆ ಕರೆ ಮಾಡಿ.',
  },
};
const script = SCRIPTS[scenario === 'kn' ? 'kn' : 'hi'];
const SCRIPT_HEARD = script.heard;
const sessions = {};

function silentWav(seconds) {
  const rate = 8000;
  const n = Math.round(rate * seconds);
  const buf = new ArrayBuffer(44 + n * 2);
  const v = new DataView(buf);
  const w = (o, s) => [...s].forEach((c, i) => v.setUint8(o + i, c.charCodeAt(0)));
  w(0, 'RIFF'); v.setUint32(4, 36 + n * 2, true); w(8, 'WAVE'); w(12, 'fmt ');
  v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true);
  v.setUint32(24, rate, true); v.setUint32(28, rate * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true);
  w(36, 'data'); v.setUint32(40, n * 2, true);
  let bin = '';
  new Uint8Array(buf).forEach((b) => (bin += String.fromCharCode(b)));
  return btoa(bin);
}

const STEP = { asking: 1, confirming: 2, done: 3, urgent: 3 };
function patientTurn(s, { text, event }) {
  const sc = script;
  const out = (o) => ({
    language: sc.language, department: null, departmentLocal: null, reason: null, doctor: null, visitId: null, token: null,
    facts: s.facts, fallback: false, ...o, step: STEP[o.stage],
  });
  if (event) {
    s.fails += 1;
    return out({ reply: event === 'silence' ? sc.silence : sc.unclear, stage: s.stage, fallback: s.fails >= 2 });
  }
  s.fails = 0;
  if (scenario === 'urgent' || /chest|सीने|साँस नहीं|ಎದೆ/i.test(text)) {
    s.stage = 'urgent';
    const v = addVisit(s, { department: 'Cardiology', doctorKey: 'car', token: 'CA-004', urgent: true });
    return out({ stage: 'urgent', visitId: v.visitId, token: v.token, department: 'Cardiology', reply: sc.urgent });
  }
  if (s.stage === 'confirming') {
    if (/बदल|change|नहीं|ಬದಲ|ಇಲ್ಲ/i.test(text)) {
      s.stage = 'asking';
      return out({ stage: 'asking', reply: sc.change });
    }
    s.stage = 'done';
    const d = sc.done;
    const v = addVisit(s, { department: d.department, departmentLocal: d.departmentLocal, doctorKey: d.doctorKey, token: d.token, reason: d.reason });
    return out({ stage: 'done', department: d.department, departmentLocal: d.departmentLocal, doctor: doctors[d.doctorKey], visitId: v.visitId, token: d.token, reason: d.reason, reply: d.reply });
  }
  const i = Math.min(s.step, sc.facts.length - 1);
  s.facts = [...s.facts, ...sc.facts[i].filter((f) => !s.facts.some((x) => x.kind === f.kind && x.text === f.text))];
  s.step += 1;
  if (s.known && s.step === 1) s.facts = [{ kind: 'name', text: s.known.nameNative || s.known.name }, ...s.facts];
  if (s.step <= sc.replies.length - (s.known ? 1 : 0)) return out({ stage: 'asking', reply: sc.replies[s.step - 1] });
  s.stage = 'confirming';
  return out({ stage: 'confirming', reply: sc.confirm, readback: sc.readback, department: sc.done.department, departmentLocal: sc.done.departmentLocal });
}

const CHECKIN = {
  'hi-IN': [
    'नमस्ते, आरोग्य से बोल रही हूँ। क्या आज की दवा ले ली?',
    'अच्छा। अब तबीयत कैसी है? पहले से बेहतर?',
    'धन्यवाद। आपके डॉक्टर को बता दूँगी। दवा समय पर लेते रहिए।',
  ],
  'kn-IN': [
    'ನಮಸ್ಕಾರ, ಆರೋಗ್ಯದಿಂದ ಮಾತನಾಡುತ್ತಿದ್ದೇನೆ. ಇಂದಿನ ಮಾತ್ರೆ ತೆಗೆದುಕೊಂಡಿರಾ?',
    'ಸರಿ. ಈಗ ಹೇಗೆ ಅನಿಸುತ್ತಿದೆ? ಮೊದಲಿಗಿಂತ ಉತ್ತಮವೇ?',
    'ಧನ್ಯವಾದ. ನಿಮ್ಮ ವೈದ್ಯರಿಗೆ ತಿಳಿಸುತ್ತೇವೆ. ದಯವಿಟ್ಟು ಮಾತ್ರೆ ತಪ್ಪಿಸಬೇಡಿ.',
  ],
};
function startCheckin(rxId, phone) {
  const rx = prescriptions.find((r) => r.id === rxId);
  if (!rx) throw new ApiError(404, 'prescription_not_found');
  const v = visitOf(rx.visitId);
  const language = CHECKIN[v.language] ? v.language : 'hi-IN';
  const sessionId = `c_${rxId}_${Date.now()}`;
  sessions[sessionId] = { step: 0, rx, v, language };
  if (phone) delete ringing[phone];
  return { sessionId, language, reply: CHECKIN[language][0] };
}

let sttIndex = 0;
export const mock = {
  async warm() {
    return { ok: true };
  },
  async health() {
    await wait(80);
    return { ok: true, voiceAI: scenario !== 'nokey' };
  },
  async stt(blob, purpose) {
    keyed();
    await wait(700);
    if (!blob || blob.size < 200) return { text: '', language: null };
    // My health sign-in: a spoken phone number or code.
    if (purpose === 'phone') return { text: 'नौ शून्य शून्य शून्य शून्य शून्य शून्य एक शून्य दो', language: 'hi-IN', confidence: 0.9 };
    if (purpose === 'code') return { text: 'चार आठ दो एक', language: 'hi-IN', confidence: 0.9 };
    const text = SCRIPT_HEARD[sttIndex % SCRIPT_HEARD.length];
    sttIndex += 1;
    return { text, language: script.language, confidence: 0.92 };
  },
  async tts(text) {
    keyed();
    await wait(500);
    if (scenario === 'tts422') throw new ApiError(422, 'tts_unsupported');
    return { audio: silentWav(Math.min(8, Math.max(1.5, text.length / 22))), mime: 'audio/wav' };
  },
  async session(kiosk, known = false) {
    keyed();
    const sessionId = `s_${Math.random().toString(36).slice(2, 8)}`;
    sessions[sessionId] = { step: 0, fails: 0, stage: 'asking', facts: [], known: known ? me('patient') : null };
    sttIndex = 0;
    return { sessionId };
  },
  async turn({ sessionId, text, event }) {
    keyed();
    await wait(900);
    return patientTurn(sessions[sessionId], { text, event });
  },
  async sampleConversation() {
    await wait(100);
    const sc = SCRIPTS.hi;
    const acc = [];
    const turns = [];
    sc.replies.forEach((reply, i) => {
      acc.push(...sc.facts[i]);
      turns.push({ role: 'patient', text: sc.heard[i] });
      turns.push({ role: 'assistant', text: reply, language: sc.language, stage: 'asking', step: 1, facts: [...acc] });
    });
    acc.push(...sc.facts[3]);
    turns.push({ role: 'patient', text: sc.heard[3] });
    turns.push({ role: 'assistant', text: sc.confirm, language: sc.language, stage: 'confirming', step: 2, facts: [...acc], readback: sc.readback });
    turns.push({ role: 'patient', text: sc.heard[4] });
    turns.push({ role: 'assistant', text: sc.done.reply, language: sc.language, stage: 'done', step: 3, facts: [...acc] });
    const d = sc.done;
    return { language: sc.language, turns, result: { language: sc.language, department: d.department, departmentLocal: d.departmentLocal, token: d.token, reason: d.reason, doctor: doctors.gas, facts: acc } };
  },

  // ---------- doctor ----------
  async doctors() {
    await wait(100);
    return Object.values(doctors).map(({ id, name, nameLocal, department, languages, gender }) => ({ id, name, nameLocal, department, languages, gender }));
  },
  async doctorSignup({ name, department, languages, pin }) {
    await wait(300);
    if (!String(name || '').trim() || !DEPARTMENTS.includes(department) || !/^\d{4}$/.test(String(pin))) throw new ApiError(400, 'bad_request');
    const id = `d_new_${Date.now()}`;
    const d = { id, name: /^dr/i.test(name.trim()) ? name.trim() : `Dr. ${name.trim()}`, gender: 'f', department, mode: 'in_clinic', languages: languages || [] };
    doctors[id] = d;
    return { token: `mock.d.${id}`, doctor: d };
  },
  async doctorLogin(doctorId, pin) {
    await wait(300);
    const d = doctorById(doctorId);
    const f = failedPins[doctorId] || { n: 0, until: 0 };
    if (Date.now() < f.until) throw new ApiError(429, 'too_many_attempts');
    if (!d || (String(pin) !== '1234' && !doctorId.startsWith('d_new_'))) {
      f.n += 1;
      if (f.n >= 5) Object.assign(f, { n: 0, until: Date.now() + 60000 });
      failedPins[doctorId] = f;
      throw new ApiError(401, 'wrong_pin');
    }
    delete failedPins[doctorId];
    return { token: `mock.d.${doctorId}`, doctor: d };
  },
  async doctorLogout() {
    return { ok: true };
  },
  async queue() {
    await wait(120);
    const d = me('doctor');
    return mine(d).map(({ brief, record, doctor, facts, factsEn, quotes, ...row }) => ({ ...row, chiefComplaint: factsEn?.[0]?.text || null }));
  },
  async visit(id) {
    await wait(120);
    const d = me('doctor');
    const v = visitOf(id);
    if (!v) throw new ApiError(404, 'not_found');
    if (v.doctor?.id !== d.id) throw new ApiError(403, 'forbidden');
    return {
      ...v, id: v.visitId, briefLanguage: 'en-IN', transcript: [],
      prescriptions: prescriptions.filter((p) => p.visitId === id),
      checkins: checkins.filter((c) => c.visitId === id),
    };
  },
  async patient(id) {
    await wait(120);
    const d = me('doctor');
    const own = visits.filter((v) => v.patient?.id === id);
    if (!own.some((v) => v.doctor?.id === d.id)) throw new ApiError(403, 'forbidden');
    return {
      patient: own[0]?.patient,
      visits: own.map((v) => ({
        visitId: v.visitId, createdAt: v.createdAt, department: v.department, factsEn: v.factsEn, reasonLine: v.reasonLine, urgent: v.urgent,
        chiefComplaint: v.record?.chief_complaint, language: v.language, brief: v.brief, doctorId: v.doctor?.id, doctorName: v.doctor?.name,
        prescriptions: prescriptions.filter((p) => p.visitId === v.visitId),
      })),
    };
  },
  async markPlayed(id) {
    me('doctor');
    const v = visitOf(id);
    if (v) v.briefPlayed = true;
    return { ok: true };
  },
  async feedback(id, accurate, note) {
    me('doctor');
    const v = visitOf(id);
    if (v) v.feedback = { accurate, note };
    return { ok: true };
  },
  async addPrescription(visitId, rx) {
    me('doctor');
    const p = { id: `rx_${Date.now()}`, visitId, ...rx, createdAt: new Date().toISOString() };
    prescriptions.push(p);
    return p;
  },
  async alerts() {
    await wait(100);
    const d = me('doctor');
    const ids = new Set(mine(d).map((v) => v.patient?.id));
    return alerts.filter((a) => ids.has(a.patient?.id));
  },
  async resolveAlert(id) {
    me('doctor');
    const a = alerts.find((x) => x.id === id);
    if (a) a.resolved = true;
    return { ok: true };
  },
  async urgentCount() {
    await wait(80);
    me('doctor');
    const items = visits.filter((v) => v.urgent && Date.now() - new Date(v.createdAt) < 12 * 36e5).map((v) => ({ token: v.token, department: v.department }));
    return { count: items.length, items };
  },
  async ring(phone) {
    await wait(150);
    const p = patientByPhone(phone);
    const rx = p && medicinesFor(p)[0];
    if (!rx) throw new ApiError(404, 'no_prescription');
    ringing[phone] = { checkinId: `ring_${Date.now()}`, prescriptionId: rx.prescriptionId };
    return { ok: true, ringing: ringing[phone] };
  },
  async checkinStart(prescriptionId) {
    keyed();
    me('doctor');
    await wait(700);
    return startCheckin(prescriptionId);
  },
  async checkinTurn({ sessionId, event }) {
    keyed();
    await wait(800);
    const s = sessions[sessionId];
    const lines = CHECKIN[s.language];
    if (event) return { language: s.language, reply: s.language === 'kn-IN' ? 'ಪರವಾಗಿಲ್ಲ, ನಿಧಾನವಾಗಿ ಹೇಳಿ.' : 'कोई बात नहीं, आराम से बताइए।', status: null, done: false };
    s.step += 1;
    if (s.step === 1) return { language: s.language, reply: lines[1], status: 'taken', done: false };
    checkins.push({ id: `c_${Date.now()}`, prescriptionId: s.rx.id, visitId: s.v.visitId, status: 'taken', createdAt: new Date().toISOString() });
    return { language: s.language, reply: lines[2], status: 'taken', done: true, alerts: [] };
  },

  // ---------- patient (My health) ----------
  async patientOtp(phone) {
    await wait(250);
    if (!/^[6-9]\d{9}$/.test(String(phone))) throw new ApiError(400, 'bad_phone');
    return { demoCode: '4821' };
  },
  async patientLogin(phone, code) {
    await wait(300);
    if (String(code) !== '4821') throw new ApiError(401, 'wrong_code');
    const p = patientByPhone(phone) || newPatient(phone);
    return { token: `mock.p.${phone}`, patient: { name: p.name, nameNative: p.nameNative, phone, language: p.language } };
  },
  async me() {
    await wait(120);
    return meResponse(me('patient'));
  },
  async dose(prescriptionId, slot, status) {
    me('patient');
    doses[`${prescriptionId}|${dayKey()}|${slot}`] = status;
    return { ok: true };
  },
  async ringLater() {
    delete ringing[me('patient').phone];
    return { ok: true, ringing: null };
  },
  async patientLogout() {
    return { ok: true };
  },
  async answerCheckin(prescriptionId) {
    keyed();
    const p = me('patient');
    await wait(600);
    return startCheckin(prescriptionId, p.phone);
  },
};
