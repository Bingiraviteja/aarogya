// The prescription as a paper-like document (Prescription, DocPdf, RoomPdf). Data-driven from consult + doctor + patient.
import React from 'react';
import { C, SHADOW } from './tokens.js';
import { Logo } from './Logo.jsx';
import { rxLine, medName, formatDate, formatTime } from './format.js';

/**
 * <PrescriptionDoc consult={c} doctor={d} patient={p} />
 * Shows Patient / Date / Complaint, Rx lines (or "No medicines prescribed."), Advice, signature.
 * Unsigned drafts show "Not signed yet".
 */
export function PrescriptionDoc({ consult, doctor, patient, hospital, style, compact = false }) {
  const rx = (consult && consult.rx) || {};
  const items = rx.items || [];
  const when = rx.signedAt || (consult && (consult.call?.endedAt || consult.createdAt)) || new Date().toISOString();
  const kind = consult && consult.type === 'visit' ? `visit at ${(hospital && hospital.name) || 'the hospital'}` : 'online consultation';
  const complaint = consult && consult.intake ? [consult.intake.concern, consult.intake.since ? `for ${consult.intake.since}` : ''].filter(Boolean).join(' ') : '';
  return (
    <div data-testid="prescription-doc" style={{ display: 'flex', flexDirection: 'column', gap: 12, padding: 20, borderRadius: 6, background: '#FFFFFF', border: `1px solid ${C.border}`, boxShadow: SHADOW.sheet, ...style }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 12, paddingBottom: 12, borderBottom: `2px solid ${C.green}` }}>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 1 }}>
          <h2 style={{ margin: 0, fontSize: 16, fontWeight: 600, color: C.text }}>{doctor ? doctor.name : ''}</h2>
          <div style={{ fontSize: 12, color: C.muted }}>{doctor ? doctor.quals : ''}</div>
          <div style={{ fontSize: 12, color: C.muted }}>Reg. No. {(doctor && doctor.regNo) || 'not added yet'}</div>
        </div>
        <Logo size={32} />
      </div>
      <div style={{ display: 'grid', gridTemplateColumns: '76px 1fr', gap: '4px 12px', fontSize: 13, lineHeight: 1.5 }}>
        <div style={{ color: C.muted }}>Patient</div><div>{patient ? `${patient.name}${patient.age ? `, ${patient.age} years` : ''}` : ''}</div>
        <div style={{ color: C.muted }}>Date</div><div>{formatDate(when)} · {kind}</div>
        <div style={{ color: C.muted }}>Complaint</div><div>{complaint ? complaint[0].toUpperCase() + complaint.slice(1) : ''}</div>
      </div>
      <div style={{ fontSize: 24, fontWeight: 600, color: C.dark, lineHeight: 1 }}>Rx</div>
      {items.length && !rx.noMedicines ? (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 10, fontSize: 14, lineHeight: 1.5 }}>
          {items.map((it, i) => (
            <div key={i}><span style={{ fontWeight: 600 }}>{i + 1}. {medName(it)}</span><br />{rxLine(it)}</div>
          ))}
        </div>
      ) : (
        <div style={{ fontSize: 14, color: C.muted }}>No medicines prescribed.</div>
      )}
      {rx.advice ? <div style={{ fontSize: 13, lineHeight: 1.5 }}><span style={{ color: C.muted }}>Advice: </span>{rx.advice}</div> : null}
      {!compact ? <div style={{ flexGrow: 1 }} /> : null}
      <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
        <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-end', gap: 2, paddingTop: 8, borderTop: `1px solid ${C.border}`, fontSize: 12, color: C.muted }}>
          <div style={{ fontSize: 14, fontWeight: 600, color: C.text }}>{doctor ? doctor.name : ''}</div>
          <div>{rx.signedAt ? `Signed digitally · ${formatTime(rx.signedAt)}` : 'Not signed yet'}</div>
        </div>
      </div>
    </div>
  );
}
export default PrescriptionDoc;
