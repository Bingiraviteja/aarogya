// `?debug=1`: where each turn's time went, from the moment the patient stopped talking (SPEC_V3 latency).
import { useEffect, useState } from 'react';

const COLS = [['waitMs', 'end wait'], ['sttMs', 'speech→text'], ['turnMs', 'reply'], ['textShownMs', 'text shown'], ['ttsFirstMs', 'first audio'], ['totalMs', 'total']];

export default function DebugTimings() {
  const [rows, setRows] = useState(() => window.__aarogyaTimings || []);
  useEffect(() => {
    const on = () => setRows([...(window.__aarogyaTimings || [])]);
    window.addEventListener('aarogya:timing', on);
    return () => window.removeEventListener('aarogya:timing', on);
  }, []);
  const med = (k) => {
    const xs = rows.map((r) => r[k]).filter((x) => x != null).sort((a, b) => a - b);
    return xs.length ? xs[Math.floor(xs.length / 2)] : '–';
  };
  return (
    <div className="pointer-events-none fixed bottom-2 left-2 z-[60] rounded-md bg-ink/85 px-2.5 py-1.5 font-mono text-[11px] leading-tight text-white" style={{ background: 'rgba(43,35,32,.85)' }}>
      <table>
        <thead><tr>{COLS.map(([, l]) => <th key={l} className="px-1 text-right font-normal opacity-70">{l}</th>)}</tr></thead>
        <tbody>
          {rows.slice(-4).map((r) => <tr key={r.at}>{COLS.map(([k]) => <td key={k} className="px-1 text-right tabular-nums">{r[k] ?? '–'}</td>)}</tr>)}
          <tr className="font-bold">{COLS.map(([k]) => <td key={k} className="px-1 text-right tabular-nums">{med(k)}</td>)}</tr>
        </tbody>
      </table>
      <div className="opacity-70">ms from speech end · last row = median of {rows.length}</div>
    </div>
  );
}
