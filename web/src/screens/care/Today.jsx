// Today (/today): the things Aarogya suggests for today, worked out from what it remembers about this person:
// medicines from a signed or an outside prescription, the doctor's advice, their own goals, tests and follow-ups
// that are due. Each answer (done, later, not today) is written back into memory, and that is what the next
// reminder and the next conversation start from. Nothing here is a separate list kept by this screen.
import React, { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { api, useResource } from '../../api.js';
import { C, Screen, TopBar, Icon, Spacer, SecondaryButton, T } from '../../ui/index.js';

const OUTCOME = ['done', 'later', 'not_today'];
const STATE_LINE = { done: 'Done', later: 'Later: I will remind you again', not_today: 'Not today', coming: null, not_sent: null, waiting: null };

function Item({ it, focus, onAnswer, busy }) {
  const done = it.state === 'done';
  const icon = it.type === 'medicines' ? 'pill' : /water|fluid|drink/i.test(it.title) ? 'drop' : /walk|step|exercise/i.test(it.title) ? 'pulse' : 'check';
  const canAnswer = it.sentId && ['waiting', 'later'].includes(it.state);
  return (
    <div data-testid={`today-item-${it.planId}`} data-state={it.state}
      style={{ display: 'flex', flexDirection: 'column', gap: 10, padding: 16, borderRadius: 16, border: `1px solid ${focus ? C.green : C.border}`, background: done ? C.tint : C.white }}>
      <div style={{ display: 'flex', gap: 12, alignItems: 'flex-start' }}>
        <span aria-hidden="true" style={{ width: 40, height: 40, borderRadius: 20, background: C.tint2, display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
          <Icon name={done ? 'check' : icon} size={20} color={C.dark} />
        </span>
        <div style={{ flexGrow: 1, minWidth: 0, display: 'flex', flexDirection: 'column', gap: 4 }}>
          <div style={{ fontSize: 13, color: C.muted }}>{it.time}</div>
          <div style={{ fontSize: 16, fontWeight: 600, lineHeight: 1.4 }}>{it.message || it.title}</div>
          {it.lines.map((l) => <div key={l} style={{ fontSize: 15, lineHeight: 1.4, color: C.text }}>{l.replace(/^•\s*/, '')}</div>)}
          <div style={{ fontSize: 13, color: C.muted }}>{it.source ? `${it.source[0].toUpperCase()}${it.source.slice(1)}` : ''}</div>
          {STATE_LINE[it.state] ? <div role="status" style={{ fontSize: 14, fontWeight: 600, color: C.dark }}>{STATE_LINE[it.state]}</div> : null}
          {it.state === 'coming' ? <div style={{ fontSize: 13, color: C.muted }}>I will remind you at {it.time}.</div> : null}
        </div>
      </div>
      {canAnswer ? (
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          {it.chips.map((label, i) => (
            <button key={OUTCOME[i]} type="button" disabled={busy} data-testid={`today-${OUTCOME[i]}-${it.planId}`} onClick={() => onAnswer(it, OUTCOME[i])}
              style={{ minHeight: 44, padding: '0 16px', borderRadius: 22, fontFamily: 'inherit', fontSize: 15, fontWeight: 600,
                border: `1px solid ${i === 0 ? C.primary : C.border}`, background: i === 0 ? C.primary : C.white, color: i === 0 ? C.white : C.dark }}>
              {label}
            </button>
          ))}
        </div>
      ) : null}
    </div>
  );
}

export default function Today() {
  const [params] = useSearchParams();
  const focus = params.get('n');
  const res = useResource('/api/today', { live: ['nudge.sent', 'rx.ready', 'report.added'], poll: 60000 });
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState(null);
  const data = res.data;

  useEffect(() => { document.title = 'Today · Aarogya'; }, []);

  const onAnswer = async (it, outcome) => {
    setBusy(true); setErr(null);
    try { res.setData(await api.post(`/api/nudges/${it.sentId}/outcome`, { outcome })); }
    catch (e) { setErr(e.message); }
    finally { setBusy(false); }
  };

  const items = data?.items || [];
  return (
    <Screen testid="today-screen">
      <TopBar back="/" title="Today" sub="From what Aarogya knows about you" />
      {res.loading && !data ? <div style={T.body}>Loading…</div> : null}
      {err ? <div role="alert" style={{ color: C.dangerText, fontSize: 14 }}>{err}</div> : null}
      {data && !data.on ? (
        <div style={{ ...T.body, padding: 16, borderRadius: 16, background: C.tint }}>Reminders from Aarogya's memory are not switched on here.</div>
      ) : null}
      {data?.on && !items.length ? (
        <div data-testid="today-empty" style={{ display: 'flex', flexDirection: 'column', gap: 8, padding: 16, borderRadius: 16, background: C.tint }}>
          <div style={{ fontSize: 16, fontWeight: 600 }}>Nothing for today yet</div>
          <div style={T.body}>After a doctor signs your prescription, or you add a photo of one, your medicine times show here. What the doctor advises (water, a walk, a test) shows here too.</div>
        </div>
      ) : null}
      {items.map((it) => <Item key={it.planId} it={it} focus={!!focus && it.sentId === focus} onAnswer={onAnswer} busy={busy} />)}
      {data?.history?.length ? (
        <details style={{ fontSize: 14, color: C.muted }}>
          <summary style={{ minHeight: 44, display: 'flex', alignItems: 'center', fontWeight: 600, color: C.dark }}>Earlier days</summary>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            {data.history.map((h) => (
              <div key={h.at} style={{ display: 'flex', justifyContent: 'space-between', gap: 12 }}>
                <span>{h.title}</span><span>{h.outcome === 'done' ? 'Done' : h.outcome === 'later' ? 'Later' : h.outcome === 'not_today' ? 'Not that day' : 'No answer'}</span>
              </div>
            ))}
          </div>
        </details>
      ) : null}
      <Spacer />
      <SecondaryButton to="/memory" testid="today-memory">See what Aarogya knows about me</SecondaryButton>
    </Screen>
  );
}
