// The doctor Aarogya suggested is the doctor the patient gets. Aarogya names one of 30 departments (voice-agent/kb);
// the app's starting data only has general physicians. So a doctor for a department is made the first time a
// patient needs one: an online doctor who calls back, or a doctor at the hospital the patient picked. Who these
// doctors are is not real in this demo (anyone can join as any of them in the doctor app); what they do is.
import { db, insert, getHospital } from './store.js';

const GENERAL = /general (medicine|physician)|family medicine|^$/i;
// The invented doctors' names alternate woman, man, woman, man… (their portraits follow: domain.photoFor).
export const NAMES = ['Priya Nair', 'Arjun Mehta', 'Kavita Sharma', 'Rahul Deshmukh', 'Sneha Kulkarni', 'Vikram Shetty', 'Ananya Bose', 'Imran Qureshi', 'Divya Menon', 'Sanjay Gupta',
  'Neha Joshi', 'Rohan Pillai', 'Farida Khan', 'Manoj Hegde', 'Pooja Agarwal', 'Nikhil Banerjee', 'Shruti Rangan', 'Aditya Rao', 'Lakshmi Narayanan', 'Tarun Malhotra',
  'Geeta Patil', 'Harish Chandra', 'Mitali Sen', 'Joseph Mathew', 'Rekha Subramanian', 'Zubin Irani', 'Swati Mishra', 'Kiran Gowda', 'Deepa Thomas', 'Ashok Verma'];
const slug = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '').slice(0, 24);

/**
 * department: the name Aarogya gave ("Dermatology"), or empty for general medicine.
 * hospitalId: for a hospital visit; without it, an online doctor who calls back.
 * Returns the doctor's id.
 */
export function doctorFor(department, { hospitalId = null } = {}) {
  const h = hospitalId ? getHospital(hospitalId) : null;
  const general = !department || GENERAL.test(department);
  if (general) return h ? h.doctorId : db.doctors.find((d) => d.mode === 'online' && d.verified)?.id || null;
  const same = (d) => String(d.specialty).toLowerCase() === String(department).toLowerCase();
  const found = db.doctors.find((d) => same(d) && (h ? d.hospitalId === h.id : d.mode === 'online'));
  if (found) return found.id;
  const id = `d_${slug(department)}${h ? `_${h.id.replace(/^h_/, '')}` : ''}`;
  if (db.doctors.some((d) => d.id === id)) return id;
  const used = new Set(db.doctors.map((d) => d.name));
  const name = `Dr. ${NAMES.find((n) => !used.has(`Dr. ${n}`)) || `${department} Doctor`}`;
  const like = (h && db.doctors.find((d) => d.id === h.doctorId)) || db.doctors.find((d) => d.mode === 'online') || {};
  insert('doctors', {
    id, name, specialty: department, quals: 'MBBS, MD', regNo: `TSMC ${10000 + db.doctors.length * 137}`, council: like.council || 'Telangana State Medical Council',
    rating: 4.6, ratings: 120, years: 9, patientsSeen: '2,000+', callbackMins: 15, languages: like.languages || ['Telugu', 'Hindi', 'English'], photo: null,
    mode: h ? 'hospital' : 'online', hospitalId: h ? h.id : null, room: h ? h.room : null, phone: '', online: false, verified: true, forDepartment: true,
  });
  return id;
}
