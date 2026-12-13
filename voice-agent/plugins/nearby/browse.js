// The browsing step: for the few best places, read the open web (Google Search, through Gemini Flash) and bring
// back what a person choosing between them would want: who practises there, timings, fees, how to book.
// It never changes the order of the list and never adds a place; ranking stays with code (rank.js).
// Runs in the background after a search, so nobody waits on it during a call.
import { getToken, generateContentUrl, SCRIBE_MODEL } from '../../server/gcp.js';

// Fixed instructions first, the places last (the fixed part is the same for every request).
const SYSTEM = `You look up health places in India on the web for a person who is choosing where to go.
For each place you are given, search the web and report only what the pages you found actually say. Useful facts:
the doctors who practise there and their speciality, consultation timings, consultation fee, whether it is open
all day and night, whether there is an emergency department, home delivery (for a pharmacy), and how to book.
Rules:
- Never guess. If the pages do not say something, leave it out.
- Never judge medical quality and never call any place or doctor "the best".
- Keep each place to at most four short facts, in plain English.
- When the person is looking for a doctor, the doctors matter most: a map listing is usually a clinic, and the
  person wants to know who they would actually see. Name each doctor the pages say practises at that place and fits
  what the person is looking for (at most three per place), with qualification, years of experience and
  consultation fee only where a page states them.
Answer in exactly this layout and nothing else, one block per place:
## <the id you were given>
doctor: <name> | <qualification, or empty> | <experience, e.g. 12 years, or empty> | <consultation fee, or empty>
- <fact>
- <fact>
book: <a booking link or phone number if a page gives one; leave the line out if none>
Leave out the doctor lines if the pages name no doctor there.`;

// The answer is plain lines, not JSON: when the model was asked for JSON it stopped naming the pages it had read.
function parse(text) {
  const out = []; let cur = null;
  for (const raw of text.split('\n')) {
    const line = raw.trim();
    if (line.startsWith('## ')) { cur = { id: line.slice(3).trim(), doctors: [], facts: [], book: '' }; out.push(cur); }
    else if (cur && /^doctor:/i.test(line)) {
      const [name, qualification, experience, fee] = line.slice(7).split('|').map((s) => s.replace(/\s*\[[\d,\s]+\]/g, '').trim()).map((s) => (/^(empty|none|n\/?a|not (stated|given|mentioned|available)|-)?$/i.test(s) ? '' : s));
      if (name) cur.doctors.push({ name, qualification: qualification || '', experience: experience || '', fee: fee || '' });
    }
    else if (cur && /^[-*•]\s+/.test(line)) cur.facts.push(line.replace(/^[-*•]\s+/, '').replace(/\s*\[[\d,\s]+\]/g, '').trim());
    else if (cur && /^book:/i.test(line)) cur.book = line.slice(5).trim();
  }
  return out;
}

export async function browsePlaces(places, { lookingFor = '', top = 3 } = {}) {
  const list = places.slice(0, top).map((p) => ({ id: p.id, name: p.name, address: p.address, website: p.website || undefined }));
  if (!list.length) return { places: [], sources: [] };
  const started = Date.now();
  const r = await fetch(await generateContentUrl(SCRIBE_MODEL), {
    method: 'POST', signal: AbortSignal.timeout(45000),
    headers: { Authorization: `Bearer ${await getToken()}`, 'content-type': 'application/json' },
    body: JSON.stringify({
      systemInstruction: { parts: [{ text: SYSTEM }] },
      contents: [{ role: 'user', parts: [{ text: `The person is looking for: ${lookingFor || 'a health place nearby'}\n\nPlaces:\n${JSON.stringify(list, null, 1)}` }] }],
      tools: [{ googleSearch: {} }],
      generationConfig: { temperature: 0, thinkingConfig: { thinkingBudget: 0 } },
    }),
  });
  const j = await r.json();
  if (!r.ok) throw new Error(`browse ${r.status}: ${JSON.stringify(j).slice(0, 300)}`);
  const c = j.candidates?.[0], text = (c?.content?.parts || []).map((p) => p.text || '').join('');
  const found = parse(text);
  const sources = (c?.groundingMetadata?.groundingChunks || []).map((g) => ({ title: g.web?.title || g.web?.domain || '', url: g.web?.uri || '' })).filter((s) => s.url);
  const known = new Set(list.map((p) => p.id));
  return { places: found.filter((p) => known.has(p.id) && (p.facts.length || p.doctors.length)).map((p) => ({ id: p.id, doctors: p.doctors.slice(0, 3), facts: p.facts.slice(0, 4).map(String), book: String(p.book || '') })),
    sources, searches: c?.groundingMetadata?.webSearchQueries || [], ms: Date.now() - started, usage: j.usageMetadata, ...(found.length ? {} : { unread: text.slice(0, 400) }) };
}
