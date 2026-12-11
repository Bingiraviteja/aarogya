// AfterCall (type call) and VisitDone (type visit): the signed result of a consultation.
// Summary + recording + transcript link, prescription card (buy / reminders), see the doctor again,
// and the top mic: say what you need → proposal → book.
import React, { useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { api, fileUrl, enablePush } from '../../api.js';
import { useVoiceInput } from '../../voice/useVoiceInput.js';
import { useNurse, learnLanguage } from '../../i18n/index.js';
import { consultLink } from '../../links.js';
import {
  C, Screen, Spacer, Icon, Logo, DoneMark, AudioPlayer, Toast, ListeningBars, PrimaryButton, SecondaryButton, rxWhen, medName,
  formatDate, slotLabel, tomorrowAt,
} from '../../ui/index.js';
import { useConsult, Gate, SignedOnly, whenLine, timesWords, useLocalReminders } from './parts.jsx';

const smallBtn = {
  width: '100%', height: 52, borderRadius: 12, display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 8, padding: 0, fontSize: 14,
  fontWeight: 600, whiteSpace: 'nowrap', boxSizing: 'border-box', textDecoration: 'none', fontFamily: 'inherit',
};
const againTile = {
  flex: 1, minWidth: 0, height: 88, borderRadius: 14, border: `1px solid ${C.green}`, background: C.tint, display: 'flex', flexDirection: 'column',
  alignItems: 'center', justifyContent: 'center', gap: 6, fontSize: 13, fontWeight: 600, color: C.dark, textAlign: 'center', boxSizing: 'border-box',
  textDecoration: 'none', fontFamily: 'inherit', padding: 0, cursor: 'pointer',
};

function VoiceSheet({ c, onClose }) {
  const n = useNurse();
  const navigate = useNavigate();
  const doctor = c.doctor || {};
  const [step, setStep] = useState('listening'); // listening | thinking | proposal | answer | booked | error
  const [result, setResult] = useState(null);
  const [booking, setBooking] = useState(false);
  const [error, setError] = useState(null);
  const [booked, setBooked] = useState(null);
  const v = useVoiceInput({
    task: 'aftercall',
    maxMs: 6000,
    onResult: (out) => {
      if (out?.text) learnLanguage(out.text);
      setResult(out);
      if (out?.intent === 'book' || out?.intent === 'callback' || out?.at) setStep('proposal');
      else setStep('answer');
    },
  });
  const started = useRef(false);
  useEffect(() => {
    if (started.current) return;
    started.current = true;
    v.start();
  }, [v]);
  useEffect(() => {
    if (v.state === 'thinking') setStep('thinking');
    if (v.state === 'error') { setStep('error'); setError(v.error?.message || 'Could not hear that'); }
  }, [v.state, v.error]);

  const isCallback = result?.intent === 'callback';
  const at = result?.at ? new Date(result.at) : tomorrowAt(9, 0);

  const confirm = async () => {
    setBooking(true);
    setError(null);
    try {
      if (isCallback) {
        const f = await api.post(`/api/consults/${c.id}/follow-up`, { type: 'call' });
        navigate(`/c/${f.id}/consent`);
        return;
      }
      const a = await api.post(`/api/consults/${c.id}/schedule`, { at: at.toISOString() });
      setBooked(a);
      setStep('booked');
    } catch (e) {
      setError(e.message);
    } finally {
      setBooking(false);
    }
  };

  return (
    <div style={{ position: 'fixed', inset: 0, zIndex: 60, background: 'rgba(18, 38, 26, 0.45)', display: 'flex', flexDirection: 'column', justifyContent: 'flex-end' }}
      onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div role="dialog" aria-label="Ask Aarogya" data-testid="voice-sheet"
        style={{ width: '100%', maxWidth: 480, margin: '0 auto', boxSizing: 'border-box', background: '#FFFFFF', borderRadius: '24px 24px 0 0', padding: '20px 24px calc(24px + env(safe-area-inset-bottom))', display: 'flex', flexDirection: 'column', gap: 14 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <Logo size={28} label="Aarogya" />
          <div style={{ flexGrow: 1, fontSize: 15, fontWeight: 600, color: C.dark }}>Aarogya · about {doctor.name}</div>
          <button type="button" aria-label="Close" data-testid="voice-close" onClick={onClose}
            style={{ width: 44, height: 44, borderRadius: 22, border: `1px solid ${C.border}`, background: '#FFFFFF', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 0 }}>
            <Icon name="close" size={18} color={C.muted} />
          </button>
        </div>
        {step === 'listening' || step === 'thinking' ? (
          <button type="button" data-testid="voice-stop" aria-label={step === 'listening' ? 'Stop listening' : 'Working'} onClick={() => { if (v.listening) v.stop(); }}
            style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 10, padding: '12px 0', border: 0, background: 'transparent', fontFamily: 'inherit', color: C.text }}>
            <ListeningBars />
            <div style={{ fontSize: 18, fontWeight: 600, color: C.dark }}>{step === 'listening' ? 'Listening…' : 'Thinking…'}</div>
            <div style={{ fontSize: 14, lineHeight: 1.6, color: C.muted, textAlign: 'center' }}>
              “Book an appointment tomorrow morning”<br />“What are these medicines for?”<br />“Ask the doctor to call me”
            </div>
          </button>
        ) : null}
        {step === 'proposal' ? (
          <>
            {result?.text ? <div data-testid="voice-heard" style={{ alignSelf: 'flex-end', maxWidth: 280, padding: '10px 14px', borderRadius: '14px 14px 4px 14px', background: C.tint2, fontSize: 16, lineHeight: 1.5 }}>{result.text}</div> : null}
            <div style={{ display: 'flex', flexDirection: 'column', gap: 2, padding: '14px 16px', borderRadius: 16, background: C.tint, border: `1px solid ${C.border}` }}>
              <div style={{ fontSize: 13, color: C.muted }}>Call with {doctor.name}</div>
              <div data-testid="voice-when" style={{ fontSize: 22, fontWeight: 600 }}>{isCallback ? 'As soon as possible' : slotLabel(at)}</div>
              <div style={{ fontSize: 14, color: C.muted }}>{n('AfterCall.bookAsk')}</div>
            </div>
            {error ? <div role="alert" style={{ fontSize: 14, color: C.dangerText }}>{error}</div> : null}
            <div style={{ display: 'flex', gap: 12 }}>
              <PrimaryButton size="md" onClick={confirm} loading={booking} testid="voice-confirm" style={{ flex: 1 }}>Yes, book it</PrimaryButton>
              <SecondaryButton to={`/c/${c.id}/schedule`} testid="voice-another" style={{ flex: 1 }}>Another time</SecondaryButton>
            </div>
          </>
        ) : null}
        {step === 'answer' ? (
          <>
            {result?.text ? <div style={{ alignSelf: 'flex-end', maxWidth: 280, padding: '10px 14px', borderRadius: '14px 14px 4px 14px', background: C.tint2, fontSize: 16, lineHeight: 1.5 }}>{result.text}</div> : null}
            <div data-testid="voice-answer" style={{ alignSelf: 'flex-start', maxWidth: 290, padding: '10px 14px', border: `1px solid ${C.border}`, borderRadius: '14px 14px 14px 4px', fontSize: 16, lineHeight: 1.5 }}>
              {result?.answer || 'I can book an appointment, ask the doctor to call you, or tell you about your medicines.'}
            </div>
            <div style={{ display: 'flex', gap: 12 }}>
              <SecondaryButton onClick={() => { setResult(null); setStep('listening'); v.start(); }} testid="voice-again" style={{ flex: 1 }}>Say it again</SecondaryButton>
              <SecondaryButton onClick={onClose} style={{ flex: 1 }}>Done</SecondaryButton>
            </div>
          </>
        ) : null}
        {step === 'error' ? (
          <>
            <div role="alert" style={{ fontSize: 15, color: C.dangerText, textAlign: 'center' }}>{error}</div>
            <SecondaryButton onClick={() => { setError(null); setStep('listening'); v.start(); }}>Try again</SecondaryButton>
          </>
        ) : null}
        {step === 'booked' ? (
          <>
            <div data-testid="voice-booked" style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 6, padding: '8px 0', textAlign: 'center' }}>
              <DoneMark size={48} />
              <div style={{ fontSize: 20, fontWeight: 600 }}>Appointment booked</div>
              <div style={{ fontSize: 15, color: C.muted }}>{slotLabel(booked?.at || at)} · I will ring you 5 minutes before</div>
            </div>
            <SecondaryButton onClick={onClose} testid="voice-done">Done</SecondaryButton>
          </>
        ) : null}
      </div>
    </div>
  );
}

