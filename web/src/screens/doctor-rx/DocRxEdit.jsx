// DocRxEdit (/doctor/c/:cid/rx/:idx[?back=]; idx "new" adds): one medicine. Chips as in the prototype: amount (single),
// times (multi), food (single), days (single + custom). Save / Remove write the prescription and go back.
import React, { useEffect, useState } from 'react';
import { Navigate, useParams } from 'react-router-dom';
import { C, Screen, Spacer, PrimaryButton, SecondaryButton, ErrorBox, inputStyle } from '../../ui/index.js';
import { api, useResource } from '../../api.js';
import { Gate, Header, firstName, isVisit, labelStyle, pdfPath, useBack, useLeave } from './common.jsx';

const AMOUNTS = ['Half tablet', '1 tablet', '2 tablets'];
const TIMES = [['morning', 'Morning'], ['afternoon', 'Afternoon'], ['night', 'Night']];
const FOODS = [['before', 'Before food'], ['after', 'After food'], ['any', 'Any time']];
const DAYS = [1, 3, 5, 7];
const DEFAULT = { name: '', strength: '', amount: '1 tablet', times: ['morning', 'afternoon', 'night'], food: 'after', days: 3 };

/** "Paracetamol 650 mg" → {name:'Paracetamol', strength:'650 mg'} */
export function splitName(s) {
  const t = String(s || '').trim().replace(/\s+/g, ' ');
  const m = /^(.*?)\s+(\d[\d.,/]*\s*(?:mg|mcg|µg|g|ml|iu|units?|%)(?:\s*\/\s*\d*\s*(?:ml|mg|g))?)$/i.exec(t);
  if (m && m[1]) return { name: m[1].trim(), strength: m[2].replace(/(\d)(mg|mcg|g|ml|iu)/i, '$1 $2') };
  return { name: t, strength: '' };
}

function Chip({ on, onClick, children, testid }) {
  return (
    <button type="button" aria-pressed={on} onClick={onClick} data-testid={testid}
      style={{ height: 44, padding: '0 12px', borderRadius: 22, border: `2px solid ${on ? C.green : C.border}`, background: on ? C.tint : C.white,
        fontFamily: 'inherit', fontSize: 15, fontWeight: 600, color: C.text }}>
      {children}
    </button>
  );
}

function Group({ label, children }) {
  return (
    <div role="group" aria-label={label} style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
      <div style={labelStyle}>{label}</div>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>{children}</div>
    </div>
  );
}

