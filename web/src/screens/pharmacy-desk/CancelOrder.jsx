// CancelOrder (/o/:oid/cancel): confirm, tell the store, back to the consult result.
import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ConfirmSheet } from '../../ui/index.js';
import { api } from '../../api.js';
import { useOrder, LoadFrame, CANCELLABLE } from './common.jsx';

export default function CancelOrder() {
  const navigate = useNavigate();
  const { oid, data: o, error, refetch } = useOrder();
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState(null);
  if (!o) return <LoadFrame title={null} error={error} onRetry={refetch} />;

  const store = o.store?.name || 'the store';
  const late = !CANCELLABLE.includes(o.status) && o.status !== 'cancelled';
  const keepTo = ['placed', 'checked'].includes(o.status) ? `/o/${oid}/placed` : o.status === 'quoted' ? `/o/${oid}/confirm` : `/o/${oid}`;

  const confirm = async () => {
    if (late) return;
    setBusy(true);
    setErr(null);
    try {
      await api.post(`/api/orders/${oid}/cancel`);
      navigate(`/c/${o.consultId}`, { replace: true });
    } catch (e) {
      setErr(e.message);
      setBusy(false);
      refetch();
    }
  };

  return (
    <ConfirmSheet
      testid="cancel-order"
      title="Cancel the medicines?"
      text={late ? `The order has left ${store}. It can no longer be cancelled. You can refuse it at the door.` : `I will call ${store} and stop the order. You can cancel until it leaves the store.`}
      keepLabel="No, keep my order"
      onKeep={() => navigate(keepTo, { replace: true })}
      confirmLabel="Yes, cancel the order"
      onConfirm={confirm}
      busy={busy}
      error={err}
    />
  );
}
