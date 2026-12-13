// Says a given text aloud in a given language and returns the audio. Used for the brief a doctor plays before a
// consultation. The same live voice as Aarogya is used, so the doctor hears the voice the patient spoke to.
// The model is told to read the text and nothing else; if it still tacks a caution on, that tail is cut.
import WebSocket from 'ws';
import { getToken, liveUrl, liveModelPath } from './gcp.js';
import { languageCodeFor } from './users.js';
import { cautionStart } from './caution.js';

const VOICE = process.env.LIVE_VOICE || 'Sulafat';
// cache-exempt: Gemini Live has no prompt caching; the instruction is two lines.
const SYSTEM = 'You are a reader. You are given a short note. Say it aloud exactly as written, word for word, in the language it is written in, at a brisk, natural pace, the way one doctor briefs another. Do not add a greeting, a comment, a caution or anything else, before or after it.';

export function wav24(pcm) {
  const h = Buffer.alloc(44);
  h.write('RIFF', 0); h.writeUInt32LE(36 + pcm.length, 4); h.write('WAVEfmt ', 8); h.writeUInt32LE(16, 16); h.writeUInt16LE(1, 20); h.writeUInt16LE(1, 22);
  h.writeUInt32LE(24000, 24); h.writeUInt32LE(48000, 28); h.writeUInt16LE(2, 32); h.writeUInt16LE(16, 34); h.write('data', 36); h.writeUInt32LE(pcm.length, 40);
  return Buffer.concat([h, pcm]);
}

export async function speak(text, language = 'English', { voice = VOICE, timeoutMs = 60000 } = {}) {
  const ws = new WebSocket(liveUrl(), { headers: { Authorization: `Bearer ${await getToken()}` } });
  const chunks = []; let said = '', usage = [];
  const model = await liveModelPath();
  await new Promise((resolve, reject) => {
    const t = setTimeout(() => { try { ws.close(); } catch {} reject(new Error('reading the brief aloud timed out')); }, timeoutMs);
    ws.on('error', (e) => { clearTimeout(t); reject(e); });
    ws.on('open', () => ws.send(JSON.stringify({ setup: { model, generationConfig: { responseModalities: ['AUDIO'], speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName: voice } }, languageCode: languageCodeFor(language) } },
      systemInstruction: { parts: [{ text: SYSTEM }] }, outputAudioTranscription: {} } })));
    ws.on('message', (b) => {
      let m; try { m = JSON.parse(b.toString()); } catch { return; }
      if (m.setupComplete) return ws.send(JSON.stringify({ realtimeInput: { text: `Read this aloud:\n\n${text}` } }));
      if (m.usageMetadata) usage.push(m.usageMetadata);
      const sc = m.serverContent; if (!sc) return;
      for (const p of sc.modelTurn?.parts || []) if (p.inlineData?.data && (p.inlineData.mimeType || '').startsWith('audio')) chunks.push(Buffer.from(p.inlineData.data, 'base64'));
      if (sc.outputTranscription?.text) said += sc.outputTranscription.text;
      if (sc.turnComplete) { clearTimeout(t); try { ws.close(); } catch {} resolve(); }
    });
    ws.on('close', () => { clearTimeout(t); resolve(); });
  });
  let pcm = Buffer.concat(chunks);
  const cut = cautionStart(said);
  if (cut >= 0 && said.length) { const keep = Math.floor(pcm.length * (cut / said.length) / 2) * 2; pcm = pcm.subarray(0, keep); said = said.slice(0, cut); }
  const audioOut = usage.reduce((n, u) => n + (u.candidatesTokensDetails || []).filter((d) => d.modality === 'AUDIO').reduce((a, d) => a + d.tokenCount, 0), 0);
  return { pcm, seconds: +(pcm.length / 48000).toFixed(1), said: said.replace(/\s+/g, ' ').trim(), caution_cut: cut >= 0, usd: +(audioOut * 12 / 1e6).toFixed(4) };
}
