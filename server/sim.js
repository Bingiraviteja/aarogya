// Simulated partners (hospital front desk, pharmacy, delivery, queue) and the auto-doctor.
// Every delay is "ms at SIM_SPEED=1" and goes through simMs(), so tests run fast with SIM_SPEED=50.
import { config, simMs } from './config.js';
import { db, getConsult, getOrder, getDoctor, getPatient, onReset, save, emit } from './store.js';
import { isConnected } from './events.js';
import {
  ring, noAnswer, applyDraft, sendConsult, confirmVisit, yourTurn, quoteFor, setOrderStatus,
} from './domain.js';
import { draftFromRecording } from './ai.js';
import { sendPush } from './push.js';
import { istParts } from '../web/src/ui/format.js';

export const DELAYS = {
  autoCall: 10000, // callback requested → auto-doctor rings
  ringTimeout: 30000, // nobody answers → missed
  retryAfterMiss: 5 * 60000, // "the doctor tries once more in 5 minutes"
  autoSign: 6000, // call ended → summary + prescription signed
  hospitalConfirm: 4000,
  pharmacyQuote: 3000,
  queueTurn: 10000,
  orderChecked: 60000,
  orderPacked: 5 * 60000,
  orderOnWay: 6 * 60000,
  orderDelivered: 30 * 60000,
  realRingTimeout: 60000, // safety net when a real doctor rings and nobody acts
};

const timers = new Map();

function later(key, ms, fn) {
  clearTimeout(timers.get(key));
  const t = setTimeout(async () => {
    timers.delete(key);
    try { await fn(); } catch (e) { console.error(`[sim] ${key}`, e); }
  }, simMs(ms));
  t.unref?.();
  timers.set(key, t);
}

export function cancel(prefix) {
  for (const [k, t] of timers) if (k.startsWith(prefix)) { clearTimeout(t); timers.delete(k); }
}

onReset(() => { for (const t of timers.values()) clearTimeout(t); timers.clear(); });

/** A real doctor is driving when their app is switched Online AND has a live socket. */
export function isDoctorLive(doctorId) {
  const d = getDoctor(doctorId);
  return !!(d && d.online && isConnected(doctorId));
}

const auto = (c) => config.autoDoctor && !isDoctorLive(c.doctorId);

// ---------------------------------------------------------------- callbacks and calls
export function afterCallbackRequested(c, delay = DELAYS.autoCall) {
  emit([c.doctorId], { type: 'doctor.queue', consultId: c.id, data: { status: c.status } });
  if (!auto(c)) return;
  later(`call:${c.id}`, delay, () => {
    const cur = getConsult(c.id);
    if (!cur || cur.status !== 'requested' || !auto(cur)) return;
    cur.standIn = true; // no real doctor on this call: the screens say so
    ring(cur);
    afterRing(cur);
  });
}

export function afterRing(c) {
  const isAuto = auto(c);
  later(`ring:${c.id}`, isAuto ? DELAYS.ringTimeout : DELAYS.realRingTimeout, () => {
    const cur = getConsult(c.id);
    if (!cur || cur.status !== 'ringing') return;
    noAnswer(cur);
    if (isAuto) afterMissed(cur);
  });
}

export function afterMissed(c) {
  if (!auto(c) || c.autoRetried) return;
  later(`retry:${c.id}`, DELAYS.retryAfterMiss, () => {
    const cur = getConsult(c.id);
    if (!cur || cur.status !== 'missed' || !auto(cur)) return;
    cur.autoRetried = true;
    cur.standIn = true;
    ring(cur);
    afterRing(cur);
  });
}

export function callSettled(c) {
  cancel(`ring:${c.id}`);
  cancel(`retry:${c.id}`);
  cancel(`call:${c.id}`);
}

/** Call or visit is over. Without a live doctor, the auto-doctor drafts and signs. */
export async function afterConsultEnded(c) {
  callSettled(c);
  if (!auto(c)) return;
  const patient = getPatient(c.patientId);
  const draft = await draftFromRecording({ audio: null, consult: c, patient });
  const cur = getConsult(c.id);
  if (!cur || !['ended', 'in_room'].includes(cur.status)) return;
  applyDraft(cur, draft);
  later(`sign:${c.id}`, DELAYS.autoSign, async () => {
    const now = getConsult(c.id);
    if (!now || now.status !== 'drafting' || !auto(now)) return;
    await sendConsult(now);
  });
}

