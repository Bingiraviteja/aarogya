// Gemini Flash on Vertex (REST generateContent), used by the bench for the simulated user and the judge.
import { getToken, getProject, generateContentUrl, SCRIBE_MODEL, REGION } from './gcp.js';

// A stored copy of a long fixed block (instructions, notes, reference) that later calls point to instead of sending
// it again: those tokens are then billed at a tenth of the price. Vertex needs at least about 4,096 tokens to store.
// Returns the cache name, or null if it could not be made (the caller then sends the block as usual).
export async function createCache({ system, model = SCRIBE_MODEL, ttlSeconds = 900 }) {
  try {
    const p = await getProject();
    const r = await fetch(`https://${REGION}-aiplatform.googleapis.com/v1/projects/${p}/locations/${REGION}/cachedContents`, {
      method: 'POST', headers: { Authorization: `Bearer ${await getToken()}`, 'content-type': 'application/json' },
      body: JSON.stringify({ model: `projects/${p}/locations/${REGION}/publishers/google/models/${model}`, systemInstruction: { parts: [{ text: system }] }, ttl: `${ttlSeconds}s` }),
    });
    const j = await r.json();
    if (!r.ok) { console.error('cache not created:', JSON.stringify(j).slice(0, 200)); return null; }
    return { name: j.name, tokens: j.usageMetadata?.totalTokenCount || 0 };
  } catch (e) { console.error('cache not created:', e.message); return null; }
}

// cached: the name from createCache; the system block is then left out of the request.
// image: { mimeType, data (base64) } to read a photo along with the prompt.
// thinkingLevel: 'MINIMAL' | 'LOW' | ... (Gemini 3.x; use where thinkingBudget 0 is rejected, e.g. audio requests).
// parts: extra user parts sent before the prompt text, e.g. audio as [{ inlineData: { mimeType: 'audio/wav', data } }, { text }].
export async function flash({ system, prompt, schema, temperature = 0.7, model = SCRIBE_MODEL, noThinking = false, cached = null, image = null, parts = null, thinkingLevel = null }) {
  const body = {
    // Fixed instructions first, per-item data last (prompt caching).
    ...(cached ? { cachedContent: cached } : { systemInstruction: { parts: [{ text: system }] } }),
    contents: [{ role: 'user', parts: [...(image ? [{ inlineData: { mimeType: image.mimeType, data: image.data } }] : []), ...(parts || []), { text: prompt }] }],
    generationConfig: { temperature, ...(schema ? { responseMimeType: 'application/json', responseSchema: schema } : {}),
      ...(noThinking ? { thinkingConfig: { thinkingBudget: 0 } } : thinkingLevel ? { thinkingConfig: { thinkingLevel } } : {}) },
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
