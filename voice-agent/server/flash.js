// Gemini Flash on Vertex (REST generateContent), used by the bench for the simulated user and the judge.
import { getToken, generateContentUrl, SCRIBE_MODEL } from './gcp.js';

export async function flash({ system, prompt, schema, temperature = 0.7, model = SCRIBE_MODEL, noThinking = false }) {
  const body = {
    // Fixed instructions first, per-item data last (prompt caching).
    systemInstruction: { parts: [{ text: system }] },
    contents: [{ role: 'user', parts: [{ text: prompt }] }],
    generationConfig: { temperature, ...(schema ? { responseMimeType: 'application/json', responseSchema: schema } : {}),
      ...(noThinking ? { thinkingConfig: { thinkingBudget: 0 } } : {}) },
  };
  for (let attempt = 0; attempt < 3; attempt++) {
    const r = await fetch(await generateContentUrl(model), {
      method: 'POST', headers: { Authorization: `Bearer ${await getToken()}`, 'content-type': 'application/json' }, body: JSON.stringify(body),
    });
    if (r.status === 429 || r.status >= 500) { await new Promise((s) => setTimeout(s, 2000 * (attempt + 1))); continue; }
    const j = await r.json();
    if (!r.ok) throw new Error(`flash ${r.status}: ${JSON.stringify(j).slice(0, 300)}`);
    const text = (j.candidates?.[0]?.content?.parts || []).map((p) => p.text || '').join('');
    return { text, json: schema ? JSON.parse(text) : null, usage: j.usageMetadata };
  }
  throw new Error('flash: retries exhausted');
}
