// DocRx (/doctor/c/:cid/rx[?listen=1]): the doctor says the prescription; Aarogya writes it down (POST rx/voice).
// Items with edit links, Add a medicine, Say it again, Looks right → DocPdf.
import React, { useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { C, Screen, Spacer, PrimaryButton, SecondaryButton, Icon, ListeningBars, Spinner, ErrorBox, medName, rxCompact } from '../../ui/index.js';
import { useResource } from '../../api.js';
import { CONSULT_LIVE, Gate, Header, SentLine, afterPath, firstName, noteStyle, pdfPath, useDoctorVoice } from './common.jsx';

const SAID_KEY = (cid) => `aarogya.rxsaid.${cid}`;
function readSaid(cid) {
  try { return sessionStorage.getItem(SAID_KEY(cid)) || ''; } catch { return ''; }
}
function writeSaid(cid, text) {
  try { sessionStorage.setItem(SAID_KEY(cid), text || ''); } catch { /* private mode */ }
}

/** "Fever and cold · 2 days" */
function subLine(intake) {
  const i = intake || {};
  return [i.concern, i.since].filter(Boolean).join(' · ');
}

/** What Aarogya could not be sure of when it wrote the draft from the call. Signing is the doctor's confirmation. */
export function ToConfirm({ c }) {
  const v = c?.voice;
  if (!v || c.status === 'sent') return null;
  const points = [...(v.toConfirm || []), ...(v.stopped || []).map((n) => `You said to stop ${n}. It is not on this prescription.`)];
  const fixes = (v.corrections || []).map((x) => `${x.what_was_known} → ${x.right_fact || x.what_doctor_said}`);
  if (!points.length && !fixes.length && !(v.unanswered || []).length) return null;
  const box = { display: 'flex', flexDirection: 'column', gap: 6, padding: 14, borderRadius: 14, fontSize: 14, lineHeight: 1.5 };
  return (
    <div data-testid="voice-confirm" style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
      {points.length ? (
        <div style={{ ...box, background: C.dangerTint, color: C.text }}>
          <div style={{ fontWeight: 600, color: C.dangerText }}>Check before you send</div>
          {points.map((t) => <div key={t}>{t}</div>)}
        </div>
      ) : null}
      {fixes.length ? (
        <div style={{ ...box, background: C.tint }}>
          <div style={{ fontWeight: 600 }}>You corrected the patient's record</div>
          {fixes.map((t) => <div key={t}>{t}</div>)}
        </div>
      ) : null}
      {(v.unanswered || []).length ? (
        <div style={{ ...box, background: C.tint }}>
          <div style={{ fontWeight: 600 }}>The patient asked, and it was not answered</div>
          {v.unanswered.map((t) => <div key={t}>{t}</div>)}
        </div>
      ) : null}
    </div>
  );
}

export function MedicineRow({ item, i, editTo, testid }) {
  return (
    <div data-testid={testid} style={{ display: 'flex', alignItems: 'center', gap: 12, padding: 14, border: `1px solid ${C.border}`, borderRadius: 14 }}>
      <span aria-hidden="true" style={{ width: 32, height: 32, borderRadius: 16, background: C.tint2, color: C.dark, fontSize: 15, fontWeight: 600, display: 'flex',
        alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>{i + 1}</span>
      <div style={{ flexGrow: 1, minWidth: 0, display: 'flex', flexDirection: 'column', gap: 2 }}>
        <div style={{ fontSize: 16, fontWeight: 600 }}>{medName(item)}</div>
        <div style={{ fontSize: 14, color: C.muted }}>{rxCompact(item)}</div>
        {/* From the voice draft: a name that may be misheard, or a time or number of days nobody said. */}
        {item.unclear ? (
          <div data-testid={testid ? `${testid}-check` : undefined} style={{ fontSize: 13, lineHeight: 1.4, fontWeight: 600, color: C.dangerText }}>
            Please check: {item.doubt || 'this was not heard clearly.'}
          </div>
        ) : null}
        {item.said ? <div style={{ fontSize: 13, lineHeight: 1.4, color: C.muted }}>You said: “{item.said}”</div> : null}
      </div>
      {editTo ? (
        <Link to={editTo} state={{ fromList: true }} aria-label={`Edit medicine ${i + 1}`} data-testid={testid ? `${testid}-edit` : undefined}
          style={{ width: 44, height: 44, borderRadius: 22, border: `1px solid ${C.border}`, background: C.white, display: 'flex', alignItems: 'center', justifyContent: 'center',
            padding: 0, flexShrink: 0, boxSizing: 'border-box', textDecoration: 'none' }}>
          <Icon name="edit" size={18} />
        </Link>
      ) : null}
    </div>
  );
}

export default function DocRx() {
  const { cid } = useParams();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const listenAsked = params.get('listen') === '1';
  const { data: c, error, refetch, setData } = useResource(`/api/consults/${cid}`, { live: CONSULT_LIVE });
  const [said, setSaid] = useState(() => readSaid(cid));
  const started = useRef(false);

  const voice = useDoctorVoice(`/api/doctor/consults/${cid}/rx/voice`, {
    maxMs: 45000,
    onResult: (out) => {
      if (out?.consult) setData(out.consult);
      setSaid(out?.text || '');
      writeSaid(cid, out?.text || '');
      // Drop ?listen so a refresh does not record again.
      navigate(`/doctor/c/${cid}/rx`, { replace: true });
    },
  });

  useEffect(() => {
    if (!listenAsked || !c || started.current) return;
    if (c.status === 'sent') return;
    started.current = true;
    setSaid('');
    voice.start();
  }, [listenAsked, c, voice]);

  if (!c) return <Gate c={c} error={error} refetch={refetch} back={`/doctor/c/${cid}/after`} />;

  const name = firstName(c.patient);
  const items = c.rx?.items || [];
  const advice = c.rx?.advice || '';
  const back = afterPath(c, cid);
  const listening = voice.listening || (listenAsked && voice.state === 'idle' && c.status !== 'sent');
  const thinking = voice.thinking;
  const busy = listening || thinking;
  const sent = c.status === 'sent';
  const here = encodeURIComponent(`/doctor/c/${cid}/rx`);

  const sayAgain = () => {
    started.current = false;
    navigate(`/doctor/c/${cid}/rx?listen=1`, { replace: true });
  };

  return (
    <Screen testid="docrx" gap={14}>
      <Header back={back} title={`Prescription for ${name}`} sub={subLine(c.intake)} />

      {listening || thinking || said ? (
        <div data-testid="docrx-voice" style={{ display: 'flex', flexDirection: 'column', gap: 8, padding: '14px 16px', borderRadius: 16, background: C.tint, border: `1px solid ${C.border}` }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            {thinking ? <Spinner size={24} /> : <ListeningBars count={5} height={28} />}
            <div style={{ fontSize: 15, fontWeight: 600, color: C.dark, flexGrow: 1 }}>{listening ? 'Listening…' : thinking ? 'Writing it down…' : 'What you said'}</div>
            {listening ? (
              <button type="button" onClick={voice.stop} data-testid="docrx-done"
                style={{ height: 44, padding: '0 16px', borderRadius: 22, border: 0, background: C.primary, color: C.white, fontFamily: 'inherit', fontSize: 15, fontWeight: 600 }}>
                Done
              </button>
            ) : null}
          </div>
          <div data-testid="docrx-said" style={{ fontSize: 15, lineHeight: 1.6 }}>
            {listening ? 'Say each medicine with its strength, how often, food and for how many days.' : thinking ? '' : `“${said}”`}
          </div>
        </div>
      ) : null}
      {voice.error ? <ErrorBox error={voice.error} onRetry={sayAgain} /> : null}

      {!busy ? (
        <>
          <ToConfirm c={c} />
          <h2 style={{ margin: 0, fontSize: 16, fontWeight: 600, color: C.text }}>What I wrote down</h2>
          {items.length ? items.map((it, i) => (
            <MedicineRow key={`${i}-${it.name}`} item={it} i={i} editTo={sent ? null : `/doctor/c/${cid}/rx/${i}?back=${here}`} testid={`docrx-item-${i}`} />
          )) : (
            <div data-testid="docrx-empty" style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 4, padding: '20px 16px', border: `1px dashed ${C.input}`, borderRadius: 14, textAlign: 'center' }}>
              <div style={{ fontSize: 15, fontWeight: 600 }}>No medicines yet</div>
              <div style={{ fontSize: 14, color: C.muted }}>Say them again, or add each one with its dose and days.</div>
            </div>
          )}
          {advice ? (
            <div style={{ display: 'flex', alignItems: 'center', gap: 12, padding: '12px 14px', borderRadius: 14, background: C.tint }}>
              <div style={{ flexGrow: 1, display: 'flex', flexDirection: 'column', gap: 2 }}>
                <div style={{ fontSize: 13, color: C.muted }}>Advice</div>
                <div data-testid="docrx-advice" style={{ fontSize: 15 }}>{advice}</div>
              </div>
            </div>
          ) : null}
          {!sent ? (
            <Link to={`/doctor/c/${cid}/rx/new?back=${here}`} state={{ fromList: true }} data-testid="docrx-add"
              style={{ alignSelf: 'flex-start', height: 48, display: 'flex', alignItems: 'center', gap: 8, fontSize: 15, fontWeight: 600, color: C.dark, textDecoration: 'underline' }}>
              <Icon name="plus" size={18} />Add a medicine
            </Link>
          ) : null}
        </>
      ) : null}

      <Spacer />
      <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
        {sent ? <SentLine /> : <div style={noteStyle}>Please check every dose. Nothing is sent until you approve.</div>}
        <PrimaryButton to={pdfPath(c, cid)} disabled={busy || (!items.length && !sent)} testid="docrx-ok">{sent ? 'See the prescription' : 'Looks right, make the PDF'}</PrimaryButton>
        {!sent ? <SecondaryButton onClick={sayAgain} disabled={busy} testid="docrx-again">Say it again</SecondaryButton> : null}
      </div>
    </Screen>
  );
}
