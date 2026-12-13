// Builds the voice agent's system instruction from prompt/voice_agent.md.
// The prompt file holds wording only; code builds each {{variable}} and its fallback.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { renderDangerSigns } from './kb.js';
import { outOfRange } from './users.js';
import { buildChart, importProfile } from './memory/memory.js';
import { callPack, briefPack, openList } from './memory/views.js';
import { nudgeNotes, readEvents } from './memory/nudges.js';
import { spokenNow, spokenPastDay, spokenDate, spokenTime, istParts } from './time.js';

const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

const PROMPT_PATH = fileURLToPath(new URL('../prompt/voice_agent.md', import.meta.url));

// What Aarogya knows about this person, from memory: the call pack, plus the saved reports (documents, read through get_report).
export function knownAbout(user, now = new Date()) {
  importProfile(user); // a profile saved before memory existed is brought in once
  const chart = buildChart(user.user_id, undefined, now);
  const nudges = nudgeNotes(chart, readEvents(user.user_id).filter((e) => e.at <= now.toISOString()), now);
  const pack = callPack(chart, now, nudges);
  const reports = (user.reports || []).length ? '\n\nSaved reports, newest first (full values through get_report):\n' + [...user.reports].sort((a, b) => b.date.localeCompare(a.date)).map((r) => {
    const flagged = (r.values || []).filter(outOfRange).map((v) => `${v.test} ${outOfRange(v)} range`);
    return `- ${r.name}, ${spokenPastDay(r.date, now)}, report id ${r.id}. ${flagged.length ? `Outside range: ${flagged.join(', ')}.` : 'All values inside range.'}`; }).join('\n') : '';
  // text: the fuller notes (reader, record writer). brief: the condensed notes the talker carries on every turn.
  return { chart, text: pack + reports, brief: briefPack(chart, now, nudges) + reports, open: openList(chart, now) };
}

// speaksAs: 'woman' or 'man', whichever the chosen voice is.
export function renderSessionContext(user, chart, now = new Date(), speaksAs = 'woman') {
  const first = (chart.identity.language?.text || '').split(',')[0].trim() || user.likes_to_speak?.[0];
  const opening = !first ? 'Open in simple Indian English, then follow whatever language they reply in.'
    : first.toLowerCase() === 'hinglish' ? 'Open in Hinglish: Hindi with the everyday English words people mix in. From their first reply on, follow the language they actually use: if they answer in full English sentences, answer in English.'
    : `Open the conversation unmistakably in ${first}, the way it is spoken at home (English medical words like BP, sugar, report stay in English). From their first reply on, follow the language they actually use.`;
  const voiceLang = !first || first.toLowerCase() === 'hinglish' ? 'English and Hindi (one voice covers both)' : first;
  const lines = [`Right now it is ${spokenNow(now)}, India time.`, 'The person is talking to you on the Aarogya app on their phone.', opening,
    `Your voice is set to ${voiceLang} at the start.`,
    speaksAs === 'man' ? 'Your voice is a man\'s. Where words about yourself change with gender, use the masculine form (in Hindi "main bata sakta hoon").' : 'Your voice is a woman\'s. Where words about yourself change with gender, use the feminine form (in Hindi "main bata sakti hoon").'];
  // When they last spoke, to the minute, and how long ago that is now.
  const when = (iso, timeKnown) => {
    const d = new Date(iso), a = istParts(d), b = istParts(now);
    const days = Math.round((Date.UTC(b.year, b.month, b.day) - Date.UTC(a.year, a.month, a.day)) / 864e5);
    const hours = Math.round((now - d) / 36e5), mins = Math.round((now - d) / 6e4);
    const ago = days === 0 ? (mins < 60 ? `${Math.max(mins, 1)} minutes ago` : `${hours === 1 ? 'an hour' : `${hours} hours`} ago, earlier today`) : days === 1 ? 'yesterday' : days < 14 ? `${days} days ago` : days < 60 ? `about ${Math.round(days / 7)} weeks ago` : `about ${Math.round(days / 30)} months ago`;
    return `${WEEKDAYS[a.weekday]}, ${spokenDate(d, now)}${timeKnown ? `, at ${spokenTime(d)}` : ''} (${ago})`;
  };
  // The story so far, in order, with the time of each step, so she can start from where things stopped.
  const t = chart.last_talk, tl = chart.timeline;
  if (!tl.length) lines.push('This is their first conversation with Aarogya.');
  else {
    lines.push('', `What has happened so far, in order${tl.length > 6 ? ' (the last six steps)' : ''}:`);
    for (const e of tl.slice(-6)) lines.push(`- ${when(e.at, e.time_known)}: ${e.what}`);
    if (t) lines.push('', `Where your last conversation stopped (${when(t.at, t.time_known)}): ${t.summary}${t.ended_with ? ` It ended with ${t.ended_with}.` : ''}`);
    lines.push('Start from there: they should not have to tell you any of this again.');
  }
  return lines.join('\n');
}

export function buildSystemInstruction(user, now = new Date(), speaksAs = 'woman') {
  // Read on every session so prompt edits apply without a restart.
  const template = readFileSync(PROMPT_PATH, 'utf8');
  const known = knownAbout(user, now);
  const vars = {
    danger_signs: renderDangerSigns(),
    session_context: renderSessionContext(user, known.chart, now, speaksAs),
    user_context: known.brief,
  };
  const text = template.replace(/\{\{(\w+)\}\}/g, (m, k) => {
    if (!(k in vars)) throw new Error(`prompt variable {{${k}}} has no value`);
    return vars[k];
  });
  return { text, known };
}

// One neutral line sent after setup so the agent speaks first. The greeting's wording belongs to the prompt.
export const GREETING_TRIGGER = '(The person has opened Aarogya and is listening. Begin the conversation now.)';
