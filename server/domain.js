// Consult / visit / order state transitions. Routes and the simulator both go through these so that every
// change saves, emits the right live event, and sends a push where the spec asks for one.
import {
  db, save, getConsult, getDoctor, getPatient, getHospital, getStore, emit, emitConsult, nowIso, newId, insert,
} from './store.js';
import { sendPush } from './push.js';
import { buildPrescriptionPdf } from './pdf.js';
import { saveFile } from './files.js';
import { formatTime, slotLabel, medName } from '../web/src/ui/format.js';
import { MEDICINE_PRICES, DELIVERY_FEE, earliestSlot } from './seed.js';
import { afterSent, noteVisit, closeVisit } from './voice-clinic.js';
import { NAMES } from './doctors.js';

export class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

// ---------------------------------------------------------------- views
export function publicPatient(p) {
  if (!p) return null;
  const { id, name, age, sex, language, script, phone, address, location, langLearned } = p;
  return { id, name, age, sex, language, script, phone, address, location, langLearned };
}

// Portraits for the app's own demo doctors (web/public/assets/doctors): the seeded doctors by hand, the invented
// department doctors by their place in NAMES (which alternates woman, man). Real doctors found on Google Maps get no
// portrait (their initials show): a face that is not theirs would mislead.
const WOMEN = [1, 4, 6, 7], MEN = [2, 3, 5, 8];
const SEEDED = { d_anitha: 4, d_karthik: 5, d_meena: 6 };
const portrait = (n) => `/assets/doctors/doctor-${n}.jpg`;
export function photoFor(d) {
  if (!d || d.source === 'google') return null;
  if (SEEDED[d.id]) return portrait(SEEDED[d.id]);
  const i = NAMES.findIndex((n) => `Dr. ${n}` === d.name);
  if (i < 0) return null;
  const pool = i % 2 === 0 ? WOMEN : MEN;
  return portrait(pool[Math.floor(i / 2) % pool.length]);
}

export function publicDoctor(d) {
  if (!d) return null;
  return { ...d, photo: d.photo || photoFor(d) };
}

export function hospitalView(h, now = new Date()) {
  if (!h) return null;
  const doctor = getDoctor(h.doctorId);
  const slot = earliestSlot(h, now);
  return { ...h, earliestSlot: slot.toISOString(), earliestLabel: slotLabel(slot, now), doctor: publicDoctor(doctor) };
}

/** A consult with its doctor, hospital, patient and the order/reminder linked to it. */
export function consultView(c) {
  if (!c) return null;
  const order = db.orders.filter((o) => o.consultId === c.id && o.status !== 'cancelled').slice(-1)[0] || null;
  const reminder = db.reminders.find((r) => r.consultId === c.id) || null;
  const appointment = db.appointments.filter((a) => a.consultId === c.id).slice(-1)[0] || null;
  return {
    ...c,
    doctor: publicDoctor(getDoctor(c.doctorId)),
    hospital: c.hospitalId ? hospitalView(getHospital(c.hospitalId)) : null,
    patient: publicPatient(getPatient(c.patientId)),
    order: order ? { id: order.id, status: order.status } : null,
    reminder,
    appointment,
  };
}

export function orderView(o) {
  if (!o) return null;
  return {
    ...o,
    store: getStore(o.storeId),
    options: (o.options || []).map((op) => ({ ...op, store: getStore(op.storeId) })),
    consult: o.consultId ? { id: o.consultId, doctor: publicDoctor(getDoctor(getConsult(o.consultId)?.doctorId)) } : null,
  };
}

function touch(c) {
  c.updatedAt = nowIso();
  save();
}

// ---------------------------------------------------------------- calls
export function ring(c) {
  c.status = 'ringing';
  c.call = { ...(c.call || {}), ringAt: nowIso() };
  touch(c);
  const doctor = getDoctor(c.doctorId);
  emitConsult(c, 'call.ringing', { doctorName: doctor?.name });
  sendPush(c.patientId, {
    title: `${doctor?.name || 'Your doctor'} is calling`, body: 'Tap to answer. Aarogya joins and records the call, with your consent.',
    url: `/c/${c.id}/incoming`, tag: `call-${c.id}`, kind: 'call',
  });
  return c;
}

export function answer(c) {
  if (c.status !== 'ringing') throw new HttpError(409, `cannot answer a call in status ${c.status}`);
  c.status = 'in_call';
  c.call = { ...(c.call || {}), startedAt: nowIso() };
  touch(c);
  emitConsult(c, 'call.answered');
  return c;
}

