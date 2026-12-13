// AddReport (/reports/add?cid=&back=): photo (camera) or file upload, list with remove, "say what it is about".
// Wireframe: wireframes/AddReport.dc.html
// With ?cid= the reports go on that consultation. Without it (from Talk / TypeChat, before the consultation exists)
// they go on the patient's latest open consultation, or wait as "pending" and are attached when the intake creates one.
import React, { useRef, useState } from 'react';
import { useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { Screen, TopBar, NurseSays, PrimaryButton, Icon, ErrorBox, Loading, Spinner, ListeningBars, C, T } from '../../ui/index.js';
import { api, useResource } from '../../api.js';
import { useVoiceInput } from '../../voice/useVoiceInput.js';
import { addedAgo } from './shared.jsx';

const bigBtn = {
  height: 120, borderRadius: 16, border: `1px solid ${C.green}`, background: C.tint, fontFamily: 'inherit', fontSize: 16, fontWeight: 600, color: C.dark,
  display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 10, cursor: 'pointer', padding: 0,
};

function cleanName(fileName = '') {
  const base = String(fileName).replace(/\.[a-z0-9]{1,5}$/i, '').replace(/[_-]+/g, ' ').trim();
  return base ? base[0].toUpperCase() + base.slice(1) : 'Report';
}

export default function AddReport() {
  const navigate = useNavigate();
  const loc = useLocation();
  const [params] = useSearchParams();
  const cid = params.get('cid');
  const back = params.get('back') || (cid ? `/c/${cid}/waiting` : '/talk');
  const consult = useResource(cid ? `/api/consults/${cid}` : null, { live: ['report.added', 'consult.updated'] });
  const fresh = params.get('fresh') ? '?fresh=1' : ''; // from Talk / Type: keep these for the consult being made
  const pending = useResource(cid ? null : `/api/reports/pending${fresh}`, { live: ['report.added'] });
  const res = cid ? consult : pending;
  const targetCid = cid || pending.data?.consultId || null;
  const reports = (cid ? consult.data?.reports : pending.data?.reports) || [];
  const [uploading, setUploading] = useState(null); // 'photo' | 'file'
  const [error, setError] = useState(null);
  const [nextName, setNextName] = useState(null);
  const photoInput = useRef(null);
  const fileInput = useRef(null);

  // Every screen that opens this one passes itself as `back`, so when the app brought the patient here, going back
  // one step is `back` (no Talk → Add report → Talk → Add report loop). Opened directly: replace this entry.
  const done = () => {
    const idx = typeof window !== 'undefined' ? window.history.state?.idx : 0;
    if (loc.key !== 'default' && idx > 0) navigate(-1);
    else navigate(back, { replace: true });
  };

  const base = targetCid ? `/api/consults/${targetCid}/reports` : '/api/reports/pending';
  const q = targetCid ? '' : fresh;

  const rename = async (rep, name) => {
    try {
      await api.patch(`${base}/${rep.id}`, { name });
      res.refetch();
    } catch (e) {
      setError(e);
    }
  };

  const voice = useVoiceInput({
    task: 'report',
    maxMs: 8000,
    onResult: (r) => {
      const said = String(r?.text || '').trim();
      if (!said) return;
      const last = reports[reports.length - 1];
      if (last) rename(last, said);
      else setNextName(said);
    },
  });

  const onPick = (kind) => async (e) => {
    const file = e.target.files && e.target.files[0];
    e.target.value = '';
    if (!file) return;
    setUploading(kind);
    setError(null);
    try {
      const name = nextName || (kind === 'photo' ? 'Report photo' : cleanName(file.name));
      await api.upload(`${base}${q}`, { file, name, pages: 1 });
      setNextName(null);
      await res.refetch();
    } catch (err) {
      setError(err);
    } finally {
      setUploading(null);
    }
  };

  const remove = async (rep) => {
    setError(null);
    try {
      await api.del(`${base}/${rep.id}`);
      await res.refetch();
    } catch (err) {
      setError(err);
    }
  };

  const asked = !!consult.data?.reportAskedAt;

  return (
    <Screen testid="addreport">
      <TopBar back={back} title="Add a report" />
      <NurseSays k="AddReport.intro" />
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: 12 }}>
        <button type="button" style={bigBtn} onClick={() => photoInput.current?.click()} disabled={!!uploading} data-testid="addreport-photo">
          {uploading === 'photo' ? <Spinner size={32} /> : <Icon name="camera" size={32} color={C.dark} />}Take a photo
        </button>
        <button type="button" style={bigBtn} onClick={() => fileInput.current?.click()} disabled={!!uploading} data-testid="addreport-file">
          {uploading === 'file' ? <Spinner size={32} /> : <Icon name="image" size={32} color={C.dark} />}Choose a file
        </button>
        <input ref={photoInput} type="file" accept="image/*" capture="environment" onChange={onPick('photo')} data-testid="addreport-photo-input" hidden />
        <input ref={fileInput} type="file" accept="image/*,application/pdf" onChange={onPick('file')} data-testid="addreport-file-input" hidden />
      </div>
      {asked && !reports.length ? (
        <div role="status" style={{ fontSize: 14, color: C.dark, fontWeight: 600, textAlign: 'center' }}>{consult.data?.doctor?.name || 'The doctor'} asked for a report.</div>
      ) : null}
      {error ? <ErrorBox error={error} /> : null}
      {res.loading && res.data === undefined ? <Loading /> : null}
      {res.error && res.data === undefined ? <ErrorBox error={res.error} onRetry={res.refetch} /> : null}
      {reports.length ? (
        <>
          <h2 style={T.h2} data-testid="addreport-count">Added ({reports.length})</h2>
          {reports.map((rep) => (
            <div key={rep.id} data-testid="addreport-item" style={{ display: 'flex', alignItems: 'center', gap: 12, padding: '12px 14px', border: `1px solid ${C.border}`, borderRadius: 14 }}>
              <span aria-hidden="true" style={{ width: 44, height: 52, borderRadius: 8, background: C.tint2, display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
                <Icon name="file" size={22} color={C.dark} />
              </span>
              <div style={{ flexGrow: 1, minWidth: 0, display: 'flex', flexDirection: 'column', gap: 2 }}>
                <div style={{ fontSize: 16, fontWeight: 600, overflowWrap: 'anywhere' }}>{rep.name}</div>
                <div style={{ fontSize: 14, color: C.muted }}>
                  {rep.kind === 'photo' ? 'Photo' : 'File'} · {rep.pages || 1} {Number(rep.pages) > 1 ? 'pages' : 'page'} · {addedAgo(rep.addedAt)}
                </div>
                {/* Aarogya reads a prescription photo into its memory (server/flows/voice.js readReport). */}
                {rep.read?.state === 'reading' ? <div data-testid="addreport-reading" style={{ fontSize: 14, color: C.dark }}>Aarogya is reading it…</div> : null}
                {rep.read?.state === 'prescription' ? (
                  <div data-testid="addreport-read" style={{ fontSize: 14, lineHeight: 1.4, color: C.dark }}>
                    Read as a prescription{rep.read.doctor ? ` from ${rep.read.doctor}` : ''}: {rep.read.medicines.length
                      ? rep.read.medicines.map((m) => `${m.name}${m.clear ? '' : ' (not clear)'}`).join(', ') : 'no medicines found'}.
                    {rep.read.medicines.some((m) => !m.clear) ? ' The doctor will check the unclear ones.' : ''} I will remember these.
                  </div>
                ) : null}
              </div>
              <button type="button" aria-label={`Remove ${String(rep.name).toLowerCase()}`} onClick={() => remove(rep)} data-testid="addreport-remove"
                style={{ width: 44, height: 44, borderRadius: 22, border: `1px solid ${C.border}`, background: C.white, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 0, flexShrink: 0 }}>
                <Icon name="close" size={18} color={C.muted} />
              </button>
            </div>
          ))}
        </>
      ) : null}
      <button
        type="button"
        onClick={voice.toggle}
        data-testid="addreport-say"
        aria-pressed={voice.listening}
        style={{ display: 'flex', alignItems: 'center', gap: 12, padding: '12px 16px', borderRadius: 12, background: C.tint, border: 0, fontFamily: 'inherit',
          textAlign: 'left', color: C.text, minHeight: 48, cursor: 'pointer' }}
      >
        {voice.listening ? <ListeningBars count={5} height={22} /> : voice.thinking ? <Spinner size={22} /> : <Icon name="mic" size={22} color={C.green} />}
        <div style={{ flexGrow: 1, fontSize: 15, lineHeight: 1.4 }}>
          {voice.listening ? 'Listening… tap when you are done.'
            : voice.state === 'done' && voice.result?.text ? `Saved as “${voice.result.text}”.`
              : 'You can also say what the report is about.'}
        </div>
      </button>
      <div style={{ flexGrow: 1 }} />
      <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
        <div style={T.note}>Only the doctor you consult sees your reports.</div>
        <PrimaryButton onClick={done} testid="addreport-done">Done</PrimaryButton>
      </div>
    </Screen>
  );
}
