// DocAfter (/doctor/c/:cid/after): the drafted summary (spinner until the AI or fallback draft is ready), the call
// recording, then how to give the prescription: speak it (DocRx), type it (DocType) or no medicines (DocNoRx).
import React, { useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { C, Screen, Icon, AudioPlayer, Spinner, ErrorBox, PrimaryButton, durationWords } from '../../ui/index.js';
import { api, useResource, fileUrl } from '../../api.js';
import { CONSULT_LIVE, Gate, MicWaves, PatientCircle, SentLine, pdfPath, who } from './common.jsx';
import { pendingUpload } from './callSession.js';

const GRACE_MS = 3000;

const sideBtn = {
  flex: 1, height: 52, borderRadius: 12, border: `1px solid ${C.border}`, background: C.white, fontFamily: 'inherit', fontSize: 15, fontWeight: 600,
  display: 'flex', alignItems: 'center', justifyContent: 'center', boxSizing: 'border-box', textDecoration: 'none',
};

export default function DocAfter() {
  const { cid } = useParams();
  const navigate = useNavigate();
  const { data: c, error, loading, refetch, setData } = useResource(`/api/consults/${cid}`, { live: CONSULT_LIVE });
  const [draftErr, setDraftErr] = useState(null);
  const asked = useRef(false);

  const status = c?.status;
  const hasSummary = !!c?.summary?.text;

  // Follow the consult, never on a half-loaded or refetching one (stale data stays on screen until the fresh read).
  useEffect(() => {
    if (!c || loading || !status) return;
    if (c.type === 'visit') navigate(`/doctor/room/${cid}/pdf`, { replace: true });
    else if (['ringing', 'in_call'].includes(status)) navigate(`/doctor/c/${cid}/call`, { replace: true });
    else if (status === 'missed') navigate(`/doctor/c/${cid}/no-answer`, { replace: true });
    else if (['intake', 'requested', 'suggested'].includes(status)) navigate(`/doctor/c/${cid}`, { replace: true });
  }, [c, loading, status, cid, navigate]);

  // The call is over but nothing is drafted yet: wait for our recording upload; if there is none (other device,
  // refresh, upload lost), ask the server to draft without audio so the doctor is never stuck.
  useEffect(() => {
    if (!c || status !== 'ended' || hasSummary) return undefined;
    let stop = false;
    const up = pendingUpload(cid);
    if (up) {
      up.then((out) => { if (!stop && out) setData(out); }).catch((e) => { if (!stop) setDraftErr(e); }).finally(() => { if (!stop) refetch(); });
      return () => { stop = true; };
    }
    const t = setTimeout(async () => {
      if (stop || asked.current || pendingUpload(cid)) return;
      asked.current = true;
      try {
        const out = await api.upload(`/api/doctor/consults/${cid}/recording`, {});
        if (!stop) setData(out);
      } catch (e) {
        if (!stop) setDraftErr(e);
      }
    }, GRACE_MS);
    return () => { stop = true; clearTimeout(t); };
  }, [c, status, hasSummary, cid, refetch, setData]);

  if (!c) return <Gate c={c} error={error} refetch={refetch} back={`/doctor/c/${cid}`} />;

  const p = c.patient;
  const dur = c.call?.durationSec;
  const uploading = !!pendingUpload(cid);
  const sent = status === 'sent';

  return (
    <Screen testid="docafter" gap={14}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
        <PatientCircle p={p} size={48} fontSize={20} />
        <div style={{ flexGrow: 1, display: 'flex', flexDirection: 'column' }}>
          <h1 style={{ margin: 0, fontSize: 19, fontWeight: 600, lineHeight: 1.3, color: C.text }}>{who(p)}</h1>
          <div data-testid="docafter-sub" style={{ fontSize: 13, color: C.muted }}>
            {sent ? 'Sent to the patient' : 'Call ended'}{dur !== undefined && dur !== null ? ` · ${durationWords(dur)}` : ''}
          </div>
        </div>
      </div>

      <div style={{ display: 'flex', flexDirection: 'column', gap: 10, padding: 16, border: `1px solid ${C.border}`, borderRadius: 16, background: C.white }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <h2 style={{ margin: 0, fontSize: 16, fontWeight: 600, color: C.text }}>Summary of the call</h2>
          {hasSummary && !sent ? (
            <Link to={`/doctor/c/${cid}/summary`} state={{ fromList: true }} data-testid="docafter-edit" aria-label="Edit the summary"
              style={{ height: 44, minWidth: 44, padding: '0 4px', fontSize: 15, fontWeight: 600, color: C.dark, textDecoration: 'underline', display: 'flex', alignItems: 'center', justifyContent: 'center', boxSizing: 'border-box' }}>
              Edit
            </Link>
          ) : null}
        </div>
        {hasSummary ? (
          <div data-testid="docafter-summary" style={{ fontSize: 15, lineHeight: 1.6 }}>{c.summary.text}</div>
        ) : draftErr ? (
          <ErrorBox error={draftErr} onRetry={() => { asked.current = false; setDraftErr(null); refetch(); }} />
        ) : (
          <div data-testid="docafter-drafting" role="status" style={{ display: 'flex', alignItems: 'center', gap: 10, fontSize: 15, color: C.muted, minHeight: 48 }}>
            <Spinner size={22} />
            {uploading ? 'Saving the recording…' : 'Aarogya is writing the summary…'}
          </div>
        )}
        <AudioPlayer src={fileUrl(c.call?.recordingUrl)} label="Call recording" fallbackSec={c.call?.recordingUrl ? dur : undefined} testid="docafter-play" />
        <div style={{ fontSize: 13, lineHeight: 1.5, color: C.muted }}>Written by Aarogya from the call. The patient sees it after you send.</div>
      </div>

      {sent ? (
        <>
          <SentLine />
          <div style={{ flexGrow: 1 }} />
          <PrimaryButton to={pdfPath(c, cid)} testid="docafter-pdf">See the prescription</PrimaryButton>
        </>
      ) : (
        <>
          {/* Aarogya listened to the call (each side recorded separately) and already has the medicines you said. */}
          {c.voice?.record_id && c.rx?.items?.length ? (
            <div data-testid="docafter-heard" style={{ display: 'flex', flexDirection: 'column', gap: 10, padding: 16, borderRadius: 16, border: `1px solid ${C.green}`, background: C.white }}>
              <h2 style={{ margin: 0, fontSize: 16, fontWeight: 600, color: C.text }}>Aarogya heard {c.rx.items.length} medicine{c.rx.items.length > 1 ? 's' : ''} on the call</h2>
              <div style={{ fontSize: 15, lineHeight: 1.5 }}>{c.rx.items.map((it) => [it.name, it.strength].filter(Boolean).join(' ')).join(', ')}</div>
              {c.rx.items.some((it) => it.unclear) || c.voice.toConfirm?.length ? (
                <div style={{ fontSize: 14, fontWeight: 600, color: C.dangerText }}>Some of it needs your check before sending.</div>
              ) : null}
              <PrimaryButton to={`/doctor/c/${cid}/rx`} testid="docafter-check">Check the prescription</PrimaryButton>
            </div>
          ) : null}
          <div style={{ flexGrow: 1, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 10, padding: 16, borderRadius: 20,
            background: C.tint, border: `1px solid ${C.border}`, minHeight: c.voice?.record_id && c.rx?.items?.length ? 200 : 280 }}>
            <h2 style={{ margin: 0, fontSize: 18, fontWeight: 600, color: C.text }}>{c.voice?.record_id && c.rx?.items?.length ? 'Or say it again' : 'Now the prescription'}</h2>
            <div style={{ fontSize: 14, lineHeight: 1.5, color: C.muted, textAlign: 'center', maxWidth: 270 }}>Say the medicines and doses. I will write them and make the PDF.</div>
            <MicWaves>
              <Link to={`/doctor/c/${cid}/rx?listen=1`} aria-label="Speak the prescription" data-testid="docafter-speak"
                style={{ position: 'relative', width: 96, height: 96, borderRadius: 48, background: C.green, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                <Icon name="mic" size={42} color={C.white} />
              </Link>
            </MicWaves>
            <div style={{ fontSize: 17, fontWeight: 600 }}>Speak the prescription</div>
          </div>

          <div style={{ display: 'flex', gap: 12 }}>
            <Link to={`/doctor/c/${cid}/type`} data-testid="docafter-type" style={{ ...sideBtn, color: C.dark }}>Type it instead</Link>
            <Link to={`/doctor/c/${cid}/no-rx`} data-testid="docafter-norx" style={{ ...sideBtn, color: C.muted }}>No medicines</Link>
          </div>
        </>
      )}
    </Screen>
  );
}
