// OrderTrack (/o/:oid): live delivery timeline (order.updated), call the store, reminders, cancel until packed.
import React from 'react';
import { Navigate } from 'react-router-dom';
import { Screen, TopBar, NurseSays, PrimaryButton, SecondaryButton, IconButton, Icon, formatTime, C } from '../../ui/index.js';
import { useOrder, LoadFrame, FlowStyles, Step, StepCard, money, CANCELLABLE } from './common.jsx';

const ORDER = ['placed', 'checked', 'packed', 'on_way', 'delivered'];

export default function OrderTrack() {
  const { oid, data: o, error, refetch } = useOrder();
  if (!o) return <LoadFrame title="Your medicines" back={`/o/${oid}/placed`} error={error} onRetry={refetch} />;
  if (o.status === 'finding') return <Navigate to={`/o/${oid}/finding`} replace />;
  if (o.status === 'options') return <Navigate to={`/o/${oid}/stores`} replace />;
  if (o.status === 'quoted') return <Navigate to={`/o/${oid}/confirm`} replace />;

  const cancelled = o.status === 'cancelled';
  const tl = o.timeline || {};
  const at = ORDER.indexOf(o.status);
  const state = (step) => {
    const i = ORDER.indexOf(step);
    if (cancelled) return tl[step] ? 'done' : 'next';
    if (i < at) return 'done';
    // "On the way" stays in progress until delivered; every other reached step is done and the next one is in progress.
    if (i === at) return step === 'on_way' ? 'now' : 'done';
    if (i === at + 1 && o.status !== 'on_way') return 'now';
    return 'next';
  };
  const doctor = o.consult?.doctor?.name;
  const nurseKey = cancelled ? 'OrderTrack.cancelled' : o.status === 'delivered' ? 'OrderTrack.delivered' : ['placed', 'checked'].includes(o.status) ? 'OrderTrack.placed' : 'OrderTrack.onWay';
  const canCancel = CANCELLABLE.includes(o.status);
  const tel = o.store?.phone ? `tel:${o.store.phone}` : undefined;

  return (
    <Screen testid="screen-ordertrack">
      <FlowStyles />
      <TopBar back={`/o/${oid}/placed`} title="Your medicines" sub={`${o.store?.name || 'Medical store'} · cash on delivery ${money(o.total)}`} />
      <NurseSays k={nurseKey} testid="ordertrack-nurse" />
      <StepCard testid="ordertrack-steps">
        <Step state={state('placed')} title="Order placed" sub={formatTime(tl.placed)} testid="track-placed" />
        <Step state={state('checked')} title="Store checked your prescription" sub={doctor ? `Signed by ${doctor}` : formatTime(tl.checked)} testid="track-checked" />
        <Step state={state('packed')} title="Packed and left the store" sub={tl.packed ? formatTime(tl.packed) : 'Next, after the check'} testid="track-packed" />
        <Step state={state('on_way')} title="On the way" sub={o.arriveBy ? `Arrives by ${formatTime(o.arriveBy)}` : `Arrives in ${o.eta}`} testid="track-on_way" />
        <Step state={state('delivered')} title="Delivered" sub={tl.delivered ? `${formatTime(tl.delivered)} · pay ${money(o.total)} in cash` : `Pay ${money(o.total)} in cash`} testid="track-delivered" />
        {cancelled ? <Step state="done" title="Cancelled" sub={`${formatTime(tl.cancelled)} · nothing to pay`} testid="track-cancelled" /> : null}
      </StepCard>
      {!cancelled ? (
        <div style={{ display: 'flex', alignItems: 'center', gap: 12, padding: '12px 16px', border: `1px solid ${C.border}`, borderRadius: 12 }}>
          <span aria-hidden="true" style={{ width: 44, height: 44, borderRadius: 22, background: C.tint2, display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
            <Icon name="user" size={22} />
          </span>
          <div style={{ flexGrow: 1, display: 'flex', flexDirection: 'column', gap: 2 }}>
            <div style={{ fontSize: 16, fontWeight: 600 }}>Delivery by the store</div>
            <div style={{ fontSize: 14, color: C.muted }}>They call you at the door</div>
          </div>
          <IconButton icon="phone" variant="tint" label="Call the delivery person" href={tel} disabled={!tel} iconSize={20} color={C.dark} testid="track-call" />
        </div>
      ) : null}
      <div style={{ flexGrow: 1 }} />
      <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
        {!cancelled ? (
          <PrimaryButton to={`/reminders?cid=${o.consultId}`} testid="track-reminders">
            <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="#FFFFFF" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M6 16v-5a6 6 0 0 1 12 0v5l2 2H4z" /><path d="M10 20a2 2 0 0 0 4 0" /></svg>
            Set medicine reminders
          </PrimaryButton>
        ) : null}
        <div style={{ display: 'flex', gap: 12 }}>
          <SecondaryButton to="/" style={{ flex: 1 }} testid="track-home">Back to home</SecondaryButton>
          {canCancel ? <SecondaryButton tone="muted" to={`/o/${oid}/cancel`} replace style={{ flex: 1 }} testid="track-cancel">Cancel order</SecondaryButton> : null}
          {!canCancel && !cancelled && o.status !== 'delivered' ? (
            <SecondaryButton tone="muted" disabled style={{ flex: 1 }} testid="track-cancel-off" aria-describedby="track-cancel-why">Cancel order</SecondaryButton>
          ) : null}
        </div>
        {!canCancel && !cancelled && o.status !== 'delivered' ? (
          <div id="track-cancel-why" data-testid="track-cancel-why" style={{ fontSize: 13, color: C.muted, textAlign: 'center' }}>
            It has left the store, so it cannot be cancelled now. Call the store if you need help.
          </div>
        ) : null}
      </div>
    </Screen>
  );
}
