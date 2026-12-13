// CancelVisit (wireframe CancelVisit.dc.html): "No, keep my visit" → VisitBooked; "Yes, cancel" → cancel → Main.
import React, { useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { api } from '../../api.js';
import { ConfirmSheet, slotLabel } from '../../ui/index.js';
import { useVisit, Frame } from './common.jsx';

export default function CancelVisit() {
  const { cid } = useParams();
  const navigate = useNavigate();
  const { data: c, error, loading, refetch } = useVisit(cid);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState(null);

  if (!c) return <Frame loading={loading} error={error} refetch={refetch} />;

  const confirm = async () => {
    setBusy(true);
    setErr(null);
    try {
      await api.post(`/api/consults/${cid}/cancel`);
      navigate('/', { replace: true });
    } catch (e) {
      setErr(e.message);
      setBusy(false);
    }
  };

  return (
    <ConfirmSheet
      testid="cancel-visit"
      title="Cancel your visit?"
      text={`${c.hospital?.name || 'The hospital'} · ${slotLabel(c.slot)} with ${c.doctor?.name || 'the doctor'}. I will tell the hospital, and the slot goes to someone else.`}
      keepLabel="No, keep my visit"
      onKeep={() => navigate(`/v/${cid}`, { replace: true })}
      confirmLabel="Yes, cancel the visit"
      onConfirm={confirm}
      busy={busy}
      error={err}
    />
  );
}
