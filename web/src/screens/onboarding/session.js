// Small per-device helpers shared by the onboarding screens.
import { enablePush } from '../../api.js';

const CHOSEN = 'aarogya.langChosen';
const PHONE = 'aarogya.login.phone';

function get(store, k) { try { return store.getItem(k); } catch { return null; } }
function set(store, k, v) { try { if (v == null) store.removeItem(k); else store.setItem(k, v); } catch { /* private mode */ } }

/** The person picked a language on this device before signing in: keep it over the saved one. */
export function markLangChosen() { set(sessionStorage, CHOSEN, '1'); }
export function langChosen() { return get(sessionStorage, CHOSEN) === '1'; }
export function clearLangChosen() { set(sessionStorage, CHOSEN, null); }

/** About-you fields typed but not saved yet (survive a reload). */
const ABOUT = 'aarogya.login.about';
export function loadAboutDraft() { try { return JSON.parse(get(sessionStorage, ABOUT) || 'null'); } catch { return null; } }
export function saveAboutDraft(d) { set(sessionStorage, ABOUT, d ? JSON.stringify(d) : null); }

export function rememberPhone(p) { set(sessionStorage, PHONE, p || null); }
export function rememberedPhone() { return get(sessionStorage, PHONE) || ''; }

/**
 * After sign-in: ask once for notification permission (doctor calls, prescription ready, medicine reminders)
 * and register this device for push. Best effort, never blocks the flow.
 */
export function askForNotifications() {
  try {
    if (typeof Notification === 'undefined') return;
    if (Notification.permission === 'denied') return;
    enablePush('patient').catch(() => {});
  } catch { /* unsupported */ }
}

/** Ticked "Things to do today" items, per day, kept on this device. */
const TICKS = 'aarogya.todo.ticks';
export function loadTicks(day) {
  try {
    const v = JSON.parse(localStorage.getItem(TICKS) || 'null');
    return v && v.day === day ? v.done || [] : [];
  } catch { return []; }
}
export function saveTicks(day, done) {
  try { localStorage.setItem(TICKS, JSON.stringify({ day, done })); } catch { /* ignore */ }
}
