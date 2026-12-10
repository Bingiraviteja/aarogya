// Time and money formatting shared by the web app and the server (plain JS, no JSX).
// All clock times are shown in India time, whatever the device or server timezone.

export const TZ = 'Asia/Kolkata';

const timeFmt = new Intl.DateTimeFormat('en-US', { timeZone: TZ, hour: 'numeric', minute: '2-digit', hour12: true });
const dateFmt = new Intl.DateTimeFormat('en-GB', { timeZone: TZ, day: 'numeric', month: 'short', year: 'numeric' });
const dayKeyFmt = new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit' });

const toDate = (d) => (d instanceof Date ? d : new Date(d));

/** "6:30 PM" */
export function formatTime(d) {
  if (!d) return '';
  return timeFmt.format(toDate(d));
}

/** "30 Nov 2026" */
export function formatDate(d) {
  if (!d) return '';
  return dateFmt.format(toDate(d)).replace('Sept', 'Sep');
}

/** "2026-11-30" in India time */
export function dayKey(d) {
  return dayKeyFmt.format(toDate(d));
}

export function isToday(d, now = new Date()) {
  return dayKey(d) === dayKey(now);
}

export function isTomorrow(d, now = new Date()) {
  return dayKey(d) === dayKey(new Date(toDate(now).getTime() + 86400000));
}

/** "Today, 6:30 PM" / "Tomorrow, 9:00 AM" / "3 Dec 2026, 9:00 AM" */
export function slotLabel(d, now = new Date()) {
  if (!d) return '';
  const t = formatTime(d);
  if (isToday(d, now)) return `Today, ${t}`;
  if (isTomorrow(d, now)) return `Tomorrow, ${t}`;
  return `${formatDate(d)}, ${t}`;
}