export function decline(c) {
  if (c.status !== 'ringing') throw new HttpError(409, `cannot decline a call in status ${c.status}`);
  c.status = 'missed';
  c.call = { ...(c.call || {}), missedAt: nowIso(), declined: true };
  touch(c);
  emitConsult(c, 'call.declined');
  emit([c.doctorId], { type: 'doctor.queue', consultId: c.id, data: { status: c.status } });
  return c;
}

export function noAnswer(c) {
  if (c.status !== 'ringing') return c;
  c.status = 'missed';
  c.call = { ...(c.call || {}), missedAt: nowIso() };
  touch(c);
  emitConsult(c, 'call.missed');
  emit([c.doctorId], { type: 'doctor.queue', consultId: c.id, data: { status: c.status } });
  return c;
}

export function endCall(c, by = 'patient') {
  if (!['in_call', 'ringing'].includes(c.status)) throw new HttpError(409, `cannot end a call in status ${c.status}`);
  const wasRinging = c.status === 'ringing';
  const endedAt = new Date();
  const started = c.call?.startedAt ? new Date(c.call.startedAt) : endedAt;
  c.status = wasRinging ? 'missed' : 'ended';
  c.call = {
    ...(c.call || {}),
    endedAt: endedAt.toISOString(),
    endedBy: by,
    durationSec: Math.max(0, Math.round((endedAt - started) / 1000)),
  };
  touch(c);
  emitConsult(c, wasRinging ? 'call.missed' : 'call.ended', { by });
  return c;
}

/** Put the AI (or fallback) draft on the consult: status drafting. */
export function applyDraft(c, draft) {
  c.status = 'drafting';
  c.call = { ...(c.call || {}), transcript: draft.transcript || c.call?.transcript || [] };
  c.summary = { text: draft.summary, patientText: draft.summaryPatient || draft.summary, approved: false, editedAt: null, source: draft.source };
  c.rx = { items: draft.rx?.items || [], advice: draft.rx?.advice || '', noMedicines: draft.source === 'nothing', signedAt: null, pdfUrl: null, source: draft.source };
  if (draft.voice) c.voice = draft.voice; // the voice backend's record behind this draft (signed in memory on send)
  touch(c);
  emitConsult(c, 'consult.updated', { drafted: true });
  return c;
}

/** Doctor approves: sign, make the PDF, mark sent, tell the patient. */
export async function sendConsult(c, { followUp = null } = {}) {
  if (c.status === 'sent') return c;
  if (c.status === 'cancelled') throw new HttpError(409, 'consult is cancelled');
  const doctor = getDoctor(c.doctorId);
  const patient = getPatient(c.patientId);
  const hospital = c.hospitalId ? getHospital(c.hospitalId) : null;
  c.summary = c.summary || { text: '', patientText: '' };
  c.summary.approved = true;
  c.rx = c.rx || { items: [], advice: '', noMedicines: true };
  if (!c.rx.items?.length) c.rx.noMedicines = true;
  c.rx.signedAt = nowIso();
  const pdf = await buildPrescriptionPdf({ consult: c, doctor, patient, hospital });
  const f = saveFile({ buffer: pdf, mime: 'application/pdf', consultId: c.id, kind: 'pdf' });
  c.rx.pdfUrl = f.url;
  c.status = 'sent';
  c.sentAt = nowIso();
  if (followUp) {
    const days = Number(followUp.days || 3);
    const at = followUp.doctorReminderAt || new Date(Date.now() + days * 86400000).toISOString();
    c.followUp = { doctorReminderAt: at };
    insert('doctorReminders', {
      id: newId('dr'), doctorId: c.doctorId, consultId: c.id, at,
      text: `Call ${patient?.name || 'the patient'}${patient?.age ? `, ${patient.age}` : ''}`,
      sub: `${c.intake?.concern || 'Follow-up'} · you set this after the ${c.type === 'visit' ? 'visit' : 'call'}`,
    });
  }
  const e = db.earnings[c.doctorId] || (db.earnings[c.doctorId] = { baseTotal: 0, baseCount: 0, payoutDay: 'Monday', latest: [] });
  e.latest.unshift({ consultId: c.id, name: `${patient?.name || 'Patient'}${patient?.age ? `, ${patient.age}` : ''}`,
    kind: c.type === 'visit' ? 'Hospital visit' : 'Call', at: c.sentAt, fee: c.fee || 0 });
  touch(c);
  emitConsult(c, 'rx.ready', { pdfUrl: c.rx.pdfUrl });
  emitConsult(c, 'consult.updated');
  sendPush(c.patientId, {
    title: c.rx.noMedicines ? 'Your summary is ready' : 'Your prescription is ready', body: `${doctor?.name || 'The doctor'} sent your summary${c.rx.noMedicines ? '' : ' and prescription'}.`,
    url: `/c/${c.id}`, tag: `rx-${c.id}`, kind: 'rx',
  });
  // Memory learns the signed prescription (with the doctor's edits); reminders start from it. Not waited for.
  afterSent(c).catch(() => {});
  closeVisit(c, 'the visit happened').catch(() => {}); // a visit signed before its booked time is not still coming
  return c;
}

