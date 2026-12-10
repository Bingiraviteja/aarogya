// DocReports (wireframe DocReports): reports the patient uploaded (live), and "Ask for a report".
import React, { useState } from 'react';
import { useParams } from 'react-router-dom';
import { Screen, TopBar, Spacer, PrimaryButton, Loading, ErrorBox, Icon, C } from '../../ui/index.js';
import { api, useResource, fileUrl } from '../../api.js';
import { who, firstName, pronoun, InfoStrip } from './common.jsx';

function ago(iso) {
  const m = Math.floor((Date.now() - new Date(iso).getTime()) / 60000);
  if (!(m >= 1)) return 'added just now';
  if (m < 60) return `added ${m} min ago`;
  return `added ${Math.floor(m / 60)} h ago`;
}

function Thumb({ r, i }) {
  const href = fileUrl(r.url);
  const isImg = r.kind === 'photo' || /\.(jpe?g|png|webp|gif|heic)(\?|$)/i.test(r.url || '') || /^image\//.test(r.type || r.mime || '');
  return (
    <a href={href} target="_blank" rel="noreferrer" data-testid={`docreports-item-${i}`} aria-label={`Open ${r.name || 'report'}`}
      style={{ display: 'flex', alignItems: 'center', gap: 12, padding: 10, border: `1px solid ${C.border}`, borderRadius: 14, background: C.white, color: C.text, textDecoration: 'none' }}>
      <span style={{ width: 72, height: 72, borderRadius: 10, background: C.tint, overflow: 'hidden', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
        {isImg && href ? <img src={href} alt="" style={{ width: '100%', height: '100%', objectFit: 'cover' }} /> : <Icon name="file" size={32} color={C.green} />}
      </span>
      <span style={{ flexGrow: 1, display: 'flex', flexDirection: 'column', gap: 2, minWidth: 0 }}>
        <span style={{ fontSize: 16, fontWeight: 600 }}>{r.name || 'Report'}</span>
        <span style={{ fontSize: 13, color: C.muted }}>{r.kind === 'photo' ? 'Photo' : 'File'}{r.pages ? ` · ${r.pages} page${r.pages === 1 ? '' : 's'}` : ''} · {ago(r.addedAt)}</span>
      </span>
      <Icon name="chevron" size={20} />
    </a>
  );
}

export default function DocReports() {
  const { cid } = useParams();
  const { data: c, error, refetch, setData } = useResource(`/api/consults/${cid}`, { live: ['report.added', 'consult.updated', 'report.asked'] });
  const [busy, setBusy] = useState(false);
  const [askErr, setAskErr] = useState(null);

  if (error && !c) return <Screen><TopBar back={`/doctor/c/${cid}`} title="Reports from the patient" /><ErrorBox error={error} onRetry={refetch} /></Screen>;
  if (!c) return <Screen><Loading /></Screen>;
  const p = c.patient;
  const name = firstName(p);
  const reports = c.reports || [];
  const asked = !!c.reportAskedAt;

  const ask = async () => {
    setBusy(true);
    setAskErr(null);
    try {
      const r = await api.post(`/api/doctor/consults/${cid}/ask-report`);
      setData(r);
    } catch (e) {
      setAskErr(e);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Screen testid="docreports">
      <TopBar back={`/doctor/c/${cid}`} title="Reports from the patient" sub={who(p)} />
      {reports.length ? (
        <>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            {reports.map((r, i) => <Thumb key={r.id} r={r} i={i} />)}
          </div>
          <Spacer />
        </>
      ) : (
        <div data-testid="docreports-empty" style={{ flexGrow: 1, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 12, textAlign: 'center' }}>
          <div aria-hidden="true" style={{ width: 112, height: 112, borderRadius: 56, background: C.tint, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
            <Icon name="file" size={52} color={C.green} strokeWidth={1.5} />
          </div>
          <h2 style={{ margin: 0, fontSize: 20, fontWeight: 600, color: C.text }}>No reports yet</h2>
          <div style={{ fontSize: 15, lineHeight: 1.5, color: C.muted, maxWidth: 280 }}>{name} can add a photo or file before or during the call. It shows here at once.</div>
        </div>
      )}
      {askErr ? <ErrorBox error={askErr} /> : null}
      {asked ? (
        <InfoStrip icon="bell" testid="docreports-asked">Asked. The nurse is telling {name} to add {pronoun(p)} report.</InfoStrip>
      ) : (
        <PrimaryButton onClick={ask} loading={busy} testid="docreports-ask">Ask {name} for a report</PrimaryButton>
      )}
    </Screen>
  );
}
