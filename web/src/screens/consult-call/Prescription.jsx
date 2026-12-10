// Prescription (wireframe Prescription.dc.html): the signed prescription, the real PDF to download or share.
import React, { useState } from 'react';
import { useParams } from 'react-router-dom';
import { api, fileUrl } from '../../api.js';
import { C, Screen, TopBar, PrimaryButton, SecondaryButton, PrescriptionDoc, Toast, formatDate } from '../../ui/index.js';
import { useConsult, Gate, SignedOnly } from './parts.jsx';

function PrescriptionView({ c }) {
  const doctor = c.doctor || {};
  const rx = c.rx || {};
  const pdf = rx.pdfUrl;
  const items = rx.noMedicines ? [] : rx.items || [];
  const [toast, setToast] = useState(null);
  const [sharing, setSharing] = useState(false);
  const fileName = `Prescription-${formatDate(rx.signedAt || c.createdAt).replace(/\s+/g, '-')}.pdf`;

  const share = async () => {
    if (!pdf) return;
    setSharing(true);
    const link = new URL(fileUrl(pdf), window.location.origin).href;
    try {
      const res = await api.raw('GET', pdf);
      const blob = await res.blob();
      const file = new File([blob], fileName, { type: 'application/pdf' });
      const data = { files: [file], title: 'Prescription', text: `Prescription from ${doctor.name}` };
      if (navigator.canShare && navigator.canShare(data)) {
        await navigator.share(data);
      } else if (navigator.share) {
        await navigator.share({ title: 'Prescription', text: `Prescription from ${doctor.name}`, url: link });
      } else {
        await navigator.clipboard.writeText(link);
        setToast({ title: 'Link copied', sub: 'Paste it in WhatsApp or SMS' });
      }
    } catch (e) {
      if (e && e.name === 'AbortError') { setSharing(false); return; }
      try {
        await navigator.clipboard.writeText(link);
        setToast({ title: 'Link copied', sub: 'Paste it in WhatsApp or SMS' });
      } catch {
        setToast({ title: 'Could not share', sub: 'Use Download instead' });
      }
    }
    setSharing(false);
  };

  return (
    <Screen bg={C.tint} gap={14} testid="prescription-screen">
      <Toast show={!!toast} title={toast?.title} sub={toast?.sub} onHide={() => setToast(null)} />
      <TopBar back={`/c/${c.id}`} title="Prescription.pdf" sub={`From ${doctor.name} · ${formatDate(rx.signedAt || c.createdAt)}`} />
      <PrescriptionDoc consult={c} doctor={doctor} patient={c.patient} hospital={c.hospital} style={{ flexGrow: 1 }} />
      {!pdf ? <div role="status" style={{ fontSize: 14, color: C.muted, textAlign: 'center' }}>The doctor has not signed this yet. The PDF comes when they do.</div> : null}
      <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
        {items.length ? <PrimaryButton icon="cart" to={`/buy/location?cid=${c.id}`} testid="prescription-buy">Buy these medicines</PrimaryButton> : null}
        <div style={{ display: 'flex', gap: 12 }}>
          <SecondaryButton href={pdf ? fileUrl(pdf, { download: fileName }) : undefined} download={fileName} disabled={!pdf} testid="prescription-download" style={{ flex: 1 }}>Download</SecondaryButton>
          <SecondaryButton onClick={share} disabled={!pdf} loading={sharing} testid="prescription-share" style={{ flex: 1 }}>Share</SecondaryButton>
        </div>
      </div>
    </Screen>
  );
}

export default function Prescription() {
  const { cid } = useParams();
  const res = useConsult(cid, ['consult.updated', 'rx.ready']);
  return <Gate res={res} back={`/c/${cid}`}>{(c) => <SignedOnly c={c}><PrescriptionView c={c} /></SignedOnly>}</Gate>;
}