export default function DocRxEdit() {
  const { cid, idx } = useParams();
  // Live: a send from elsewhere moves this form to the PDF. The form itself is filled once, so a refetch never
  // overwrites what the doctor is typing.
  const { data: c, error, refetch } = useResource(`/api/consults/${cid}`, { live: ['consult.updated'] });
  const isNew = idx === 'new';
  const n = isNew ? -1 : Number(idx);
  const back = useBack(c && isVisit(c) ? (c.status === 'in_room' ? `/doctor/room/${cid}/live` : `/doctor/room/${cid}/pdf`) : `/doctor/c/${cid}/rx`);
  const leave = useLeave(back);
  const [item, setItem] = useState(null);
  const [nameText, setNameText] = useState('');
  const [customDays, setCustomDays] = useState(false);
  const [busy, setBusy] = useState(null);
  const [err, setErr] = useState(null);

  const items = c?.rx?.items || [];
  const missing = c && !isNew && !(n >= 0 && n < items.length);

  useEffect(() => {
    if (!c || item) return;
    const base = isNew ? DEFAULT : items[n];
    if (!base) return;
    const it = { ...DEFAULT, ...base, times: [...(base.times || [])] };
    setItem(it);
    setNameText([it.name, it.strength].filter(Boolean).join(' '));
    setCustomDays(!!it.days && !DAYS.includes(Number(it.days)));
  }, [c, item, isNew, n, items]);

  if (!c) return <Gate c={c} error={error} refetch={refetch} back={back} />;
  // Already sent: nothing can change any more, show what was sent.
  if (c.status === 'sent') return <Navigate to={pdfPath(c, cid)} replace />;

  const title = isNew ? `Medicine ${items.length + 1}` : `Medicine ${n + 1}`;
  const sub = `Prescription for ${firstName(c.patient)}`;

  if (missing) {
    return (
      <Screen testid="docrxedit">
        <Header back={back} onBack={leave} title="Medicine not found" sub={sub} />
        <div style={{ fontSize: 16, color: C.muted }}>This medicine is no longer on the prescription.</div>
        <Spacer />
        <PrimaryButton onClick={leave} testid="docrxedit-back">Back to the prescription</PrimaryButton>
      </Screen>
    );
  }
  if (!item) return <Gate c={null} back={back} />;

  const set = (patch) => setItem((it) => ({ ...it, ...patch }));
  const toggleTime = (t) => set({ times: item.times.includes(t) ? item.times.filter((x) => x !== t) : TIMES.map(([k]) => k).filter((k) => k === t || item.times.includes(k)) });
  const amounts = AMOUNTS.includes(item.amount) || !item.amount ? AMOUNTS : [...AMOUNTS, item.amount];

  const write = async (nextItems, which) => {
    setBusy(which);
    setErr(null);
    try {
      await api.put(`/api/doctor/consults/${cid}/rx`, { items: nextItems, noMedicines: false });
      leave();
    } catch (e) {
      setErr(e);
      setBusy(null);
      refetch();
    }
  };

  const save = () => {
    const { name, strength } = splitName(nameText);
    if (!name) { setErr(new Error('Write the medicine name.')); return; }
    if (!item.times.length) { setErr(new Error('Pick when to take it.')); return; }
    const days = Number(item.days);
    if (!days || days < 1 || days > 365) { setErr(new Error('Say for how many days.')); return; }
    // voiceIndex ties this line to the medicine Aarogya heard on the call, so memory records the doctor's edit as a
    // change to that medicine (not as one removed and another added). Saving it is the doctor confirming it.
    const heard = !isNew && items[n] && items[n].voiceIndex != null ? { voiceIndex: items[n].voiceIndex, note: items[n].note || '' } : {};
    const clean = { ...heard, name, strength, amount: item.amount, times: item.times, food: item.food, days };
    const next = isNew ? [...items, clean] : items.map((x, i) => (i === n ? clean : x));
    write(next, 'save');
  };
  const remove = () => write(items.filter((_, i) => i !== n), 'remove');

  return (
    <Screen testid="docrxedit" gap={14}>
      <Header back={back} onBack={leave} title={title} sub={sub} />
      <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
        <label htmlFor="rx-name" style={labelStyle}>Medicine and strength</label>
        <input id="rx-name" type="text" data-testid="docrxedit-name" value={nameText} onChange={(e) => setNameText(e.target.value)}
          placeholder="For example: Paracetamol 650 mg" autoComplete="off" style={inputStyle} />
      </div>
      <Group label="Each time">
        {amounts.map((a, i) => <Chip key={a} on={item.amount === a} onClick={() => set({ amount: a })} testid={`docrxedit-amount-${i}`}>{a}</Chip>)}
      </Group>
      <Group label="When">
        {TIMES.map(([k, l], i) => <Chip key={k} on={item.times.includes(k)} onClick={() => toggleTime(k)} testid={`docrxedit-time-${i}`}>{l}</Chip>)}
      </Group>
      <Group label="Food">
        {FOODS.map(([k, l], i) => <Chip key={k} on={item.food === k} onClick={() => set({ food: k })} testid={`docrxedit-food-${i}`}>{l}</Chip>)}
      </Group>
      <Group label="For">
        {DAYS.map((d, i) => (
          <Chip key={d} on={!customDays && Number(item.days) === d} onClick={() => { setCustomDays(false); set({ days: d }); }} testid={`docrxedit-days-${i}`}>
            {d} day{d === 1 ? '' : 's'}
          </Chip>
        ))}
        <Chip on={customDays} onClick={() => { setCustomDays(true); if (DAYS.includes(Number(item.days))) set({ days: '' }); }} testid="docrxedit-days-other">Other</Chip>
        {customDays ? (
          <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 15, color: C.muted }}>
            <input type="number" inputMode="numeric" min={1} max={365} aria-label="Number of days" data-testid="docrxedit-days-custom" value={item.days ?? ''}
              onChange={(e) => set({ days: e.target.value === '' ? '' : Number(e.target.value) })}
              style={{ ...inputStyle, width: 88, height: 44, fontSize: 16 }} />
            days
          </label>
        ) : null}
      </Group>
      <Spacer />
      <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
        {err ? <ErrorBox error={err} /> : null}
        <PrimaryButton onClick={save} loading={busy === 'save'} disabled={!!busy} testid="docrxedit-save">Save medicine</PrimaryButton>
        {isNew ? null : (
          <SecondaryButton tone="danger" onClick={remove} loading={busy === 'remove'} disabled={!!busy} testid="docrxedit-remove">Remove this medicine</SecondaryButton>
        )}
      </div>
    </Screen>
  );
}
