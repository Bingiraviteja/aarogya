// The "brain": one interface over several chat-completion providers, chosen by env.
//
//   LLM_PROVIDER = sarvam   Sarvam chat (SARVAM_API_KEY)
//                = bedrock  an OpenAI-compatible model served by AWS Bedrock (AWS_ACCESS_KEY_ID / AWS_SECRET_ACCESS_KEY,
//                           BEDROCK_REGION, BEDROCK_MODEL), signed with SigV4
//                = openai   any OpenAI-compatible endpoint (OPENAI_BASE_URL, OPENAI_API_KEY, OPENAI_MODEL)
// Unset: the first provider whose keys are present, in the order bedrock, openai, sarvam.
// If the chosen provider fails, the call falls back to Sarvam when its key is set.
//
// Every call streams. `onText(textSoFar)` sees the model's output as it grows, so a caller can act on the
// first sentence of the reply before the rest is written. Token usage, cached prompt tokens and time to the
// first token are logged for every call.
import { request, readAll, HttpError, warm } from './http.js';
import { signRequest, awsCredentials } from './sigv4.js';

const SARVAM_MODEL = 'sarvam-105b-conversations';

function config(name) {
  if (name === 'sarvam') {
    if (!process.env.SARVAM_API_KEY) return null;
    return { name, label: 'sarvam', url: 'https://api.sarvam.ai/v1/chat/completions', model: SARVAM_MODEL, headers: () => ({ 'api-subscription-key': process.env.SARVAM_API_KEY }) };
  }
  if (name === 'bedrock') {
    const creds = awsCredentials();
    if (!creds) return null;
    const region = process.env.BEDROCK_REGION || 'us-west-2';
    const url = `https://bedrock-mantle.${region}.api.aws/openai/v1/chat/completions`;
    return { name, label: 'bedrock', url, model: process.env.BEDROCK_MODEL || 'openai.gpt-5.6-luna', reasoning: true, sign: (body, headers) => signRequest({ url, body, service: 'bedrock-mantle', region, creds, headers }) };
  }
  if (name === 'openai') {
    if (!process.env.OPENAI_API_KEY || !process.env.OPENAI_MODEL) return null;
    const base = (process.env.OPENAI_BASE_URL || 'https://api.openai.com/v1').replace(/\/$/, '');
    return { name, label: 'openai', url: `${base}/chat/completions`, model: process.env.OPENAI_MODEL, reasoning: true, headers: () => ({ authorization: `Bearer ${process.env.OPENAI_API_KEY}` }) };
  }
  return null;
}

// The provider used for conversation turns, and the fallback.
export function llmProviders() {
  const wanted = (process.env.LLM_PROVIDER || '').toLowerCase();
  const order = wanted ? [wanted] : ['bedrock', 'openai', 'sarvam'];
  const primary = order.map(config).find(Boolean) || null;
  const fallback = primary?.name !== 'sarvam' ? config('sarvam') : null;
  return { primary, fallback };
}
export const hasLLM = () => Boolean(llmProviders().primary || llmProviders().fallback);
export const llmName = () => llmProviders().primary?.name || llmProviders().fallback?.name || null;

export function warmLLM() {
  const { primary, fallback } = llmProviders();
  for (const p of [primary, fallback].filter(Boolean)) warm(new URL(p.url).host, 2);
}

// Reasoning effort for reasoning models (LLM_REASONING_EFFORT: none | minimal | low | medium). "none" is the
// default: a spoken turn needs a fast first word, and quality held at "none" in our conversation tests.
const effort = () => process.env.LLM_REASONING_EFFORT || 'none';