function ResultView({ c, refetch }) {
  const navigate = useNavigate();
  const doctor = c.doctor || {};
  const visit = c.type === 'visit';
  const rx = c.rx || {};
  const items = rx.noMedicines ? [] : rx.items || [];
  const days = items.length ? Math.max(...items.map((i) => Number(i.days) || 0)) : 0;
  const [reminder, setReminder] = useState(c.reminder);
  const [toast, setToast] = useState(false);
  const [voice, setVoice] = useState(false);
  const [busy, setBusy] = useState(null);
  const [error, setError] = useState(null);
  useEffect(() => { setReminder(c.reminder); }, [c.reminder]);
  useLocalReminders(reminder);
  const isSet = !!(reminder && reminder.on);

  const setReminders = async () => {
    setBusy('remind');
    setError(null);
    try {
      const doc = await api.post(`/api/consults/${c.id}/reminders`, { on: true });
      setReminder(doc);
      setToast(true);
      enablePush('patient');
      refetch();
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(null);
    }
  };

  const callBack = async () => {
    setBusy('callback');
    setError(null);
    try {
      const f = await api.post(`/api/consults/${c.id}/follow-up`, { type: 'call' });
      navigate(`/c/${f.id}/consent`);
    } catch (e) {
      setError(e.message);
      setBusy(null);
    }
  };

  const summary = c.summary?.patientText || c.summary?.text;
  return (
    <Screen gap={12} testid={visit ? 'visitdone-screen' : 'aftercall-screen'}>
      <Toast show={toast} title="Reminders set" sub={reminder ? `${timesWords(reminder.times)} · for ${reminder.days || days} day${(reminder.days || days) === 1 ? '' : 's'}` : ''} onHide={() => setToast(false)} />
      {voice ? <VoiceSheet c={c} onClose={() => { setVoice(false); refetch(); }} /> : null}
      <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
        <Link to="/" aria-label="Back to home" data-testid="result-back"
          style={{ width: 48, height: 48, borderRadius: 24, border: `1px solid ${C.border}`, background: '#FFFFFF', display: 'flex', alignItems: 'center', justifyContent: 'center', boxSizing: 'border-box', flexShrink: 0 }}>
          <Icon name="back" size={22} />
        </Link>
        {doctor.photo ? (
          <img src={doctor.photo} alt={`Photo of ${doctor.name}`} style={{ width: 44, height: 44, borderRadius: 22, objectFit: 'cover', objectPosition: 'center top', background: C.tint, flexShrink: 0 }} />
        ) : (
          <span aria-hidden="true" style={{ width: 44, height: 44, borderRadius: 22, background: C.tint2, display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
            <Icon name="user" size={22} />
          </span>
        )}
        <div style={{ flexGrow: 1, minWidth: 0, display: 'flex', flexDirection: 'column' }}>
          <h1 style={{ margin: 0, fontSize: 17, fontWeight: 600, lineHeight: 1.3, color: C.text }}>{doctor.name}</h1>
          <div style={{ fontSize: 13, color: C.muted }}>{visit && c.hospital ? `${doctor.specialty} · ${c.hospital.name}` : doctor.specialty}</div>
        </div>
        <button type="button" aria-label="Ask Aarogya by voice" data-testid="result-mic" onClick={() => setVoice(true)}
          style={{ width: 48, height: 48, borderRadius: 24, border: 0, background: C.green, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 0, flexShrink: 0 }}>
          <Icon name="mic" size={24} color="#FFFFFF" />
        </button>
      </div>
      <div data-testid="result-when" style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 14, color: C.text }}>
        <Icon name="clock" size={16} color={C.green} />{whenLine(c)}
      </div>
      {c.status !== 'sent' ? (
        <Link to={consultLink(c)} data-testid="result-not-ready" style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '12px 14px', borderRadius: 12, background: C.tint, fontSize: 15, color: C.text, textDecoration: 'none' }}>
          <Icon name="clock" size={20} color={C.green} />
          <span style={{ flexGrow: 1 }}>The doctor has not signed this yet.</span>
          <span style={{ fontWeight: 600, color: C.dark, textDecoration: 'underline' }}>See status</span>
        </Link>
      ) : null}
      <div style={{ display: 'flex', flexDirection: 'column', gap: 10, padding: 14, border: `1px solid ${C.border}`, borderRadius: 14, background: '#FFFFFF' }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
          <h2 style={{ margin: 0, fontSize: 15, fontWeight: 600, color: C.text }}>Summary</h2>
          {c.summary?.approved ? (
            <div style={{ display: 'flex', alignItems: 'center', gap: 4, fontSize: 12, color: C.dark, fontWeight: 600 }}><DoneMark size={14} />Approved by doctor</div>
          ) : null}
        </div>
        <div data-testid="result-summary" style={{ fontSize: 14, lineHeight: 1.6 }}>{summary || 'The doctor has not written a summary yet.'}</div>
        {(c.consent?.record === false || c.standIn) && !c.call?.recordingUrl ? null : (
          <AudioPlayer src={fileUrl(c.call?.recordingUrl)} label={visit ? 'Visit recording' : 'Call recording'} fallbackSec={c.call?.durationSec} testid="result-play" />
        )}
        {c.call?.transcript?.length ? (
          <Link to={`/c/${c.id}/transcript`} data-testid="result-transcript" style={{ alignSelf: 'flex-start', height: 44, display: 'flex', alignItems: 'center', fontSize: 14, fontWeight: 600, color: C.dark, textDecoration: 'underline' }}>Read full transcript</Link>
        ) : null}
      </div>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 14, padding: 16, border: `1px solid ${C.border}`, borderRadius: 14, background: '#FFFFFF' }}>
        <Link to={`/c/${c.id}/rx`} data-testid="result-rx" style={{ display: 'flex', alignItems: 'center', gap: 12, color: C.text, textDecoration: 'none' }}>
          <span aria-hidden="true" style={{ width: 36, height: 44, borderRadius: 8, background: C.danger, color: '#FFFFFF', fontSize: 11, fontWeight: 600, display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>PDF</span>
          <span style={{ flexGrow: 1, display: 'flex', flexDirection: 'column', gap: 1 }}>
            <span style={{ fontSize: 15, fontWeight: 600 }}>Prescription</span>
            <span style={{ fontSize: 13, color: C.muted }}>
              {items.length ? `${items.length} medicine${items.length === 1 ? '' : 's'}${days ? ` · ${days} day${days === 1 ? '' : 's'}` : ''}` : 'No medicines'}
              {rx.signedAt ? ` · ${formatDate(rx.signedAt)}` : ''}
            </span>
          </span>
          <Icon name="chevron" size={20} />
        </Link>
        {items.length ? (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10, padding: '12px 14px', borderRadius: 12, background: C.tint }}>
            {items.map((it, i) => (
              <div key={i} style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                <span aria-hidden="true" style={{ width: 26, height: 26, borderRadius: 13, background: C.tint2, color: C.dark, fontSize: 13, fontWeight: 600, display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>{i + 1}</span>
                <div style={{ flexGrow: 1, minWidth: 0, fontSize: 14, fontWeight: 600, whiteSpace: 'nowrap' }}>{medName(it)}</div>
                <div style={{ fontSize: 13, color: C.muted, whiteSpace: 'nowrap' }}>{rxWhen(it)}</div>
              </div>
            ))}
          </div>
        ) : null}
        {items.length && c.status === 'sent' ? (
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: 10 }}>
            <Link to={`/buy/location?cid=${c.id}`} data-testid="result-buy" style={{ ...smallBtn, background: C.primary, color: '#FFFFFF' }}>
              <Icon name="cart" size={20} color="#FFFFFF" />Buy medicines
            </Link>
            {isSet ? (
              <Link to={`/reminders?cid=${c.id}`} data-testid="result-reminders" style={{ ...smallBtn, background: C.tint2, color: C.dark }}>
                <Icon name="bell" size={20} />Reminders set
              </Link>
            ) : (
              <button type="button" onClick={setReminders} disabled={busy === 'remind'} data-testid="result-set-reminder" style={{ ...smallBtn, border: `1px solid ${C.green}`, background: '#FFFFFF', color: C.dark }}>
                <Icon name="bell" size={20} />Set reminder
              </button>
            )}
          </div>
        ) : null}
      </div>
      {error ? <div role="alert" style={{ fontSize: 14, color: C.dangerText }}>{error}</div> : null}
      <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
        <h2 style={{ margin: 0, fontSize: 15, fontWeight: 600, color: C.text }}>See {doctor.name} again</h2>
        <div style={{ display: 'flex', gap: 8 }}>
          <button type="button" onClick={callBack} disabled={busy === 'callback'} data-testid="result-callback" style={againTile}>
            <Icon name="phone" size={22} />Call me back
          </button>
          <Link to={`/c/${c.id}/schedule`} data-testid="result-appointment" style={againTile}>
            <Icon name="clock" size={22} />Appointment
          </Link>
          <Link to={`/visit/hospitals?cid=${c.id}`} data-testid="result-hospital" style={againTile}>
            <Icon name="building" size={22} />Hospital visit
          </Link>
        </div>
      </div>
      {c.appointment && new Date(c.appointment.at) > new Date() ? (
        <div data-testid="result-appointment-booked" style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 14, color: C.dark }}>
          <DoneMark size={18} />Appointment booked · {slotLabel(c.appointment.at)}
        </div>
      ) : null}
      <Spacer />
      <div style={{ fontSize: 13, lineHeight: 1.5, color: C.muted, textAlign: 'center' }}>Tap the mic on top and just say what you need.</div>
    </Screen>
  );
}

export default function ConsultResult() {
  const { cid } = useParams();
  const res = useConsult(cid, ['consult.updated', 'rx.ready']);
  return <Gate res={res}>{(c) => <SignedOnly c={c}><ResultView c={c} refetch={res.refetch} /></SignedOnly>}</Gate>;
}
