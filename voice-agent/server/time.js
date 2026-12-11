// IST date and time, in words meant to be spoken.
const IST_OFFSET_MIN = 330;
const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const ORD = ['', 'first', 'second', 'third', 'fourth', 'fifth', 'sixth', 'seventh', 'eighth', 'ninth', 'tenth',
  'eleventh', 'twelfth', 'thirteenth', 'fourteenth', 'fifteenth', 'sixteenth', 'seventeenth', 'eighteenth', 'nineteenth', 'twentieth',
  'twenty-first', 'twenty-second', 'twenty-third', 'twenty-fourth', 'twenty-fifth', 'twenty-sixth', 'twenty-seventh', 'twenty-eighth',
  'twenty-ninth', 'thirtieth', 'thirty-first'];

// Parts of a Date as seen on a clock in India.
export function istParts(date = new Date()) {
  const d = new Date(date.getTime() + IST_OFFSET_MIN * 60000);
  return {
    year: d.getUTCFullYear(), month: d.getUTCMonth(), day: d.getUTCDate(),
    weekday: d.getUTCDay(), hour: d.getUTCHours(), minute: d.getUTCMinutes(),
  };
}

// Build a Date from an IST wall-clock time.
export function istDate(year, month, day, hour = 0, minute = 0) {
  return new Date(Date.UTC(year, month, day, hour, minute) - IST_OFFSET_MIN * 60000);
}

export function istDateKey(date = new Date()) {
  const p = istParts(date);
  return `${p.year}-${String(p.month + 1).padStart(2, '0')}-${String(p.day).padStart(2, '0')}`;
}

function partOfDay(h) {
  if (h < 4) return 'at night';
  if (h < 12) return 'in the morning';
  if (h < 16) return 'in the afternoon';
  if (h < 20) return 'in the evening';
  return 'at night';
}

// "10:30 in the morning", "4 in the afternoon", "12:15 in the afternoon"
export function spokenTime(date) {
  const { hour, minute } = istParts(date);
  const h12 = hour % 12 === 0 ? 12 : hour % 12;
  const hm = minute === 0 ? `${h12}` : `${h12}:${String(minute).padStart(2, '0')}`;
  return `${hm} ${partOfDay(hour)}`;
}

// "twelfth November" (adds the year only if it is not this year)
export function spokenDate(date, now = new Date()) {
  const p = istParts(date);
  const n = istParts(now);
  const base = `${ORD[p.day]} ${MONTHS[p.month]}`;
  return p.year === n.year ? base : `${base} ${p.year}`;
}

function dayDiff(date, now) {
  const a = istParts(date), b = istParts(now);
  return Math.round((Date.UTC(a.year, a.month, a.day) - Date.UTC(b.year, b.month, b.day)) / 86400000);
}

// "tomorrow, Friday, at 10:30 in the morning" / "today at 4 in the afternoon" / "Monday, fifteenth December, at 9 in the morning"
export function spokenSlot(date, now = new Date()) {
  const diff = dayDiff(date, now);
  const wd = DAYS[istParts(date).weekday];
  const t = spokenTime(date);
  if (diff === 0) return `today at ${t}`;
  if (diff === 1) return `tomorrow, ${wd}, at ${t}`;
  return `${wd}, ${spokenDate(date, now)}, at ${t}`;
}

// For past dates stored as YYYY-MM-DD: "twelfth November" / "today" / "yesterday"
export function spokenPastDay(isoDay, now = new Date()) {
  if (!isoDay) return '';
  const [y, m, d] = isoDay.split('-').map(Number);
  const date = istDate(y, m - 1, d || 1, 12);
  const diff = dayDiff(date, now);
  if (diff === 0) return 'today';
  if (diff === -1) return 'yesterday';
  return spokenDate(date, now);
}

// "Thursday, tenth December 2026, 3:42 in the afternoon"
export function spokenNow(now = new Date()) {
  const p = istParts(now);
  return `${DAYS[p.weekday]}, ${ORD[p.day]} ${MONTHS[p.month]} ${p.year}, ${spokenTime(now)}`;
}
