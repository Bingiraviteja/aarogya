// My health record (/memory): what Aarogya remembers about this person, read straight from its memory: the same
// record a doctor is shown before a consultation. Each line says where it came from. Read-only: it changes when
// the person talks to Aarogya, a doctor signs a prescription, or a prescription photo is added.
import React, { useEffect } from 'react';
import { useResource } from '../../api.js';
import { C, Screen, TopBar, Spacer, PrimaryButton, SecondaryButton, T } from '../../ui/index.js';

/** The record arrives as plain text with "# title", "## section" and "- line". */
function parse(text = '') {
  const out = { title: '', intro: [], sections: [] };
  let cur = null;
  for (const raw of text.split('\n')) {
    const line = raw.trim();
    if (!line) continue;
    if (line.startsWith('## ')) { cur = { title: line.slice(3), lines: [] }; out.sections.push(cur); }
    else if (line.startsWith('# ')) out.title = line.slice(2).replace(/^Patient record:\s*/, '');
    else if (line.startsWith('- ')) (cur ? cur.lines : out.intro).push(line.slice(2));
    else if (cur) cur.lines.push(line);
    else out.intro.push(line);
  }
  return out;
}

function List({ title, lines, testid }) {
  if (!lines?.length) return null;
  return (
    <section data-testid={testid} style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
      <h2 style={{ ...T.h2, color: C.dark }}>{title}</h2>
      {lines.map((l, i) => {
        const m = /^(.*?)(\s*\(([^()]*)\))?$/.exec(l); // "fact (where it came from)"
        return (
          <div key={i} style={{ padding: '10px 0', borderBottom: `1px solid ${C.border}` }}>
            <div style={{ fontSize: 15, lineHeight: 1.5 }}>{m && m[3] ? m[1] : l}</div>
            {m && m[3] ? <div style={{ fontSize: 13, lineHeight: 1.4, color: C.muted }}>{m[3]}</div> : null}
          </div>
        );
      })}
    </section>
  );
}

export default function Memory() {
  const res = useResource('/api/memory', { live: ['rx.ready', 'report.added', 'nudge.sent'] });
  useEffect(() => { document.title = 'My health record · Aarogya'; }, []);
  const d = res.data;
  const rec = d?.on ? parse(d.record) : null;
  return (
    <Screen testid="memory-screen">
      <TopBar back title="My health record" sub="What Aarogya remembers about you" />
      {res.loading && !d ? <div style={T.body}>Loading…</div> : null}
      {d && !d.on ? <div style={{ ...T.body, padding: 16, borderRadius: 16, background: C.tint }}>Aarogya's memory is not switched on here.</div> : null}
      {rec ? (
        <>
          <div style={{ padding: 16, borderRadius: 16, background: C.tint, display: 'flex', flexDirection: 'column', gap: 4 }}>
            <div style={{ fontSize: 18, fontWeight: 600 }}>{rec.title}</div>
            {rec.intro.slice(0, 1).map((l) => <div key={l} style={{ fontSize: 15, color: C.text }}>{l}</div>)}
            <div style={{ fontSize: 13, lineHeight: 1.5, color: C.muted }}>Kept from your conversations with Aarogya, your doctors' prescriptions and the reports you add. Each line says where it came from.</div>
          </div>
          <List title="Coming up" lines={d.upcoming} testid="memory-upcoming" />
          <List title="Still open" lines={d.open} testid="memory-open" />
          {rec.sections.map((s) => <List key={s.title} title={s.title} lines={s.lines} testid={`memory-${s.title.toLowerCase().replace(/[^a-z]+/g, '-')}`} />)}
        </>
      ) : null}
      <Spacer />
      <div style={{ fontSize: 13, lineHeight: 1.5, color: C.muted, textAlign: 'center' }}>Something wrong here? Tell Aarogya when you talk next. What a doctor says in a consultation corrects it too.</div>
      <PrimaryButton to="/talk" testid="memory-talk">Talk to Aarogya</PrimaryButton>
      <SecondaryButton to="/reports/add?back=/memory" testid="memory-add">Add a prescription or report</SecondaryButton>
    </Screen>
  );
}