/** 492 → "8:12" */
export function mmss(sec) {
  const s = Math.max(0, Math.round(Number(sec) || 0));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

/** 492 → "08:12" (call timers) */
export function clock(sec) {
  const s = Math.max(0, Math.floor(Number(sec) || 0));
  return `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
}

/** 492 → "8 min 12 sec" */
export function durationWords(sec) {
  const s = Math.max(0, Math.round(Number(sec) || 0));
  const m = Math.floor(s / 60);
  const r = s % 60;
  if (!m) return `${r} sec`;
  return `${m} min ${r} sec`;
}

/** 4200 → "₹4,200"; 5.33 → "₹5.33" */
export function rupees(n) {
  const v = Number(n) || 0;
  const whole = Number.isInteger(v) ? v : Math.round(v * 100) / 100;
  return '₹' + whole.toLocaleString('en-IN');
}

/** Minutes between two times, rounded down, never negative. */
export function minutesSince(d, now = new Date()) {
  return Math.max(0, Math.floor((toDate(now).getTime() - toDate(d).getTime()) / 60000));
}

/** Parts of a date in India time: {y, m (1-12), d, hh, mm}. */
export function istParts(d) {
  const p = new Intl.DateTimeFormat('en-GB', {
    timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false,
  }).formatToParts(toDate(d));
  const g = (t) => Number(p.find((x) => x.type === t).value);
  return { y: g('year'), m: g('month'), d: g('day'), hh: g('hour') % 24, mm: g('minute') };
}

/** Build a Date from India-time parts (IST is UTC+5:30, no DST). */
export function fromIst(y, m, d, hh = 0, mm = 0) {
  return new Date(Date.UTC(y, m - 1, d, hh, mm) - 330 * 60000);
}

/** Opening hours for slots (India time): first slot 9:00 AM, last slot 9:30 PM. */
export const SLOT_HOURS = { open: [9, 0], close: [21, 30] };

/**
 * Next quarter hour at least `gapMin` minutes from now, inside opening hours: a time before
 * 9:00 AM moves to 9:00 AM that day, a time after 9:30 PM moves to 9:00 AM the next day.
 * Pass {anyTime: true} for the raw quarter hour (e.g. seed data for someone already checked in).
 */
export function nextSlot(gapMin = 0, now = new Date(), { anyTime = false } = {}) {
  const t = toDate(now).getTime() + gapMin * 60000;
  const q = 15 * 60000;
  const d = new Date(Math.ceil(t / q) * q);
  if (anyTime) return d;
  const p = istParts(d);
  const mins = p.hh * 60 + p.mm;
  const [oh, om] = SLOT_HOURS.open;
  const [ch, cm] = SLOT_HOURS.close;
  if (mins < oh * 60 + om) return fromIst(p.y, p.m, p.d, oh, om);
  if (mins > ch * 60 + cm) {
    const n = istParts(new Date(d.getTime() + 86400000));
    return fromIst(n.y, n.m, n.d, oh, om);
  }
  return d;
}

/** Tomorrow (India time) at hh:mm. */
export function tomorrowAt(hh, mm = 0, now = new Date()) {
  const p = istParts(new Date(toDate(now).getTime() + 86400000));
  return fromIst(p.y, p.m, p.d, hh, mm);
}

/** Today (India time) at hh:mm. */
export function todayAt(hh, mm = 0, now = new Date()) {
  const p = istParts(now);
  return fromIst(p.y, p.m, p.d, hh, mm);
}

/** "08:00" → "8:00 AM"; "21:00" → "9:00 PM" */
export function hhmmLabel(hhmm) {
  const [h, m] = String(hhmm).split(':').map(Number);
  const ap = h >= 12 ? 'PM' : 'AM';
  const h12 = h % 12 === 0 ? 12 : h % 12;
  return `${h12}:${String(m || 0).padStart(2, '0')} ${ap}`;
}

/** "08:00" → "8 AM" */
export function hhmmShort(hhmm) {
  const [h, m] = String(hhmm).split(':').map(Number);
  const ap = h >= 12 ? 'PM' : 'AM';
  const h12 = h % 12 === 0 ? 12 : h % 12;
  return m ? `${h12}:${String(m).padStart(2, '0')} ${ap}` : `${h12} ${ap}`;
}

const TIMES_WORDS = { 1: 'Once a day', 2: 'Twice a day', 3: '3 times a day', 4: '4 times a day' };

/** Short "when" for a medicine: "3 times a day" / "At night" / "In the morning". */
export function rxWhen(item) {
  const times = item?.times || [];
  if (times.length === 1) {
    return { morning: 'In the morning', afternoon: 'In the afternoon', night: 'At night' }[times[0]] || 'Once a day';
  }
  return TIMES_WORDS[times.length] || `${times.length} times a day`;
}

/** Full line used on the prescription: "1 tablet, 3 times a day, after food · 3 days" */
export function rxLine(item) {
  const amount = item?.amount || '1 tablet';
  const times = item?.times || [];
  let when;
  if (times.length === 1) when = { morning: 'in the morning', afternoon: 'in the afternoon', night: 'at night' }[times[0]];
  else when = (TIMES_WORDS[times.length] || `${times.length} times a day`).replace(/^./, (c) => c.toLowerCase());
  const food = item?.food === 'before' ? 'before food' : item?.food === 'after' ? 'after food' : '';
  const days = item?.days ? `${item.days} day${item.days === 1 ? '' : 's'}` : '';
  const head = times.length === 1 ? `${amount} ${when}` : `${amount}, ${when}`;
  return `${head}${food && times.length !== 1 ? `, ${food}` : ''}${days ? ` · ${days}` : ''}`;
}

/** Compact line used in the doctor's list: "1 tablet · 3 times a day · after food · 3 days" */
export function rxCompact(item) {
  const parts = [item?.amount || '1 tablet', rxWhen(item).replace(/^./, (c) => c.toLowerCase())];
  if (item?.food === 'before') parts.push('before food');
  if (item?.food === 'after' && (item?.times || []).length !== 1) parts.push('after food');
  if (item?.days) parts.push(`${item.days} day${item.days === 1 ? '' : 's'}`);
  return parts.join(' · ');
}

export function medName(item) {
  return [item?.name, item?.strength].filter(Boolean).join(' ');
}
