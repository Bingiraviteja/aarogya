// CancelCallback (/c/:cid/cancel): confirm cancelling the callback request. Wireframe: wireframes/CancelCallback.dc.html
import React, { useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { ConfirmSheet } from '../../ui/index.js';
import { api } from '../../api.js';
import { useConsult, Pending } from './shared.jsx';

export default function CancelCallback() {
  const { cid } = useParams();
  const navigate = useNavigate();
  const res = useConsult(cid);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);

  if (!res.data) return <Pending res={res} title="Cancel the callback?" back={`/c/${cid}/waiting`} />;
  const c = res.data;
  const keepTo = c.status === 'suggested' ? `/c/${cid}/new-time` : `/c/${cid}/waiting`;

  const cancel = async () => {
    setBusy(true);
    setError(null);
    try {
      await api.post(`/api/consults/${cid}/cancel`);
      navigate('/', { replace: true });
    } catch (e) {
      setError(e.message);
      setBusy(false);
    }
  };

  return (
    <ConfirmSheet
      testid="cancel-callback"
      title="Cancel the callback?"
      text={`${c.doctor?.name || 'The doctor'} will not call. Your summary stays saved, so you need not say it again.`}
      keepLabel="No, keep waiting"
      keepTo={keepTo}
      confirmLabel="Yes, cancel"
      onConfirm={cancel}
      busy={busy}
      error={error}
    />
  );
}