async function streamOnce(p, { messages, schema, schemaName, maxTokens, temperature, timeoutMs, onText, signal, cacheKey = schemaName ? `aarogya-${schemaName}` : null }) {
  const payload = { model: p.model, messages, stream: true, stream_options: { include_usage: true } };
  // Routes calls that share a prompt prefix to the same cache (OpenAI-style providers); Sarvam caches by itself.
  if (p.name !== 'sarvam' && cacheKey) payload.prompt_cache_key = cacheKey;
  if (p.reasoning) {
    payload.reasoning_effort = effort();
    payload.max_completion_tokens = maxTokens;
    if (effort() === 'none' && temperature != null) payload.temperature = temperature;
  } else {
    payload.max_tokens = maxTokens;
    if (temperature != null) payload.temperature = temperature;
  }
  if (schema) payload.response_format = { type: 'json_schema', json_schema: { name: schemaName || 'output', strict: true, schema } };
  const body = Buffer.from(JSON.stringify(payload));
  const base = { 'content-type': 'application/json', accept: 'text/event-stream' };
  const headers = p.sign ? p.sign(body, base) : { ...base, ...p.headers() };
  headers['content-length'] = body.length;
  const t0 = Date.now();
  const res = await request(p.url, { headers, body, timeoutMs, signal });
  if (res.statusCode < 200 || res.statusCode >= 300) {
    const buf = await readAll(res);
    let j = null;
    try {
      j = JSON.parse(buf.toString('utf8'));
    } catch {
      /* not JSON */
    }
    throw new HttpError(res.statusCode, j, p.name);
  }
  let content = '';
  let usage = {};
  let finish = null;
  let ttft = null;
  let pending = '';
  const dec = new TextDecoder();
  for await (const chunk of res) {
    pending += dec.decode(chunk, { stream: true });
    let nl;
    while ((nl = pending.indexOf('\n')) >= 0) {
      const line = pending.slice(0, nl).trim();
      pending = pending.slice(nl + 1);
      if (!line.startsWith('data:')) continue;
      const data = line.slice(5).trim();
      if (data === '[DONE]') continue;
      let ev;
      try {
        ev = JSON.parse(data);
      } catch {
        continue;
      }
      if (ev.usage) usage = ev.usage;
      const choice = ev.choices?.[0];
      if (choice?.finish_reason) finish = choice.finish_reason;
      const delta = choice?.delta?.content;
      if (delta) {
        if (ttft === null) ttft = Date.now() - t0;
        content += delta;
        onText?.(content);
      }
    }
  }
  const ms = Date.now() - t0;
  return { content, usage, finish, ttft, ms, model: p.model, provider: p.name };
}

// Calls the primary provider, then the fallback on an error. Returns { content, usage, finish, ttft, ms, provider, cached }.
export async function chat({ messages, schema, schemaName = 'output', label = 'chat', maxTokens = 1200, temperature = 0.5, timeoutMs = 30000, onText, signal }) {
  const { primary, fallback } = llmProviders();
  const chain = [primary, fallback].filter(Boolean);
  if (!chain.length) throw new HttpError(503, { message: 'no language model configured' }, 'none');
  let last;
  for (const p of chain) {
    try {
      const out = await streamOnce(p, { messages, schema, schemaName, maxTokens, temperature, timeoutMs, onText, signal });
      const u = out.usage || {};
      out.cached = u.prompt_tokens_details?.cached_tokens ?? 0;
      console.log(
        `[llm:${label}] ${out.ms}ms ttft=${out.ttft ?? '-'}ms provider=${p.name} model=${p.model} prompt=${u.prompt_tokens ?? '?'} cached=${out.cached} completion=${u.completion_tokens ?? '?'}${u.completion_tokens_details?.reasoning_tokens ? ` reasoning=${u.completion_tokens_details.reasoning_tokens}` : ''} finish=${out.finish}`
      );
      if (out.finish === 'length') console.warn(`[llm:${label}] hit max_tokens; output ends: ...${out.content.trimEnd().slice(-200).replace(/\s+/g, ' ')}`);
      return out;
    } catch (err) {
      last = err;
      if (err.code === 'ABORTED' || signal?.aborted) throw err;
      console.warn(`[llm:${label}] ${p.name} failed: ${err.status || ''} ${err.code || err.message}${p !== chain.at(-1) ? '; falling back' : ''}`);
    }
  }
  throw last;
}

// Bedrock / OpenAI-style providers prepare each strict schema the first time they see it, which stalled a
// first turn for over 10 s in testing. At start-up every schema the app uses is sent once with a tiny request
// (in the background), so no patient waits for that.
export async function warmSchemas(schemas) {
  const { primary } = llmProviders();
  if (!primary || primary.name === 'sarvam') return;
  await Promise.all(
    Object.entries(schemas).map(([name, schema]) =>
      streamOnce(primary, { messages: [{ role: 'user', content: 'Reply with any valid JSON for the schema.' }], schema, schemaName: name, maxTokens: 16, temperature: 0, timeoutMs: 60000 })
        .then((r) => console.log(`[llm:warm] schema ${name} ready in ${r.ms}ms`))
        .catch((err) => console.log(`[llm:warm] schema ${name}: ${err.status || ''} ${err.code || err.message}`))
    )
  );
}
