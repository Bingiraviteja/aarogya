// The language a patient picked on screen. null = "auto": follow whatever language they speak.
import { useSyncExternalStore } from 'react';
import { hasLabels, prefix } from './i18n.js';

const KEY = 'aarogya.lang.choice';
const subs = new Set();
let value = null;
try {
  value = localStorage.getItem(KEY) || null;
} catch {
  /* storage blocked: the choice lasts for this page only */
}

export const getChoice = () => value;
export function setChoice(language) {
  value = language || null;
  try {
    if (value) localStorage.setItem(KEY, value);
    else localStorage.removeItem(KEY);
  } catch {
    /* ignore */
  }
  subs.forEach((f) => f());
}
export const onChoice = (f) => {
  subs.add(f);
  return () => subs.delete(f);
};
export const useChoice = () => useSyncExternalStore(onChoice, getChoice, getChoice);

/** The device's own language when we have labels for it, otherwise English. Never a fixed default. */
export function deviceLanguage() {
  const list = typeof navigator !== 'undefined' ? navigator.languages || [navigator.language] : [];
  for (const l of list) if (l && hasLabels(l)) return `${prefix(l) === 'or' ? 'od' : prefix(l)}-IN`;
  return 'en-IN';
}

/** Languages the assistant can speak aloud, shown in the chooser. */
export const CHOICES = ['hi-IN', 'en-IN', 'kn-IN', 'ta-IN', 'te-IN', 'bn-IN', 'mr-IN', 'gu-IN', 'ml-IN', 'pa-IN', 'od-IN'];
export const ENGLISH_NAMES = { hi: 'Hindi', en: 'English', kn: 'Kannada', ta: 'Tamil', te: 'Telugu', bn: 'Bengali', mr: 'Marathi', gu: 'Gujarati', ml: 'Malayalam', pa: 'Punjabi', or: 'Odia' };
