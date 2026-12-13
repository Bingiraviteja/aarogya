// Placed (/o/:oid/placed): order placed, cash on delivery. Track, call the store, cancel (until packed).
import React from 'react';
import { Link } from 'react-router-dom';
import { Screen, PrimaryButton, SecondaryButton, Icon, C } from '../../ui/index.js';
import { useOrder, LoadFrame, FlowStyles, deliverToLabel, itemLine, money, CANCELLABLE } from './common.jsx';

export default function Placed() {
  const { oid, data: o, error, refetch } = useOrder();
  if (!o) return <LoadFrame title={null} error={error} onRetry={refetch} />;

  const cancelled = o.status === 'cancelled';
  const canCancel = CANCELLABLE.includes(o.status);
  const half = { flex: 1, height: 52, fontSize: 16 };

  return (
    <Screen testid="screen-placed">
      <FlowStyles />
      <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 10, paddingTop: 32, textAlign: 'center' }}>
        <div className="pd-pop" aria-hidden="true" style={{ width: 112, height: 112, borderRadius: 56, background: cancelled ? C.dangerTint : C.tint2, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
          <div style={{ width: 80, height: 80, borderRadius: 40, background: cancelled ? C.danger : C.green, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
            <svg width="40" height="40" viewBox="0 0 24 24" fill="none" stroke="#FFFFFF" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round">
              {cancelled ? <path d="M6 6l12 12M18 6L6 18" /> : <path d="M5 12l5 5 9-10" />}
            </svg>
          </div>
        </div>
        <h1 style={{ margin: 0, fontSize: 26, fontWeight: 600, lineHeight: 1.3, color: C.text }}>{cancelled ? 'Order cancelled' : 'Order placed'}</h1>
        <div style={{ fontSize: 16, lineHeight: 1.5, color: C.muted }}>
          {cancelled ? 'Nothing to pay. The store will not send it.' : o.status === 'delivered' ? `Delivered. You paid ${money(o.total)} in cash.` : `Keep ${money(o.total)} in cash ready for delivery.`}
        </div>
      </div>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 12, padding: 16, border: `1px solid ${C.border}`, borderRadius: 16, background: C.white }}>
        <div data-testid="placed-facts" style={{ display: 'grid', gridTemplateColumns: '104px 1fr', gap: '8px 12px', fontSize: 15, lineHeight: 1.5 }}>
          <div style={{ color: C.muted }}>Arrives in</div><div style={{ fontWeight: 600 }}>{o.eta}</div>
          <div style={{ color: C.muted }}>From</div><div>{o.store?.name}</div>
          <div style={{ color: C.muted }}>Deliver to</div><div>{deliverToLabel(o.address)}</div>
          <div style={{ color: C.muted }}>Medicines</div><div>{(o.items || []).map((i) => <div key={i.name}>{itemLine(i, { short: true })}</div>)}</div>
          <div style={{ color: C.muted }}>Payment</div><div>Cash on delivery · {money(o.total)}</div>
        </div>
      </div>
      <Link to={`/o/${oid}`} data-testid="placed-track" style={{ display: 'flex', alignItems: 'center', gap: 12, padding: '12px 16px', minHeight: 48, boxSizing: 'border-box', borderRadius: 12, background: C.tint, color: C.text, textDecoration: 'none' }}>
        <Icon name="bell" size={22} color={C.green} />
        <div style={{ flexGrow: 1, fontSize: 15, lineHeight: 1.5 }}>{cancelled ? 'See what happened to the order.' : 'I will tell you when it is on the way.'}</div>
        <span style={{ fontSize: 15, fontWeight: 600, color: C.dark, textDecoration: 'underline' }}>Track</span>
      </Link>
      <div style={{ flexGrow: 1 }} />
      <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
        <PrimaryButton to="/" testid="placed-home">Back to home</PrimaryButton>
        <div style={{ display: 'flex', gap: 12 }}>
          <SecondaryButton href={o.store?.phone ? `tel:${o.store.phone}` : undefined} disabled={!o.store?.phone} style={half} testid="placed-call">Call the store</SecondaryButton>
          {canCancel ? <SecondaryButton tone="muted" to={`/o/${oid}/cancel`} replace style={half} testid="placed-cancel">Cancel order</SecondaryButton> : null}
        </div>
      </div>
    </Screen>
  );
}
