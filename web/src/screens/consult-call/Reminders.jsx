// Reminders (wireframe Reminders.dc.html): medicine reminder times for a prescription. Change a time, turn them
// off, buy the medicines. Local notifications fire while the app is open; the server sends push at the times.
import React, { useEffect, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { api, useResource, enablePush } from '../../api.js';
import { C, Screen, TopBar, Spacer, NurseSays, Icon, PrimaryButton, SecondaryButton, Loading, ErrorBox, Toast, hhmmLabel, formatDate } from '../../ui/index.js';
import { useLocalReminders } from './parts.jsx';

function SlotRow({ slot, index, onSave }) {
  const [editing, setEditing] = useState(false);
  const [value, setValue] = useState(slot.time);
  const [saving, setSaving] = useState(false);
  useEffect(() => { setValue(slot.time); }, [slot.time]);
  const save = async () => {
    setSaving(true);
    try { await onSave(index, value); setEditing(false); } finally { setSaving(false); }
  };
  return (
    <div data-testid={`reminder-slot-${index}`} style={{ display: 'flex', flexDirection: 'column', gap: 10, padding: 14, border: `1px solid ${C.border}`, borderRadius: 14 }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
        <div data-testid={`reminder-time-${index}`} style={{ width: 84, fontSize: 18, fontWeight: 600, fontVariantNumeric: 'tabular-nums', flexShrink: 0 }}>{hhmmLabel(slot.time)}</div>
        <div style={{ flexGrow: 1, minWidth: 0, display: 'flex', flexDirection: 'column', gap: 2 }}>
          <div style={{ fontSize: 15, fontWeight: 600 }}>{(slot.items || []).join(' and ')}</div>
          <div style={{ fontSize: 14, color: C.muted }}>{slot.food}</div>
        </div>
        {!editing ? (
          <button type="button" onClick={() => setEditing(true)} data-testid={`reminder-change-${index}`} aria-label={`Change the ${hhmmLabel(slot.time)} reminder`}
            style={{ height: 44, padding: '0 4px', border: 0, background: 'transparent', fontFamily: 'inherit', fontSize: 15, fontWeight: 600, color: C.dark, textDecoration: 'underline' }}>
            Change
          </button>
        ) : null}
      </div>
      {editing ? (
        <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
          <label style={{ flexGrow: 1, display: 'flex', flexDirection: 'column', gap: 4, fontSize: 13, color: C.muted }}>
            New time
            <input type="time" value={value} onChange={(e) => setValue(e.target.value)} data-testid={`reminder-input-${index}`} autoFocus
              style={{ height: 48, padding: '0 12px', border: `1px solid ${C.input}`, borderRadius: 12, fontFamily: 'inherit', fontSize: 17, color: C.text }} />
          </label>
          <button type="button" onClick={save} disabled={saving || !value} data-testid={`reminder-save-${index}`}
            style={{ alignSelf: 'flex-end', height: 48, padding: '0 16px', borderRadius: 12, border: 0, background: C.primary, color: '#FFFFFF', fontFamily: 'inherit', fontSize: 16, fontWeight: 600 }}>
            Save
          </button>
          <button type="button" onClick={() => { setValue(slot.time); setEditing(false); }} aria-label="Cancel change"
            style={{ alignSelf: 'flex-end', width: 48, height: 48, borderRadius: 12, border: `1px solid ${C.border}`, background: '#FFFFFF', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 0 }}>
            <Icon name="close" size={18} color={C.muted} />
          </button>
        </div>
      ) : null}
    </div>
  );
}

export default function Reminders() {
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const cidParam = params.get('cid');
  const res = useResource('/api/reminders');
  const [doc, setDoc] = useState(null);
  const [busy, setBusy] = useState(null);
  const [error, setError] = useState(null);
  const [toast, setToast] = useState(null);

  const list = res.data?.reminders || [];
  const found = cidParam ? list.find((r) => r.consultId === cidParam) : list.filter((r) => r.on).slice(-1)[0] || list.slice(-1)[0];
  useEffect(() => { setDoc(found || null); }, [found?.id, found?.on, JSON.stringify(found?.slots)]); // eslint-disable-line react-hooks/exhaustive-deps
  useLocalReminders(doc);
  const cid = cidParam || doc?.consultId;
  const back = cid ? `/c/${cid}` : '/';

  const saveTime = async (i, time) => {
    setError(null);
    const slots = doc.slots.map((s, j) => (j === i ? { ...s, time } : s));
    try {
      const updated = await api.put(`/api/reminders/${doc.id}`, { slots });
      setDoc({ ...doc, ...updated });
      setToast({ title: 'Reminder changed', sub: `${hhmmLabel(time)} · ${(slots[i].items || []).join(' and ')}` });
    } catch (e) {
      setError(e.message);
      throw e;
    }
  };

  const setOn = async (on) => {
    setBusy(on ? 'on' : 'off');
    setError(null);
    try {
      await api.post(`/api/consults/${cid}/reminders`, { on });
      if (!on) { navigate(back); return; }
      enablePush('patient');
      await res.refetch();
    } catch (e) {
      setError(e.message);
    }
    setBusy(null);
  };

  return (
    <Screen gap={12} testid="reminders-screen">
      <Toast show={!!toast} title={toast?.title} sub={toast?.sub} onHide={() => setToast(null)} />
      <TopBar back={back} title="Medicine reminders" />
      <NurseSays k="Reminders.remind" />
      {res.loading && !res.data ? <Loading /> : null}
      {res.error ? <ErrorBox error={res.error} onRetry={res.refetch} /> : null}
      {res.data && !doc ? (
        <div data-testid="reminders-empty" style={{ display: 'flex', alignItems: 'center', gap: 12, padding: '12px 16px', borderRadius: 12, background: C.tint }}>
          <Icon name="bell" size={22} color={C.green} />
          <div style={{ flexGrow: 1, fontSize: 15, lineHeight: 1.4 }}>No reminders yet. Set them from your prescription.</div>
        </div>
      ) : null}
      {doc ? (
        <>
          {!doc.on ? (
            <div data-testid="reminders-off" role="status" style={{ padding: '10px 14px', borderRadius: 12, background: C.dangerTint, color: C.dangerText, fontSize: 14, fontWeight: 600 }}>Reminders are off</div>
          ) : null}
          <div style={{ display: 'flex', flexDirection: 'column', gap: 12, opacity: doc.on ? 1 : 0.6 }}>
            {(doc.slots || []).map((s, i) => <SlotRow key={`${i}-${s.time}`} slot={s} index={i} onSave={saveTime} />)}
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 12, padding: '12px 16px', borderRadius: 12, background: C.tint }}>
            <Icon name="clock" size={22} color={C.green} />
            <div data-testid="reminders-until" style={{ flexGrow: 1, fontSize: 15, lineHeight: 1.4 }}>For {doc.days} day{doc.days === 1 ? '' : 's'}, until {formatDate(doc.until)}</div>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 12, padding: '12px 16px', borderRadius: 12, background: C.tint }}>
            <Icon name="bell" size={22} color={C.green} />
            <div style={{ flexGrow: 1, fontSize: 15, lineHeight: 1.4 }}>I will ring your phone and say which medicine to take.</div>
          </div>
        </>
      ) : null}
      {error ? <div role="alert" style={{ fontSize: 14, color: C.dangerText }}>{error}</div> : null}
      <Spacer />
      <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
        {cid ? <PrimaryButton icon="cart" to={`/buy/location?cid=${cid}`} testid="reminders-buy">Buy these medicines</PrimaryButton> : null}
        {doc && doc.on ? <SecondaryButton tone="muted" onClick={() => setOn(false)} loading={busy === 'off'} testid="reminders-off-button">Turn off reminders</SecondaryButton> : null}
        {cid && (!doc || !doc.on) ? <SecondaryButton icon="bell" onClick={() => setOn(true)} loading={busy === 'on'} testid="reminders-on-button">Turn on reminders</SecondaryButton> : null}
      </div>
    </Screen>
  );
}
