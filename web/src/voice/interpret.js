// Aarogya as a live interpreter in the doctor's consultation (server/voice-interpret.js), for when the doctor and
// the patient do not share a language. Two set-ups, designed separately:
//
//   clinic  one phone on the table hears both people and speaks each one's words in the other's language. The
//           microphone uses the "table" setting: the usual rule of only letting through a voice close to the phone
//           is off, because one of the two people is a metre away.
//   online  each person's own phone sends its own microphone and plays the other person in its own language. The
//           call's own sound is turned down by the caller while a translation is being spoken (onTranslating).
//
// Same audio rules as the Talk screen (voice/live.js): the one 48 kHz audio path, woken inside a tap.
//
//   const it = startInterpreter({ cid, role: 'patient'|'doctor', setup: 'clinic'|'online', doctorLanguage?,
//     onState: ({ connecting, ready, speaking, error, ended }) => …,
//     onCaption: ({ line_id, speaker, kind: 'original'|'translation', text, final }) => …,
//     onTranslating: (on) => …,       // online: duck the call while Aarogya speaks
//     onEnded: ({ lines, drafted }) => … });
//   it.end()   finish and write the record from what was said · it.stop()   leave without ending it for the other phone
import { auth } from '../api.js';
import { primeAudio, loadWorklets } from './live.js';

const TABLE_GATE = { voiceWindowDb: 60, marginDb: 6, lowMarginDb: 4, hangMs: 700 };

export function startInterpreter({ cid, role, setup = 'clinic', doctorLanguage = '', patientLanguage = '', onState, onCaption, onTranslating, onEnded }) {
  let ws = null;
  let ctx = null;
  let stream = null;
  let micNode = null;
  let playNode = null;
  let source = null;
  let live = false;
  let stopped = false;
  const state = (s) => onState && onState(s);

  function teardown() {
    live = false;
    stream?.getTracks().forEach((t) => t.stop());
    try { source?.disconnect(); micNode?.disconnect(); } catch { /* ignore */ }
    if (micNode) micNode.port.onmessage = null;
    const node = playNode;
    setTimeout(() => { try { node?.disconnect(); } catch { /* ignore */ } }, 3000);
    onTranslating && onTranslating(false);
  }

  (async () => {
    try {
      state({ connecting: true });
      ctx = primeAudio();
      if (!ctx) throw new Error('no Web Audio');
      stream = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true, autoGainControl: true } });
      await ctx.resume().catch(() => {});
      await loadWorklets(ctx);
      if (stopped) return teardown();
      playNode = new AudioWorkletNode(ctx, 'player');
      playNode.connect(ctx.destination);
      micNode = new AudioWorkletNode(ctx, 'mic-cleaner', setup === 'clinic' ? { processorOptions: TABLE_GATE } : undefined);
      source = ctx.createMediaStreamSource(stream);
      source.connect(micNode);
    } catch (e) {
      teardown();
      return state({ error: e?.name === 'NotAllowedError' ? 'Allow the microphone so Aarogya can interpret.' : 'The interpreter could not start on this phone.' });
    }
    playNode.port.onmessage = (e) => {
      const d = e.data || {};
      if (!('playing' in d)) return;
      if (live) state({ speaking: !!d.playing });
      onTranslating && onTranslating(!!d.playing);
    };
    const proto = location.protocol === 'https:' ? 'wss' : 'ws';
    const q = new URLSearchParams({ token: auth.token(role) || '', cid, ...(doctorLanguage ? { dl: doctorLanguage } : {}), ...(patientLanguage ? { pl: patientLanguage } : {}) });
    ws = new WebSocket(`${proto}://${location.host}/interpret?${q}`);
    ws.binaryType = 'arraybuffer';
    micNode.port.onmessage = (e) => { if (e.data instanceof ArrayBuffer && live && ws.readyState === 1) ws.send(e.data); };
    ws.onmessage = (e) => {
      if (typeof e.data !== 'string') { playNode.port.postMessage(e.data, [e.data]); return; }
      let m; try { m = JSON.parse(e.data); } catch { return; }
      if (m.type === 'ready') { live = true; state({ connecting: false, ready: true, doctorLanguage: m.doctorLanguage, patientLanguage: m.patientLanguage }); }
      else if (m.type === 'caption') onCaption && onCaption(m);
      else if (m.type === 'cut') playNode.port.postMessage({ cut: m.keep_ms });
      else if (m.type === 'error') state({ error: m.message });
      else if (m.type === 'ended') { stopped = true; teardown(); state({ ready: false, ended: true }); onEnded && onEnded(m); }
    };
    ws.onclose = () => { if (!stopped) { stopped = true; teardown(); state({ ready: false, error: 'The interpreter stopped. Carry on; the recording is still being made.' }); } };
  })();

  return {
    /** The consultation is over: Aarogya writes the record from each person's own words. */
    end() { if (ws?.readyState === 1) ws.send(JSON.stringify({ type: 'end' })); else this.stop(); },
    /** Leave without ending it for the other phone. */
    stop() { if (stopped) return; stopped = true; try { ws?.close(); } catch { /* ignore */ } teardown(); },
    /** 'translate' (speak each line in the other language) or 'listen' (stay silent, just follow). */
    setMode(mode) { if (ws?.readyState === 1) ws.send(JSON.stringify({ type: 'mode', mode })); },
  };
}
