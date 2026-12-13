// StoreOptions (/o/:oid/stores): a medicine is missing at the nearest store → choose which store to order from.
import React, { useState } from 'react';
import { Navigate, useNavigate } from 'react-router-dom';
import { Screen, TopBar, NurseSays, SecondaryButton, ErrorBox, Icon, Spinner, C } from '../../ui/index.js';
import { api } from '../../api.js';
import { orderLink } from '../../links.js';
import { useOrder, LoadFrame, distanceLabel, medsWord, money, shortStore } from './common.jsx';

function hasLine(opt, all) {
  if (!opt.missing?.length) return `Has ${medsWord(all.length)}`;
  const have = (opt.items || []).map((i) => i.base || i.name);
  return `${have.join(' and ') || 'None of them'} only · no ${opt.missing.join(' or ')} today`;
}

export default function StoreOptions() {
  const navigate = useNavigate();
  const { oid, data: o, error, refetch } = useOrder();
  const [busy, setBusy] = useState(null);
  const [err, setErr] = useState(null);
  const [stopping, setStopping] = useState(false);

  if (!o) return <LoadFrame back={`/o/${oid}/finding`} error={error} onRetry={refetch} />;
  if (o.status === 'finding') return <Navigate to={`/o/${oid}/finding`} replace />;
  if (o.status !== 'options' && !(o.status === 'quoted' && o.options?.length)) return <Navigate to={orderLink(o)} replace />;

  const opts = o.options || [];
  const partial = opts.find((x) => x.missing?.length);
  const choose = async (storeId) => {
    setBusy(storeId);
    setErr(null);
    try {
      await api.post(`/api/orders/${oid}/choose`, { storeId });
      navigate(`/o/${oid}/confirm`, { replace: true });
    } catch (e) {
      setErr(e);
      setBusy(null);
    }
  };
  const stop = async () => {
    setStopping(true);
    try {
      await api.post(`/api/orders/${oid}/cancel`);
      navigate(`/c/${o.consultId}`, { replace: true });
    } catch (e) {
      setErr(e);
      setStopping(false);
    }
  };

  return (
    <Screen testid="screen-stores">
      <TopBar back={() => navigate(`/o/${oid}/finding`, { replace: true })} title="Buy medicines" />
      <NurseSays k="StoreOptions.split" vars={{ store: shortStore(partial?.store?.name || 'The nearest store') }} />
      <h2 style={{ margin: 0, fontSize: 16, fontWeight: 600, color: C.text }}>Which one should I order from?</h2>
      {opts.map((opt, idx) => {
        const best = idx === 0 && !opt.missing?.length;
        const chosen = o.status === 'quoted' && o.storeId === opt.storeId;
        const on = chosen || (o.status === 'options' && best);
        return (
          <button key={opt.storeId} type="button" data-testid={`stores-pick-${opt.storeId}`} onClick={() => choose(opt.storeId)} disabled={!!busy}
            style={{ display: 'flex', flexDirection: 'column', gap: 8, padding: 14, border: `2px solid ${on ? C.green : C.border}`, background: on ? C.tint : C.white,
              borderRadius: 16, color: C.text, textAlign: 'left', fontFamily: 'inherit', cursor: 'pointer', width: '100%', boxSizing: 'border-box' }}>
            <span style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, width: '100%' }}>
              <span style={{ display: 'flex', flexDirection: 'column', gap: 1 }}>
                <span style={{ fontSize: 17, fontWeight: 600 }}>{opt.store?.name}</span>
                <span style={{ fontSize: 13, color: C.muted }}>{distanceLabel(opt.store?.distanceM)}</span>
              </span>
              {busy === opt.storeId ? <Spinner size={20} /> : <span style={{ fontSize: 18, fontWeight: 600, fontVariantNumeric: 'tabular-nums' }}>{money(opt.total)}</span>}
            </span>
            <span style={{ fontSize: 15, lineHeight: 1.4 }}>{hasLine(opt, o.allItems || [])}</span>
            <span style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 14 }}><Icon name="clock" size={16} />Arrives in {opt.eta}</span>
          </button>
        );
      })}
      <div style={{ display: 'flex', alignItems: 'center', gap: 12, padding: '12px 16px', borderRadius: 12, background: C.tint }}>
        <Icon name="phone" size={22} color={C.green} />
        <div style={{ flexGrow: 1, fontSize: 15, lineHeight: 1.4 }}>I called {opts.length === 2 ? 'both' : 'the'} stores just now. Prices include {money(opts[0]?.delivery ?? 20)} delivery.</div>
      </div>
      {err ? <ErrorBox error={err} /> : null}
      <div style={{ flexGrow: 1 }} />
      <SecondaryButton tone="muted" onClick={stop} loading={stopping} testid="stores-stop">Stop, I will buy them myself</SecondaryButton>
    </Screen>
  );
}
