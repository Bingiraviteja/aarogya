// Onboarding flow routes (owner: onboarding builder).
//   GET  /api/onboarding/profile  → everything the Profile screen shows, in one call
//   POST /api/onboarding/phone    {phone, code} → change the signed-in patient's phone number (Profile → Change)
import { config } from '../config.js';
import { getDoctor, getHospital, getStore, save } from '../store.js';
import { publicPatient } from '../domain.js';
import { consultLink, orderLink, ACTIVE_CALL, ACTIVE_VISIT, ACTIVE_ORDER } from '../../web/src/links.js';
import { slotLabel, formatTime, hhmmLabel } from '../../web/src/ui/format.js';

const CALL_TOP = {
  requested: 'Callback asked', suggested: 'New time asked', ringing: 'Calling now', missed: 'Missed call',
  in_call: 'On the call', ended: 'Writing it up', drafting: 'Writing it up',
};

/** "Paracetamol 650 mg" + "Cetirizine 10 mg" → "Paracetamol and Cetirizine" */
function namesLine(items = []) {
  const names = [...new Set(items.map((x) => String(x).replace(/\s+\d.*$/, '').trim()).filter(Boolean))];
  if (names.length <= 1) return names[0] || '';
  return `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;
}

function nextMedicine(db, patientId, now = new Date()) {
  const r = db.reminders.filter((x) => x.patientId === patientId && x.on && new Date(x.until) > now).slice(-1)[0];
  if (!r || !r.slots?.length) return null;
  const nowHm = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Kolkata', hour: '2-digit', minute: '2-digit', hour12: false }).format(now);
  const slot = r.slots.find((s) => s.time > nowHm) || r.slots[0];
  return { reminderId: r.id, consultId: r.consultId, time: slot.time, label: hhmmLabel(slot.time), items: namesLine(slot.items), to: `/reminders?cid=${r.consultId}` };
}

function ongoingCards(db, patientId) {
  const out = [];
  for (const c of db.consults) {
    if (c.patientId !== patientId) continue;
    const doctor = getDoctor(c.doctorId);
    if (c.type === 'visit' && ACTIVE_VISIT.includes(c.status)) {
      const hospital = c.hospitalId ? getHospital(c.hospitalId) : null;
      out.push({
        kind: 'visit', id: c.id, status: c.status, to: consultLink(c), at: c.slot || c.createdAt,
        top: c.status === 'pending' ? 'Asking the hospital' : ['booked'].includes(c.status) ? slotLabel(c.slot) : 'At the hospital',
        title: 'Hospital visit', sub: doctor?.name || hospital?.name || '',
      });
    } else if (c.type !== 'visit' && ACTIVE_CALL.includes(c.status)) {
      out.push({
        kind: 'call', id: c.id, status: c.status, to: consultLink(c), at: c.createdAt,
        top: c.status === 'suggested' && c.suggestedTime ? slotLabel(c.suggestedTime) : CALL_TOP[c.status] || 'In progress',
        title: 'Doctor call', sub: doctor?.name || '',
      });
    }
  }
  for (const o of db.orders) {
    if (o.patientId !== patientId || !ACTIVE_ORDER.includes(o.status)) continue;
    const placed = ['placed', 'checked', 'packed', 'on_way'].includes(o.status);
    const store = getStore(o.storeId);
    out.push({
      kind: 'order', id: o.id, status: o.status, to: orderLink(o), at: o.createdAt,
      top: placed && o.arriveBy ? `By ${formatTime(o.arriveBy)}` : o.status === 'quoted' ? 'Price ready' : 'Finding a store',
      title: placed ? 'Medicines coming' : 'Finding medicines',
      sub: placed || o.status === 'quoted' ? `₹${Math.round(Number(o.total) || 0)} ${o.payment === 'cod' || !o.payment ? 'cash' : ''}`.trim() : store?.name || 'Medical stores near you',
    });
  }
  return out.sort((a, b) => new Date(b.at) - new Date(a.at));
}

export default function onboarding(r, ctx) {
  const { auth, HttpError } = ctx;

  r.get('/onboarding/profile', auth('patient'), (req, res) => {
    const db = ctx.db();
    const p = db.patients.find((x) => x.id === req.userId);
    if (!p) throw new HttpError(401, 'sign in again');
    const mine = db.consults.filter((c) => c.patientId === p.id);
    const results = mine.filter((c) => c.status === 'sent');
    const latest = [...mine].filter((c) => c.status !== 'cancelled').sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt))[0] || null;
    res.json({
      patient: publicPatient(p),
      ongoing: ongoingCards(db, p.id),
      nextMedicine: nextMedicine(db, p.id),
      doctorsConsulted: new Set(results.map((c) => c.doctorId)).size,
      reportsCount: mine.reduce((s, c) => s + (c.reports?.length || 0), 0),
      reportConsultId: latest ? latest.id : null,
    });
  });

  r.post('/onboarding/phone', auth('patient'), (req, res) => {
    const db = ctx.db();
    const phone = String(req.body?.phone || '').replace(/\D/g, '').slice(-10);
    if (phone.length !== 10) throw new HttpError(400, 'Enter a 10-digit mobile number');
    if (String(req.body?.code || '').trim() !== config.demoCode) throw new HttpError(400, `That code is not right. Try ${config.demoCode}.`);
    const p = db.patients.find((x) => x.id === req.userId);
    if (!p) throw new HttpError(401, 'sign in again');
    const other = db.patients.find((x) => x.phone === phone && x.id !== p.id);
    if (other) throw new HttpError(409, 'This number is already used by another account.');
    p.phone = phone;
    save();
    res.json({ user: publicPatient(p) });
  });
}

export { namesLine };