// ---------------------------------------------------------------- visits
export function checkinCode() {
  let code;
  do code = `AR-${1000 + Math.floor(Math.random() * 9000)}`;
  while (db.consults.some((c) => c.checkinCode === code));
  return code;
}

export function confirmVisit(c) {
  if (c.status !== 'pending') return c;
  c.status = 'booked';
  c.checkinCode = c.checkinCode || checkinCode();
  c.bookedAt = nowIso();
  touch(c);
  const h = getHospital(c.hospitalId);
  emitConsult(c, 'visit.confirmed', { checkinCode: c.checkinCode });
  emit([c.doctorId], { type: 'doctor.queue', consultId: c.id, data: { status: c.status } });
  noteVisit(c).catch(() => {}); // memory knows the visit is coming
  sendPush(c.patientId, {
    title: 'Your visit is booked', body: `${h?.name || 'Hospital'} · ${slotLabel(c.slot)}`, url: `/v/${c.id}`, tag: `visit-${c.id}`, kind: 'visit',
  });
  return c;
}

export function checkIn(c) {
  if (!['booked', 'pending'].includes(c.status)) throw new HttpError(409, `cannot check in a visit in status ${c.status}`);
  c.status = 'checked_in';
  c.checkedInAt = nowIso();
  c.room = c.room || getHospital(c.hospitalId)?.room || null;
  touch(c);
  emitConsult(c, 'visit.checked_in');
  emit([c.doctorId], { type: 'doctor.queue', consultId: c.id, data: { status: c.status } });
  return c;
}

export function yourTurn(c) {
  if (c.status !== 'checked_in') return c;
  c.status = 'turn';
  c.turnAt = nowIso();
  touch(c);
  emitConsult(c, 'visit.turn', { room: c.room });
  sendPush(c.patientId, { title: 'It is your turn', body: `Go to Room ${c.room || ''}`.trim(), url: `/v/${c.id}/turn`, tag: `turn-${c.id}`, kind: 'visit' });
  return c;
}

// ---------------------------------------------------------------- orders
function tabletsPerDose(amount) {
  const a = String(amount || '1').toLowerCase();
  if (a.startsWith('half')) return 0.5;
  const n = parseFloat(a);
  return Number.isFinite(n) && n > 0 ? n : 1;
}

export function orderItemsFromRx(rx) {
  return (rx?.items || []).map((it) => {
    const qty = Math.max(1, Math.ceil(tabletsPerDose(it.amount) * Math.max(1, (it.times || []).length) * (Number(it.days) || 1)));
    const unit = MEDICINE_PRICES[String(it.name).toLowerCase()] ?? MEDICINE_PRICES.default;
    return { name: medName(it), base: it.name, qty, unitPrice: unit, price: Math.round(qty * unit) };
  });
}

export function quoteFor(order, storeId, missing = []) {
  const items = order.allItems.filter((i) => !missing.includes(i.base));
  const subtotal = items.reduce((s, i) => s + i.price, 0);
  const store = getStore(storeId);
  return { storeId, items, missing, delivery: DELIVERY_FEE, total: subtotal + DELIVERY_FEE, eta: store?.etaText || '30 to 40 minutes' };
}

export function setOrderStatus(o, status) {
  o.status = status;
  o.timeline = o.timeline || {};
  if (['placed', 'checked', 'packed', 'on_way', 'delivered', 'cancelled'].includes(status)) o.timeline[status] = nowIso();
  o.updatedAt = nowIso();
  save();
  emit([o.patientId], { type: 'order.updated', orderId: o.id, data: { status } });
  const store = getStore(o.storeId);
  if (status === 'on_way') sendPush(o.patientId, { title: 'Medicines on the way', body: `${store?.name || 'The store'} · arrives by ${formatTime(o.arriveBy)}`, url: `/o/${o.id}`, tag: `order-${o.id}`, kind: 'order' });
  if (status === 'delivered') sendPush(o.patientId, { title: 'Medicines delivered', body: `Pay ₹${o.total} in cash`, url: `/o/${o.id}`, tag: `order-${o.id}`, kind: 'order' });
  return o;
}
