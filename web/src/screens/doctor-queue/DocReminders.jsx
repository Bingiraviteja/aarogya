// DocReminders (wireframe DocReminders): the doctor's follow-ups and agreed callback times. Open and call / Move.
import React from 'react';
import { Screen, TopBar, Spacer, SecondaryButton, Loading, ErrorBox, C } from '../../ui/index.js';
import { useResource } from '../../api.js';
import { InfoStrip, note } from './common.jsx';

const LIVE = ['doctor.queue', 'consult.updated', 'time.suggested'];

function Item({ x, i }) {
  return (
    <div data-testid={`docreminders-item-${i}`} style={{ display: 'flex', flexDirection: 'column', gap: 10, padding: 14, border: `1px solid ${C.border}`, borderRadius: 16 }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
        <div style={{ width: 80, fontSize: 18, fontWeight: 600, fontVariantNumeric: 'tabular-nums', flexShrink: 0 }}>
          {x.time}
          {!x.today ? <div style={{ fontSize: 12, fontWeight: 400, color: C.muted }}>{x.label.split(',')[0]}</div> : null}
        </div>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 2, minWidth: 0 }}>
          <div style={{ fontSize: 16, fontWeight: 600 }}>{x.title}</div>
          <div style={{ fontSize: 14, color: C.muted }}>{x.sub}</div>
        </div>
      </div>
      <div style={{ display: 'flex', gap: 12 }}>
        <SecondaryButton to={`/doctor/c/${x.consultId}`} icon="phone" testid={`docreminders-open-${i}`}
          style={{ height: 48, flex: 1, borderColor: C.green, background: C.tint, color: C.dark }}>Open and call</SecondaryButton>
        <SecondaryButton to={`/doctor/c/${x.consultId}/suggest?reminder=${encodeURIComponent(x.id)}`} tone="muted" testid={`docreminders-move-${i}`}
          style={{ height: 48, flex: 1 }}>Move</SecondaryButton>
      </div>
    </div>
  );
}

export default function DocReminders() {
  const { data, error, refetch } = useResource('/api/doctor/agenda', { live: LIVE, poll: 60000 });
  const list = data?.reminders || [];
  const todayCount = data?.todayCount || 0;
  const later = list.length - todayCount;
  const sub = data ? [`${todayCount || 'None'} for today`, later ? `${later} later` : null].filter(Boolean).join(' · ') : ' ';
  return (
    <Screen gap={12} testid="docreminders">
      <TopBar back="/doctor" title="Reminders" sub={sub} />
      {error && !data ? <ErrorBox error={error} onRetry={refetch} /> : null}
      {!data && !error ? <Loading /> : null}
      {list.map((x, i) => <Item key={x.id} x={x} i={i} />)}
      {data && !list.length ? (
        <div data-testid="docreminders-empty" style={{ padding: '24px 0', textAlign: 'center', fontSize: 15, color: C.muted }}>No reminders right now.</div>
      ) : null}
      {data ? <InfoStrip icon="bell">I ring you 5 minutes before each one.</InfoStrip> : null}
      <Spacer />
      <div style={note}>Set a reminder from the prescription screen after any consultation.</div>
    </Screen>
  );
}
