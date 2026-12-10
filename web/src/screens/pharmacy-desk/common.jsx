// Shared bits for the pharmacy + desk + room screens (owned by pharmacy-desk).
import React from 'react';
import { useParams } from 'react-router-dom';
import { C, DoneMark, Loading, ErrorBox, Screen, TopBar, rupees } from '../../ui/index.js';
import { useResource } from '../../api.js';

/** The order on /o/:oid, live on order.updated. */
export function useOrder() {
  const { oid } = useParams();
  const r = useResource(oid ? `/api/orders/${oid}` : null, { live: ['order.updated'] });
  return { oid, ...r };
}

/** Loading / error frame used while a resource loads. */
export function LoadFrame({ title = 'Buy medicines', back, error, onRetry, bg }) {
  return (
    <Screen bg={bg}>
      {title ? <TopBar back={back} title={title} /> : null}
      {error ? <ErrorBox error={error} onRetry={onRetry} /> : <Loading />}
    </Screen>
  );
}

const DOTS_CSS = '.pd-dot{display:inline-block;width:6px;height:6px;border-radius:3px;background:#0B6B2B;animation:pddot 1.2s ease-in-out infinite}'
  + '@keyframes pddot{0%,100%{opacity:.25}50%{opacity:1}}@media (prefers-reduced-motion: reduce){.pd-dot{animation:none}}'
  + '.pd-pop{animation:pdpop .5s ease-out both}@keyframes pdpop{0%{transform:scale(.6);opacity:0}70%{transform:scale(1.06);opacity:1}100%{transform:scale(1)}}'
  + '@media (prefers-reduced-motion: reduce){.pd-pop{animation:none}}'
  + '.pd-bar{width:4px;height:20px;border-radius:2px;background:#0B9E3A;animation:pdlisten 1s ease-in-out infinite}'
  + '@keyframes pdlisten{0%,100%{transform:scaleY(.25)}50%{transform:scaleY(1)}}@media (prefers-reduced-motion: reduce){.pd-bar{animation:none}}'
  + '.pd-rec{animation:pdrec 1.4s ease-in-out infinite}@keyframes pdrec{0%,100%{opacity:1}50%{opacity:.35}}@media (prefers-reduced-motion: reduce){.pd-rec{animation:none}}';

export function FlowStyles() {
  return <style>{DOTS_CSS}</style>;
}

/** One step row: state 'done' (green tick) | 'now' (three dots) | 'next' (empty ring). */
export function Step({ state, title, sub, testid }) {
  let mark;
  if (state === 'done') mark = <DoneMark size={24} />;
  else if (state === 'now') {
    mark = (
      <span style={{ width: 24, height: 24, display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
        <span aria-hidden="true" style={{ display: 'flex', gap: 4 }}>
          {[0, 0.2, 0.4].map((d) => <span key={d} className="pd-dot" style={{ animationDelay: `${d}s` }} />)}
        </span>
      </span>
    );
  } else {
    mark = <span aria-hidden="true" style={{ width: 20, height: 20, margin: 2, borderRadius: 12, border: '2px solid #A9CDB6', boxSizing: 'border-box', flexShrink: 0 }} />;
  }
  return (
    <div data-testid={testid} data-state={state} style={{ display: 'flex', alignItems: 'flex-start', gap: 12 }}>
      {mark}
      <div style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
        <div style={{ fontSize: 15, fontWeight: 600 }}>{title}</div>
        {sub ? <div style={{ fontSize: 14, color: C.muted }}>{sub}</div> : null}
      </div>
    </div>
  );
}

export function StepCard({ children, testid }) {
  return (
    <div data-testid={testid} style={{ display: 'flex', flexDirection: 'column', gap: 14, padding: 16, borderRadius: 16, background: C.tint }}>
      {children}
    </div>
  );
}

/** "600 m away" / "1.4 km away" */
export function distanceLabel(m) {
  const n = Number(m) || 0;
  if (n < 1000) return `${n} m away`;
  return `${(n / 1000).toFixed(1).replace(/\.0$/, '')} km away`;
}

/** "Madhapur, Hyderabad" from an order address. */
export function placeLabel(a) {
  if (!a) return '';
  return a.label || [a.area].filter(Boolean).join(', ');
}

/** "Your location, Madhapur" or "2-48, 1st floor, Madhapur". */
export function deliverToLabel(a) {
  if (!a) return '';
  const area = a.area || (a.label || '').split(',')[0];
  if (a.house) return [a.house, a.landmark, area].filter(Boolean).join(', ');
  if (a.fromLocation) return `Your location${area ? `, ${area}` : ''}`;
  return placeLabel(a);
}

/** "both medicines" / "the medicine" / "all 3 medicines" */
export function medsWord(n) {
  if (n === 1) return 'the medicine';
  if (n === 2) return 'both medicines';
  return `all ${n} medicines`;
}

export function itemLine(i, { short = false } = {}) {
  return short ? `${i.name} · ${i.qty}` : `${i.name} · ${i.qty} tablet${i.qty === 1 ? '' : 's'}`;
}

export const money = rupees;

/** Statuses in which the patient may still cancel (before it is packed and leaves the store). */
export const CANCELLABLE = ['finding', 'options', 'quoted', 'placed', 'checked'];

/** Short store name for the nurse ("Sri Sai Medicals" → "Sri Sai"). */
export function shortStore(name = '') {
  return String(name).replace(/\s+(Medicals?|Pharmacy|Chemists?|Medical Store)$/i, '').trim() || name;
}
