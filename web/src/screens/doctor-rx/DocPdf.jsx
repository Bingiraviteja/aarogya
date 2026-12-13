// DocPdf (/doctor/c/:cid/pdf) and RoomPdf (/doctor/room/:cid/pdf, visit wording): the prescription as it will be sent,
// follow-up reminder toggle, Send (server signs + builds the PDF, status sent, patient gets rx.ready), Next patient,
// Change something.
import React, { useEffect, useRef, useState } from 'react';
import { Navigate, useParams } from 'react-router-dom';
import { C, Screen, PrimaryButton, SecondaryButton, ErrorBox, Spinner, PrescriptionDoc } from '../../ui/index.js';
import { api, useResource } from '../../api.js';
import { CONSULT_LIVE, FollowToggle, Gate, Header, SentBar, SentToast, firstName } from './common.jsx';

const GRACE_MS = 3000;

export function PdfScreen({ visit = false }) {
  const { cid } = useParams();
  const { data: c, error, refetch, setData } = useResource(`/api/consults/${cid}`, { live: CONSULT_LIVE });
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState(null);
  const [toast, setToast] = useState(false);
  const [draftErr, setDraftErr] = useState(null);
  const asked = useRef(false);
  const [previewAt] = useState(() => new Date().toISOString());

  const needsDraft = !!c && !c.rx && !c.summary?.text && ['ended', 'in_room'].includes(c.status);
  const writing = !!c?.writingDraft && c?.status !== 'sent'; // the server is writing the final draft from the whole recording
  const loading = needsDraft || writing; // show "writing…" instead of a placeholder; Send waits for it

  // Visit ended but nothing drafted yet (RoomLive upload lost / other device): ask the server to draft.
  useEffect(() => {
    if (!needsDraft || c.status !== 'ended' || writing) return undefined; // never a second draft while one is being written
    const t = setTimeout(async () => {
      if (asked.current) return;
      asked.current = true;
      try {
        setData(await api.upload(`/api/doctor/consults/${cid}/recording`, {}));
      } catch (e) {
        setDraftErr(e);
      }
    }, GRACE_MS);
    return () => clearTimeout(t);
  }, [needsDraft, writing, c, cid, setData]);

  const backFallback = visit ? `/doctor/room/${cid}/live` : `/doctor/c/${cid}/rx`;
  if (!c) return <Gate c={c} error={error} refetch={refetch} back={backFallback} bg={C.tint} />;

  if (c.type === 'visit' && !visit) return <Navigate to={`/doctor/room/${cid}/pdf`} replace />;
  if (c.type === 'call' && visit) return <Navigate to={`/doctor/c/${cid}/pdf`} replace />;
  if (!visit && !c.summary?.text && c.status !== 'sent') return <Navigate to={`/doctor/c/${cid}/after`} replace />;

  const name = firstName(c.patient);
  const sent = c.status === 'sent';
  const cancelled = c.status === 'cancelled';
  const back = visit ? (c.notesOn === false ? `/doctor/room/${cid}` : `/doctor/room/${cid}/live`) : `/doctor/c/${cid}/rx`;
  const items = c.rx?.items || [];
  const noMeds = !items.length;
  // Preview shows the signature the doctor puts on by sending.
  const preview = { ...c, rx: { ...(c.rx || { items: [], advice: '' }), noMedicines: noMeds, signedAt: c.rx?.signedAt || previewAt } };
  const sentWhat = ['Summary', c.call?.recordingUrl ? 'recording' : null, noMeds ? 'advice' : 'prescription'].filter(Boolean);
  const sentSub = sentWhat.length > 2 ? `${sentWhat.slice(0, -1).join(', ')} and ${sentWhat[sentWhat.length - 1]}` : sentWhat.join(' and ');

  const send = async () => {
    setBusy(true);
    setErr(null);
    try {
      const out = await api.post(`/api/doctor/consults/${cid}/send`, {});
      setData(out);
      setToast(true);
    } catch (e) {
      setErr(e);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Screen testid={visit ? 'roompdf' : 'docpdf'} bg={C.tint} gap={14}>
      <SentToast show={toast} title={`Sent to ${name}`} sub={sentSub} onHide={() => setToast(false)} />
      <Header back={back} title="Prescription.pdf" sub={sent ? '1 page · sent' : loading ? 'Being written…' : '1 page · ready to send'} testid="pdf-back" />

      {loading ? (
        <div style={{ flexGrow: 1, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 12, padding: 20, borderRadius: 6, background: C.white, border: `1px solid ${C.border}` }}>
          {draftErr ? <ErrorBox error={draftErr} onRetry={() => { asked.current = false; setDraftErr(null); refetch(); }} /> : (
            <div role="status" data-testid="pdf-drafting" style={{ display: 'flex', alignItems: 'center', gap: 10, fontSize: 15, color: C.muted }}><Spinner size={24} />Aarogya is writing the prescription…</div>
          )}
        </div>
      ) : (
        <PrescriptionDoc consult={preview} doctor={c.doctor} patient={c.patient} hospital={c.hospital} style={{ flexGrow: 1 }} />
      )}

      {!cancelled ? <FollowToggle c={c} onChange={setData} /> : null}
      <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
        {err ? <ErrorBox error={err} /> : null}
        {cancelled ? <div role="status" style={{ fontSize: 15, color: C.dangerText, textAlign: 'center' }}>This consultation was cancelled.</div> : null}
        {!sent && !cancelled ? <PrimaryButton onClick={send} loading={busy} disabled={loading} testid="pdf-send">Send to {name}</PrimaryButton> : null}
        {sent ? <SentBar name={name} /> : null}
        {sent ? <SecondaryButton to="/doctor/requests" testid="pdf-next">Next patient</SecondaryButton> : null}
        {!sent && !cancelled ? <SecondaryButton to={back} testid="pdf-change">Change something</SecondaryButton> : null}
      </div>
    </Screen>
  );
}

export default function DocPdf() {
  return <PdfScreen />;
}
