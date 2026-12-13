// Pharmacy (/o/:oid/confirm): the store's quote, itemised from the prescription, cash on delivery → Placed.
import React, { useState } from 'react';
import { Link, Navigate, useNavigate } from 'react-router-dom';
import { Screen, TopBar, PrimaryButton, SecondaryButton, ErrorBox, DoneMark, Icon, C } from '../../ui/index.js';
import { api, useResource } from '../../api.js';
import { useOrder, LoadFrame, distanceLabel, placeLabel, deliverToLabel, medsWord, itemLine, money } from './common.jsx';

function Row({ title, sub }) {
  return (
    <div style={{ display: 'flex', alignItems: 'flex-start', gap: 12 }}>
      <DoneMark size={24} />
      <div style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
        <div style={{ fontSize: 15, fontWeight: 600 }}>{title}</div>
        <div style={{ fontSize: 14, color: C.muted }}>{sub}</div>
      </div>
    </div>
  );
}

export default function Pharmacy() {
  const navigate = useNavigate();
  const { oid, data: o, error, refetch } = useOrder();
  const { data: storesRes } = useResource('/api/stores');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState(null);

  if (!o) return <LoadFrame back={`/o/${oid}/finding`} error={error} onRetry={refetch} />;
  if (o.status === 'finding') return <Navigate to={`/o/${oid}/finding`} replace />;
  if (o.status === 'options') return <Navigate to={`/o/${oid}/stores`} replace />;
  if (o.status !== 'quoted' && o.status !== 'cancelled') return <Navigate to={`/o/${oid}`} replace />;

  const nearestId = [...(storesRes?.stores || [])].sort((a, b) => a.distanceM - b.distanceM)[0]?.id;
  const isNearest = !nearestId || nearestId === o.storeId;
  const all = o.allItems || [];
  const missing = o.missing || [];
  const a = o.address || {};
  const cancelled = o.status === 'cancelled';
  const back = o.options?.length ? `/o/${oid}/stores` : `/o/${oid}/finding`;
  const addrPath = `/buy/address?cid=${o.consultId}&oid=${oid}&back=${encodeURIComponent(`/o/${oid}/confirm`)}`;

  const place = async () => {
    setBusy(true);
    setErr(null);
    try {
      await api.post(`/api/orders/${oid}/place`);
      navigate(`/o/${oid}/placed`, { replace: true });
    } catch (e) {
      setErr(e);
      setBusy(false);
      refetch();
    }
  };

  return (
    <Screen testid="screen-pharmacy">
      <TopBar back={() => navigate(back, { replace: true })} title="Buy medicines" />
      <div style={{ display: 'flex', flexDirection: 'column', gap: 14, padding: 16, borderRadius: 16, background: C.tint }}>
        <Row title="Location found" sub={placeLabel(a)} />
        <Row title={isNearest ? 'Nearest medical store' : 'Medical store'} sub={`${o.store?.name} · ${distanceLabel(o.store?.distanceM)}`} />
        <Row title="I called the store" sub={missing.length ? `${missing.join(' and ')} is not in stock today` : `${medsWord(all.length).replace(/^./, (c) => c.toUpperCase())} ${all.length === 1 ? 'is' : 'are'} in stock`} />
      </div>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 12, padding: 16, border: `1px solid ${C.border}`, borderRadius: 16, background: C.white }}>
        <h2 style={{ margin: 0, fontSize: 16, fontWeight: 600, color: C.text }}>Your order</h2>
        <div data-testid="pharmacy-items" style={{ display: 'grid', gridTemplateColumns: '1fr auto', gap: '8px 12px', fontSize: 15, lineHeight: 1.5 }}>
          {(o.items || []).map((i) => (
            <React.Fragment key={i.name}>
              <div>{itemLine(i)}</div><div style={{ fontVariantNumeric: 'tabular-nums' }}>{money(i.price)}</div>
            </React.Fragment>
          ))}
          <div style={{ color: C.muted }}>Delivery</div><div style={{ fontVariantNumeric: 'tabular-nums', color: C.muted }}>{money(o.delivery)}</div>
        </div>
        <div style={{ height: 1, background: C.border }} />
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline' }}>
          <div style={{ fontSize: 16, fontWeight: 600 }}>Total · cash on delivery</div>
          <div data-testid="pharmacy-total" style={{ fontSize: 20, fontWeight: 600, fontVariantNumeric: 'tabular-nums' }}>{money(o.total)}</div>
        </div>
      </div>
      <div style={{ display: 'flex', alignItems: 'center', gap: 12, padding: '12px 16px', border: `1px solid ${C.border}`, borderRadius: 12 }}>
        <Icon name="clock" size={22} color={C.green} />
        <div style={{ flexGrow: 1, fontSize: 15 }}>Arrives in {o.eta}</div>
      </div>
      <Link to={addrPath} replace data-testid="pharmacy-address" style={{ display: 'flex', alignItems: 'center', gap: 12, minHeight: 64, boxSizing: 'border-box', padding: '10px 16px',
        border: `1px solid ${C.border}`, background: C.white, borderRadius: 12, color: C.text, textDecoration: 'none' }}>
        <Icon name="location" size={22} color={C.green} />
        <span style={{ flexGrow: 1, display: 'flex', flexDirection: 'column', gap: 2 }}>
          <span style={{ fontSize: 16, fontWeight: 600 }}>Deliver to {deliverToLabel(a).replace(/^Your location/, 'your location')}</span>
          <span style={{ fontSize: 14, color: C.muted }}>{a.house ? 'Change the address' : 'Add a house number or landmark'}</span>
        </span>
        <Icon name="chevron" size={20} />
      </Link>
      {err ? <ErrorBox error={err} /> : null}
      <div style={{ flexGrow: 1 }} />
      <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
        {cancelled ? (
          <>
            <div role="status" style={{ fontSize: 15, color: C.dangerText, textAlign: 'center' }}>This order was cancelled.</div>
            <SecondaryButton to={`/c/${o.consultId}`} testid="pharmacy-back">Back to my prescription</SecondaryButton>
          </>
        ) : (
          <PrimaryButton onClick={place} loading={busy} testid="pharmacy-place">Place order · Pay {money(o.total)} cash</PrimaryButton>
        )}
        <div style={{ fontSize: 13, lineHeight: 1.5, color: C.muted, textAlign: 'center' }}>The store checks your prescription before sending.</div>
      </div>
    </Screen>
  );
}
