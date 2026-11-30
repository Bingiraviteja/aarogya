// JSON-returning LLM calls with defensive parsing and exactly one retry.
import { chat, llmName } from './providers/llm.js';

// Providers that compile each new strict schema on first use (Bedrock / OpenAI-style) stall for 10+ s on an
// unseen schema, so a retry there keeps the original schema (the retry message still names the open topics).
const narrowing = () => llmName() === 'sarvam';

// Pull the first JSON object out of a model reply, tolerating code fences or stray text around it.
export function parseJSONLoose(text) {
  if (!text) return null;
  const cleaned = String(text).replace(/```(?:json)?/gi, '').trim();
  try {
    return JSON.parse(cleaned);
  } catch {
    /* fall through */
  }
  const start = cleaned.indexOf('{');
  const end = cleaned.lastIndexOf('}');
  if (start >= 0 && end > start) {
    try {
      return JSON.parse(cleaned.slice(start, end + 1));
    } catch {
      /* fall through */
    }
  }
  return null;
}

// Under a strict schema the model sometimes "finishes" one field early (it believes an object has ended) and,
// held open by the schema, pads whitespace until max_tokens. The text so far is usually complete: closing the
// open objects and filling the missing required fields (false for booleans, null for nullable fields)
// recovers it. Returns the object, or null if that does not give valid JSON.
function fillMissing(obj, schema) {
  if (!schema || schema.type !== 'object' || !obj || typeof obj !== 'object') return obj;
  for (const key of schema.required || []) {
    const p = schema.properties?.[key] || {};
    const types = [].concat(p.type || (p.anyOf || []).map((x) => x.type)).flat();
    if (!(key in obj)) obj[key] = types.includes('boolean') && !types.includes('null') ? false : types.includes('null') ? null : undefined;
    else if (p.type === 'object') fillMissing(obj[key], p);
    if (obj[key] === undefined) return null;
  }
  return obj;
}
export function salvage(content, schema) {
  const t = String(content || '').trimEnd().replace(/,\s*$/, '');
  for (const tail of ['}', '}}', ']}', ']}}']) {
    try {
      const o = fillMissing(JSON.parse(t + tail), schema);
      if (o) return o;
    } catch {
      /* try the next closing */
    }
  }
  return null;
}

// Calls the model, validates with `isValid`, retries once (with a short reminder) on bad JSON
// or a transient API error. Throws if both attempts fail; callers apologise and keep the session.
// `onText(textSoFar, attempt)` sees the output while it streams. `earlyCheck(textSoFar)` may return a problem string
// to stop that attempt at once and retry with the problem (for example a question topic already asked, which is
// known from the first few tokens); it is only used on the first attempt. `stats` collects per-attempt timings.
export async function chatJSON({ messages, schema, schemaName, label, maxTokens, temperature, timeoutMs, isValid = () => true, onText, earlyCheck, stats }) {
  let lastError;
  let problem = 'it was not valid JSON for the schema';
  let retrySchema = null; // a soft verdict may narrow the schema for the retry (for example the allowed question topics)
  for (let attempt = 1; attempt <= 2; attempt++) {
    const msgs =
      attempt === 1
        ? messages
        : problem === 'output was cut off'
          ? messages
          : [...messages, { role: 'system', content: `Your previous answer could not be used (${problem}). Reply again with only the corrected JSON object.` }];
    try {
      // After a runaway output (endless whitespace under the JSON schema, ~2% of calls) a slightly
      // different temperature avoids repeating it.
      const temp = attempt === 2 && problem === 'output was cut off' ? Math.min(1, (temperature ?? 0.5) + 0.3) : temperature;
      const ac = new AbortController();
      let early = null;
      const watch = (text) => {
        if (attempt === 1 && earlyCheck && !early) {
          early = earlyCheck(text);
          if (early) {
            ac.abort();
            return;
          }
        }
        onText?.(text, attempt);
      };
      let result;
      try {
        result = await chat({ messages: msgs, schema: (attempt === 2 && narrowing() && retrySchema) || schema, schemaName, label: attempt === 1 ? label : `${label}:retry`, maxTokens, temperature: temp, timeoutMs, onText: watch, signal: ac.signal });
      } catch (err) {
        if (!early) throw err;
      }
      if (early) {
        const v = typeof early === 'object' ? early : { soft: early };
        problem = v.soft;
        retrySchema = v.schema || null;
        lastError = new Error('early');
        stats?.attempts.push({ attempt, aborted: true, problem });
        console.warn(`[llm:${label}] attempt ${attempt}: stopped early, retrying (${problem})`);
        continue;
      }
      const { content, usage, finish } = result;
      stats?.attempts.push({ attempt, ms: result.ms, ttft: result.ttft, provider: result.provider, cached: result.cached, prompt: usage?.prompt_tokens ?? null, completion: usage?.completion_tokens ?? null });
      let parsed;
      if (finish === 'length') {
        parsed = salvage(content, (attempt === 2 && narrowing() && retrySchema) || schema);
        if (!parsed) {
          problem = 'output was cut off';
          lastError = new Error('length');
          continue;
        }
        console.warn(`[llm:${label}] recovered a cut-off output`);
      } else parsed = parseJSONLoose(content);
      // isValid returns true; false or a string saying what was wrong (fed back on the retry); or
      // { soft: string, schema? } for a style problem worth one retry but not worth failing the turn over;
      // `schema`, if given, replaces the schema for that retry.
      const verdict = parsed ? isValid(parsed) : 'it was not valid JSON for the schema';
      if (verdict === true) return { data: parsed, usage, attempt };
      if (verdict && typeof verdict === 'object' && verdict.soft) {
        if (attempt === 2) {
          console.warn(`[llm:${label}] accepted on retry despite: ${verdict.soft}`);
          return { data: parsed, usage, attempt };
        }
        problem = verdict.soft;
        retrySchema = verdict.schema || null;
        lastError = new Error('style');
        console.warn(`[llm:${label}] attempt ${attempt}: retrying (${problem})`);
        continue;
      }
      problem = typeof verdict === 'string' ? verdict : 'it did not match the required format';
      lastError = new Error('invalid_output');
      console.warn(`[llm:${label}] attempt ${attempt}: rejected (${problem})`);
    } catch (err) {
      lastError = err;
      console.warn(`[llm:${label}] attempt ${attempt} failed: ${err.status || ''} ${err.code || err.message}`);
      // Auth/quota errors will not fix themselves on retry.
      if (err.status && [400, 402, 403, 404].includes(err.status)) break;
    }
  }
  throw lastError;
}
