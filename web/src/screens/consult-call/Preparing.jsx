// Preparing (wireframe Preparing.dc.html): call over, the doctor is writing the prescription. Steps follow the
// consult status live; the button opens the result once the doctor has signed (rx.ready).
import React, { useEffect, useState } from 'react';
import { useParams } from 'react-router-dom';
import { api, enablePush, useLive } from '../../api.js';
import { C, Screen, Spacer, NurseSays, Icon, DoneMark, PrimaryButton, durationWords } from '../../ui/index.js';
import { CallStyles, Dots, useConsult, Gate, buzz } from './parts.jsx';

function Step({ done, title, sub, testid }) {
  return (
    <div data-testid={testid} data-done={done ? 'true' : 'false'} style={{ display: 'flex', alignItems: 'flex-start', gap: 12 }}>
      {done ? <DoneMark size={24} /> : (
        <span role="img" aria-label="In progress" style={{ width: 24, height: 24, display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}><Dots /></span>
      )}
      <div style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
        <div style={{ fontSize: 15, fontWeight: 600 }}>{title}</div>
        <div style={{ fontSize: 14, color: C.muted }}>{sub}</div>
      </div>
    </div>
  );
}

function RateStars({ value, onPick }) {
  return (
    <div role="radiogroup" aria-label="Rating" style={{ display: 'flex', justifyContent: 'center', gap: 4 }}>
      {[1, 2, 3, 4, 5].map((n) => {
        const on = n <= value;
        return (
          <button key={n} type="button" role="radio" aria-checked={n === value} aria-label={`Rate ${n} out of 5`} data-testid={`preparing-rate-${n}`} onClick={() => onPick(n)}
            style={{ width: 52, height: 52, border: 0, background: 'transparent', padding: 0, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
            <svg width="36" height="36" viewBox="0 0 24 24" fill={on ? C.star : '#FFFFFF'} stroke={on ? C.star : C.starLine} strokeWidth="1.4" strokeLinejoin="round" aria-hidden="true">
              <path d="M12 3l2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.9 1-6.1L3.2 9.5l6.1-.9z" />
            </svg>
          </button>
        );
      })}
    </div>
  );
}

function PreparingView({ c }) {
  const doctor = c.doctor || {};
  const visit = c.type === 'visit';
  const [rating, setRating] = useState(c.rating || 0);
  const [rateError, setRateError] = useState(null);
  const ready = c.status === 'sent';
  const recorded = ['drafting', 'sent'].includes(c.status) || !!c.call?.recordingUrl;
  const written = ['drafting', 'sent'].includes(c.status) && !!c.summary?.text;

  // Ask once for notifications, so "I will ring your phone when it is ready" is true.
  useEffect(() => { enablePush('patient'); }, []);
  // Buzz when the prescription lands while this screen is open.
  useLive(['rx.ready'], () => { buzz([200, 100, 200]); }, { consultId: c.id });

  const pick = async (n) => {
    setRating(n);
    setRateError(null);
    try { await api.post(`/api/consults/${c.id}/rate`, { stars: n }); } catch (e) { setRateError(e.message); }
  };

  const secs = c.call?.durationSec;
  return (
    <Screen testid="preparing-screen">
      <CallStyles />
      <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
        <DoneMark size={28} />
        <div style={{ display: 'flex', flexDirection: 'column' }}>
          <h1 style={{ margin: 0, fontSize: 20, fontWeight: 600, lineHeight: 1.3, color: C.text }}>{visit ? 'Visit ended' : 'Call ended'}</h1>
          <div style={{ fontSize: 13, color: C.muted }}>{secs ? `${durationWords(secs)} with ${doctor.name}` : `With ${doctor.name}`}</div>
        </div>
      </div>
      <NurseSays k="Preparing.writing" />
      <div style={{ display: 'flex', flexDirection: 'column', gap: 14, padding: 16, borderRadius: 16, background: C.tint }}>
        {c.standIn ? (
          <Step testid="preparing-step-recorded" done title="Demo call" sub="No doctor was on the line, so nothing was recorded" />
        ) : (
          <Step testid="preparing-step-recorded" done={recorded} title={visit ? 'Visit recorded' : 'Call recorded'} sub={recorded ? 'Saved for you' : 'Saving the recording'} />
        )}
        <Step testid="preparing-step-summary" done={written} title="Summary written" sub={c.standIn ? 'From what you told Aarogya' : 'From what the doctor said'} />
        <Step testid="preparing-step-signed" done={ready} title={ready ? 'Doctor signed it' : 'Doctor is checking it'} sub={ready ? 'Your prescription is ready' : 'Writing and signing your prescription'} />
      </div>
      <div style={{ display: 'flex', alignItems: 'center', gap: 12, padding: '12px 16px', borderRadius: 12, border: `1px solid ${C.border}` }}>
        <Icon name="bell" size={22} color={C.green} />
        <div style={{ flexGrow: 1, fontSize: 15, lineHeight: 1.4 }}>{ready ? 'It is ready. Open your summary below.' : 'About 2 minutes. I will ring your phone when it is ready.'}</div>
      </div>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 8, padding: 16, border: `1px solid ${C.border}`, borderRadius: 16, background: '#FFFFFF' }}>
        <div style={{ fontSize: 16, fontWeight: 600, textAlign: 'center' }}>How was the {visit ? 'visit' : 'call'} with {doctor.name}?</div>
        <RateStars value={rating} onPick={pick} />
        {rating > 0 ? <div data-testid="preparing-rated" style={{ fontSize: 13, lineHeight: 1.5, color: C.muted, textAlign: 'center' }}>Thank you. The doctor does not see who rated.</div> : null}
        {rateError ? <div role="alert" style={{ fontSize: 13, color: C.dangerText, textAlign: 'center' }}>{rateError}</div> : null}
      </div>
      <Spacer />
      <PrimaryButton to={ready ? `/c/${c.id}` : undefined} disabled={!ready} testid="preparing-open">It is ready, open my summary</PrimaryButton>
    </Screen>
  );
}

export default function Preparing() {
  const { cid } = useParams();
  const res = useConsult(cid);
  return <Gate res={res}>{(c) => <PreparingView c={c} />}</Gate>;
}
