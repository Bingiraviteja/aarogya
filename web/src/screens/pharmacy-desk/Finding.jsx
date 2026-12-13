// Finding (/o/:oid/finding): live steps while the pharmacy is called (order.updated) → Pharmacy, or StoreOptions
// when a medicine is missing.
import React, { useEffect, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { Screen, TopBar, NurseSays, PrimaryButton, SecondaryButton, ErrorBox, C } from '../../ui/index.js';
import { api, useResource } from '../../api.js';
import { orderLink } from '../../links.js';
import { useOrder, LoadFrame, FlowStyles, Step, StepCard, distanceLabel, placeLabel, medsWord, itemLine, money } from './common.jsx';

export default function Finding() {
  const navigate = useNavigate();
  const { oid, data: o, error, refetch } = useOrder();
  const { data: storesRes } = useResource('/api/stores');
  const [stopErr, setStopErr] = useState(null);
  const [stopping, setStopping] = useState(false);
  // Move on by itself only when this screen saw the store being called: here, or by the step that just created the
  // order (Location / Address pass state.sawFinding). Coming back to a finished order (Back, a link) stays put.
  const { state: navState } = useLocation();
  const sawFinding = useRef(!!navState?.sawFinding);

  const status = o?.status;
  useEffect(() => {
    if (!status) return undefined;
    if (status === 'finding') { sawFinding.current = true; return undefined; }
    // The quote arrived while we watched: show the finished steps for a moment, then move on.
    if (sawFinding.current && (status === 'quoted' || status === 'options')) {
      const t = setTimeout(() => navigate(orderLink(o), { replace: true }), 1200);
      return () => clearTimeout(t);
    }
    return undefined;
  }, [status]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!o) return <LoadFrame back="/" error={error} onRetry={refetch} />;

  const stores = [...(storesRes?.stores || [])].sort((a, b) => a.distanceM - b.distanceM);
  const nearest = stores[0];
  const items = o.allItems || [];
  const finding = status === 'finding';
  const options = status === 'options';
  const missingStore = options ? o.options.find((x) => x.missing?.length)?.store : null;
  const quoted = !finding && !options && status !== 'cancelled';

  const stop = async () => {
    setStopping(true);
    setStopErr(null);
    try {
      await api.post(`/api/orders/${oid}/cancel`);
      navigate(`/c/${o.consultId}`, { replace: true });
    } catch (e) {
      setStopErr(e);
      setStopping(false);
    }
  };

  let callSub = `Asking if ${medsWord(items.length)} ${items.length === 1 ? 'is' : 'are'} in stock`;
  if (quoted) callSub = `${medsWord(items.length).replace(/^./, (c) => c.toUpperCase())} ${items.length === 1 ? 'is' : 'are'} in stock`;
  if (options) callSub = `${missingStore?.name || 'The store'} does not have everything. I found another store.`;

  return (
    <Screen testid="screen-finding">
      <FlowStyles />
      <TopBar back={() => navigate(`/buy/location?cid=${o.consultId}`, { replace: true })} title="Buy medicines" />
      <NurseSays k="Finding.searching" />
      <StepCard testid="finding-steps">
        <Step state="done" title="Location found" sub={placeLabel(o.address)} testid="finding-step-location" />
        <Step state={nearest ? 'done' : 'now'} title="Nearest medical store" sub={nearest ? `${nearest.name} · ${distanceLabel(nearest.distanceM)}` : 'Looking nearby'} testid="finding-step-store" />
        <Step state={finding ? 'now' : 'done'} title={finding ? 'Calling the store' : options ? 'I called the stores' : 'I called the store'} sub={callSub} testid="finding-step-call" />
        <Step state={quoted ? 'done' : options ? 'now' : 'next'} title="Your order"
          sub={quoted ? `${money(o.total)} · arrives in ${o.eta}` : options ? 'Choose a store' : 'Price and delivery time'} testid="finding-step-order" />
      </StepCard>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 10, padding: 16, border: `1px solid ${C.border}`, borderRadius: 16, background: C.white }}>
        <h2 style={{ margin: 0, fontSize: 16, fontWeight: 600, color: C.text }}>From your prescription</h2>
        <div data-testid="finding-items" style={{ fontSize: 15, lineHeight: 1.6 }}>
          {items.map((i) => <div key={i.name}>{itemLine(i)}</div>)}
        </div>
      </div>
      {status === 'cancelled' ? <div role="status" style={{ fontSize: 15, color: C.dangerText, textAlign: 'center' }}>This order was stopped.</div> : null}
      {stopErr ? <ErrorBox error={stopErr} /> : null}
      <div style={{ flexGrow: 1 }} />
      <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
        <div style={{ fontSize: 13, lineHeight: 1.5, color: C.muted, textAlign: 'center' }}>Nothing is ordered until you confirm the price.</div>
        {options ? (
          <PrimaryButton to={`/o/${oid}/stores`} replace testid="finding-next">See the stores that have them</PrimaryButton>
        ) : (
          <PrimaryButton to={quoted ? orderLink(o) : undefined} replace={quoted || undefined} disabled={!quoted} testid="finding-next">The store has them, see the order</PrimaryButton>
        )}
        {status !== 'cancelled' ? (
          <SecondaryButton tone="muted" onClick={stop} loading={stopping} testid="finding-stop">Stop, I will buy them myself</SecondaryButton>
        ) : (
          <SecondaryButton to={`/c/${o.consultId}`} testid="finding-back">Back to my prescription</SecondaryButton>
        )}
      </div>
    </Screen>
  );
}
