// All seed data, taken from the wireframes. Times that the wireframes show as "Today, 6:30 PM" are computed
// from the real clock at seed time so the demo always reads naturally.
import { nextSlot, tomorrowAt, fromIst } from '../web/src/ui/format.js';
import { SAMPLE_INTAKE, intakeScript, briefFor } from '../web/src/voice/scripts.js';

export const ONLINE_FEE = 300;
export const DELIVERY_FEE = 20;

/** Price per tablet. Wireframe: Paracetamol 9 tablets ₹45, Cetirizine 3 tablets ₹16. */
export const MEDICINE_PRICES = {
  paracetamol: 5,
  cetirizine: 5.33,
  default: 4,
};

export function seedData(now = new Date()) {
  const t = now.getTime();
  const ago = (min) => new Date(t - min * 60000).toISOString();

  const patients = [
    {
      id: 'p_ravi', phone: '9000000001', name: 'Ravi', age: 34, sex: 'Male', language: 'te', script: 'latin', langLearned: true,
      address: { house: '', landmark: '', area: 'Madhapur' },
      location: { lat: 17.4483, lng: 78.3915, label: 'Madhapur, Hyderabad' },
      createdAt: '2026-09-01T10:00:00.000Z',
    },
    {
      id: 'p_lakshmi', phone: '9000000002', name: 'Lakshmi', age: 52, sex: 'Female', language: 'te', script: 'latin', langLearned: true,
      address: { house: '', landmark: '', area: 'Kukatpally' }, location: null, createdAt: '2026-10-02T10:00:00.000Z',
    },
    {
      id: 'p_farah', phone: '9000000003', name: 'Farah', age: 29, sex: 'Female', language: 'hi', script: 'latin', langLearned: true,
      address: { house: '', landmark: '', area: 'Jubilee Hills' }, location: null, createdAt: '2026-10-05T10:00:00.000Z',
    },
  ];

  const doctors = [
    {
      id: 'd_suresh', name: 'Dr. Suresh Rao', specialty: 'General Physician', quals: 'MBBS, MD (General Medicine)',
      regNo: 'TSMC/FMR/04521', council: 'Telangana State Medical Council', rating: 4.8, ratings: 1240, years: 14,
      patientsSeen: '3,200+', callbackMins: 15, languages: ['Telugu', 'Hindi', 'English'], photo: '/assets/dr-suresh-rao.jpg',
      mode: 'online', hospitalId: null, room: null, phone: '9000000100', online: false, verified: true,
    },
    {
      id: 'd_anitha', name: 'Dr. Anitha Reddy', specialty: 'General Physician', quals: 'MBBS, MD (General Medicine)',
      regNo: 'TSMC/FMR/03187', council: 'Telangana State Medical Council', rating: 4.7, ratings: 860, years: 11,
      patientsSeen: '2,400+', callbackMins: 15, languages: ['Telugu', 'English'], photo: null,
      mode: 'hospital', hospitalId: 'h_yashoda', room: '204', phone: '9000000101', online: false, verified: true,
    },
    {
      id: 'd_karthik', name: 'Dr. Karthik Varma', specialty: 'General Physician', quals: 'MBBS, MD (General Medicine)',
      regNo: 'TSMC/FMR/05210', council: 'Telangana State Medical Council', rating: 4.8, ratings: 1120, years: 16,
      patientsSeen: '4,000+', callbackMins: 15, languages: ['Telugu', 'Hindi', 'English'], photo: null,
      mode: 'hospital', hospitalId: 'h_apollo', room: '112', phone: '9000000102', online: false, verified: true,
    },
    {
      id: 'd_meena', name: 'Dr. Meena Iyer', specialty: 'General Physician', quals: 'MBBS, DNB (Family Medicine)',
      regNo: 'TSMC/FMR/06633', council: 'Telangana State Medical Council', rating: 4.6, ratings: 540, years: 9,
      patientsSeen: '1,800+', callbackMins: 15, languages: ['Tamil', 'English', 'Hindi'], photo: null,
      mode: 'hospital', hospitalId: 'h_kims', room: '310', phone: '9000000103', online: false, verified: true,
    },
  ];

  // earliest: { gapMin } = next quarter hour at least gapMin from now; { tomorrow: [h, m] } = tomorrow at that time.
  const hospitals = [
    { id: 'h_yashoda', name: 'Yashoda Hospitals', distanceKm: 1.2, doctorId: 'd_anitha', rating: 4.7, ratings: 860,
      earliest: { gapMin: 60 }, fee: 500, room: '204', floor: '2nd floor', lat: 17.4505, lng: 78.3804, frontDeskPhone: '04045674567',
      area: 'Hitech City, Hyderabad' },
    { id: 'h_apollo', name: 'Apollo Hospitals', distanceKm: 2.5, doctorId: 'd_karthik', rating: 4.8, ratings: 1120,
      earliest: { gapMin: 105 }, fee: 700, room: '112', floor: '1st floor', lat: 17.4291, lng: 78.4037, frontDeskPhone: '04023607777',
      area: 'Jubilee Hills, Hyderabad' },
    { id: 'h_kims', name: 'KIMS Hospitals', distanceKm: 3.8, doctorId: 'd_meena', rating: 4.6, ratings: 540,
      earliest: { tomorrow: [9, 0] }, fee: 450, room: '310', floor: '3rd floor', lat: 17.4618, lng: 78.3586, frontDeskPhone: '04044885000',
      area: 'Kondapur, Hyderabad' },
  ];

  const stores = [
    { id: 's_srisai', name: 'Sri Sai Medicals', distanceM: 600, phone: '9000000201', etaText: '30 to 40 minutes', etaMin: 40,
      stock: { 'Paracetamol': true, 'Cetirizine': true } },
    { id: 's_apollo', name: 'Apollo Pharmacy', distanceM: 1400, phone: '9000000202', etaText: '50 to 60 minutes', etaMin: 60,
      stock: { 'Paracetamol': true, 'Cetirizine': true } },
  ];

  const pastRavi = {
    id: 'c_past_ravi', type: 'call', patientId: 'p_ravi', doctorId: 'd_suresh', hospitalId: null,
    createdAt: '2026-09-14T13:40:00.000Z',
    intake: {
      concern: 'Stomach upset', since: '1 day', fever: 'No fever', also: 'After eating outside', bpSugar: 'None',
      language: 'te', transcript: [], briefText: 'Ravi, 34. Stomach upset for 1 day after eating outside. No fever.', briefAudioUrl: null,
    },
    reports: [], consent: { record: true, at: '2026-09-14T13:41:00.000Z' }, status: 'sent',
    suggestedTime: null, slot: null, checkinCode: null, checkedInAt: null, room: null,
    call: {
      startedAt: '2026-09-14T13:52:00.000Z', endedAt: '2026-09-14T13:58:02.000Z', durationSec: 362, recordingUrl: null,
      transcript: [
        { who: 'doctor', t: '0:05', text: 'Hello Ravi. Your stomach is upset since yesterday?', textLocal: 'Hello Ravi garu. Ninna nunchi kadupu baledu aa?' },
        { who: 'patient', t: '0:12', text: 'Yes doctor, after eating outside. No fever.', textLocal: 'Avunu doctor, bayata tinna tarvata. Fever ledu.' },
        { who: 'doctor', t: '0:40', text: 'Take ORS and light food today. No medicines needed.', textLocal: 'Ivala ORS, light food teesukondi. Mandulu avasaram ledu.' },
      ],
    },
    summary: { text: 'Stomach upset for 1 day after eating outside. No fever. Advised ORS and light food. No medicines.', approved: true, editedAt: '2026-09-14T14:00:00.000Z' },
    rx: { items: [], advice: 'ORS and light food. Call back if it does not settle in 2 days.', noMedicines: true, signedAt: '2026-09-14T14:01:00.000Z', pdfUrl: null },
    followUp: null, rating: 5, fee: ONLINE_FEE, sentAt: '2026-09-14T14:01:00.000Z',
  };

  const lakshmiIntake = {
    concern: 'Tired and weak', since: 'a week', fever: 'No fever', also: 'Low appetite', bpSugar: 'Sugar, on tablets',
    language: 'te', transcript: [], briefAudioUrl: null,
  };
  lakshmiIntake.briefText = briefFor(lakshmiIntake, { name: 'Lakshmi', age: 52 });

  const lakshmi = {
    id: 'c_lakshmi', type: 'call', patientId: 'p_lakshmi', doctorId: 'd_suresh', hospitalId: null, createdAt: ago(2),
    requestedAt: ago(2), intake: lakshmiIntake, reports: [], consent: { record: true, at: ago(2) }, status: 'requested',
    suggestedTime: null, slot: null, checkinCode: null, checkedInAt: null, room: null,
    call: null, summary: null, rx: null, followUp: null, rating: null, fee: ONLINE_FEE,
  };

  const farahIntake = {
    concern: 'Headache and body ache', since: '3 days', fever: 'Mild, not measured', also: 'Tired', bpSugar: 'None',
    language: 'hi', transcript: [], briefAudioUrl: null,
  };
  farahIntake.briefText = briefFor(farahIntake, { name: 'Farah', age: 29 });

  const farahSlot = new Date(nextSlot(0, now, { anyTime: true }).getTime() - 15 * 60000);
  const farah = {
    id: 'c_farah', type: 'visit', patientId: 'p_farah', doctorId: 'd_anitha', hospitalId: 'h_yashoda', createdAt: ago(90),
    intake: farahIntake, reports: [], consent: { record: null, at: null }, status: 'checked_in',
    suggestedTime: null, slot: farahSlot.toISOString(), checkinCode: 'AR-2047', checkedInAt: ago(0), room: '204',
    call: null, summary: null, rx: null, followUp: null, rating: null, fee: 500,
  };

  const followUpAt = nextSlot(60, now);
  const doctorReminders = [
    { id: 'dr_lakshmi', doctorId: 'd_suresh', consultId: 'c_lakshmi', at: followUpAt.toISOString(),
      text: 'Follow-up call with Lakshmi, 52', sub: 'Tired and weak · you asked to check again' },
  ];

  const earnings = {
    d_suresh: {
      baseTotal: 4200, baseCount: 9, payoutDay: 'Monday',
      latest: [
        { name: 'Farah, 29', kind: 'Hospital visit', at: ago(45), fee: 500 },
        { name: 'Lakshmi, 52', kind: 'Call', at: ago(170), fee: ONLINE_FEE },
      ],
    },
    d_anitha: {
      baseTotal: 3500, baseCount: 7, payoutDay: 'Monday',
      latest: [{ name: 'Farah, 29', kind: 'Hospital visit', at: ago(45), fee: 500 }],
    },
  };

  return {
    version: 1,
    seededAt: now.toISOString(),
    patients,
    doctors,
    hospitals,
    stores,
    consults: [pastRavi, lakshmi, farah],
    reminders: [],
    appointments: [],
    doctorReminders,
    orders: [],
    earnings,
    sessions: {},
    pushSubs: [],
    files: {},
    vapid: null,
    fixtures: null,
  };
}

/** Earliest slot for a hospital, from the real clock. */
export function earliestSlot(hospital, now = new Date()) {
  const e = hospital?.earliest || { gapMin: 60 };
  if (e.tomorrow) return tomorrowAt(e.tomorrow[0], e.tomorrow[1] || 0, now);
  return nextSlot(e.gapMin || 60, now);
}

export { SAMPLE_INTAKE, intakeScript, fromIst };