// ---------------------------------------------------------------- hospital visit
export function afterVisitRequested(c) {
  later(`visit:${c.id}`, DELAYS.hospitalConfirm, () => {
    const cur = getConsult(c.id);
    if (cur) confirmVisit(cur);
  });
}

export function afterCheckIn(c) {
  later(`turn:${c.id}`, DELAYS.queueTurn, () => {
    const cur = getConsult(c.id);
    if (cur) yourTurn(cur);
  });
}

// ---------------------------------------------------------------- pharmacy
function missingCase(order) {
  const where = [order.address?.area, order.address?.label, order.address?.landmark, order.address?.pincode]
    .filter(Boolean).join(' ').toLowerCase();
  return where.includes('kondapur') || where.includes('500084');
}

export function afterOrderCreated(o) {
  later(`order:${o.id}:quote`, DELAYS.pharmacyQuote, () => {
    const cur = getOrder(o.id);
    if (!cur || cur.status !== 'finding') return;
    const hasCetirizine = cur.allItems.some((i) => /cetirizine/i.test(i.base));
    if (missingCase(cur) && hasCetirizine) {
      const missing = cur.allItems.filter((i) => /cetirizine/i.test(i.base)).map((i) => i.base);
      cur.options = [quoteFor(cur, 's_apollo'), quoteFor(cur, 's_srisai', missing)];
      setOrderStatus(cur, 'options');
    } else {
      Object.assign(cur, quoteFor(cur, 's_srisai'));
      setOrderStatus(cur, 'quoted');
    }
  });
}

export function afterOrderPlaced(o) {
  const step = (status, ms) => later(`order:${o.id}:${status}`, ms, () => {
    const cur = getOrder(o.id);
    if (!cur || cur.status === 'cancelled' || cur.status === 'delivered') return;
    setOrderStatus(cur, status);
  });
  step('checked', DELAYS.orderChecked);
  step('packed', DELAYS.orderPacked);
  step('on_way', DELAYS.orderOnWay);
  step('delivered', DELAYS.orderDelivered);
}

export function cancelOrderTimers(o) {
  cancel(`order:${o.id}`);
}

// ---------------------------------------------------------------- reminders ticker (real clock)
const sentKeys = new Set();
let ticker = null;

export function startReminderTicker() {
  if (ticker) return;
  ticker = setInterval(tick, 30000);
  ticker.unref?.();
}

function tick() {
  const now = new Date();
  const p = istParts(now);
  const hhmm = `${String(p.hh).padStart(2, '0')}:${String(p.mm).padStart(2, '0')}`;
  const day = `${p.y}-${p.m}-${p.d}`;
  for (const r of db.reminders) {
    if (!r.on || (r.until && new Date(r.until) < now)) continue;
    for (const slot of r.slots || []) {
      const key = `rem:${r.id}:${day}:${slot.time}`;
      if (slot.time === hhmm && !sentKeys.has(key)) {
        sentKeys.add(key);
        sendPush(r.patientId, { title: 'Time for your medicines', body: slot.items.join(' and '), url: `/reminders?cid=${r.consultId}`, tag: key, kind: 'reminder' });
      }
    }
  }
  const soon = (iso) => { const d = new Date(iso) - now; return d > 0 && d <= 5 * 60000; };
  for (const a of db.appointments) {
    const key = `appt:${a.id}`;
    if (soon(a.at) && !sentKeys.has(key)) {
      sentKeys.add(key);
      sendPush(a.patientId, { title: 'Doctor call in 5 minutes', body: 'Keep your phone nearby.', url: `/c/${a.consultId}`, tag: key, kind: 'appointment' });
    }
  }
  for (const r of db.doctorReminders) {
    const key = `drem:${r.id}`;
    if (soon(r.at) && !sentKeys.has(key)) {
      sentKeys.add(key);
      sendPush(r.doctorId, { title: r.text, body: r.sub, url: `/doctor/c/${r.consultId}`, tag: key, kind: 'doctor-reminder' });
    }
  }
  save();
}
