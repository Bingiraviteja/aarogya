// Builds the voice agent's system instruction from prompt/voice_agent.md.
// The prompt file holds wording only; code builds each {{variable}} and its fallback.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { renderDepartmentGuide } from './kb.js';
import { renderUserContext } from './users.js';
import { spokenNow, spokenPastDay } from './time.js';
import { renderGuideIndex, renderGlossary } from './clinical.js';

const PROMPT_PATH = fileURLToPath(new URL('../prompt/voice_agent.md', import.meta.url));
const DEPARTMENT_GUIDE = renderDepartmentGuide();

export function renderSessionContext(user, now = new Date()) {
  const convs = user.conversations || [];
  const first = user.likes_to_speak?.[0];
  const opening = !first ? 'Open in simple Indian English, then follow whatever language they reply in.'
    : first.toLowerCase() === 'hinglish' ? 'Open in Hinglish: Hindi with the everyday English words people mix in. From their first reply on, follow the language they actually use: if they answer in full English sentences, answer in English.'
    : `Open the conversation unmistakably in ${first}, the way it is spoken at home (English medical words like BP, sugar, report stay in English). From their first reply on, follow the language they actually use.`;
  const voiceLang = !first || first.toLowerCase() === 'hinglish' ? 'English and Hindi (one voice covers both)' : first;
  const lines = [`Right now it is ${spokenNow(now)}, India time.`, 'The person is talking to you on the Aarogya app on their phone.', opening,
    `Your voice is set to ${voiceLang} at the start.`];
  if (!convs.length) lines.push('This is their first conversation with Aarogya.');
  else {
    const last = [...convs].sort((a, b) => b.date.localeCompare(a.date))[0];
    lines.push(`They have spoken with Aarogya ${convs.length === 1 ? 'once' : `${convs.length} times`} before; the last time was ${spokenPastDay(last.date, now)}.`);
  }
  return lines.join('\n');
}

export function buildSystemInstruction(user, now = new Date()) {
  // Read on every session so prompt edits apply without a restart.
  const template = readFileSync(PROMPT_PATH, 'utf8');
  const vars = {
    department_guide: DEPARTMENT_GUIDE,
    guide_index: renderGuideIndex(),
    glossary: renderGlossary(),
    session_context: renderSessionContext(user, now),
    user_context: renderUserContext(user, now),
  };
  const text = template.replace(/\{\{(\w+)\}\}/g, (m, k) => {
    if (!(k in vars)) throw new Error(`prompt variable {{${k}}} has no value`);
    return vars[k];
  });
  return text;
}

// One neutral line sent after setup so the agent speaks first. The greeting's wording belongs to the prompt.
export const GREETING_TRIGGER = '(The person has opened Aarogya and is listening. Begin the conversation now.)';
