// `/doctor` (DESIGN_V2 point 4): today's queue on the left, the selected patient on the right.
// The queue refreshes every 8 s; a patient who just finished talking to Aarogya slides in.
// Phones show the queue or the patient (with a back button); 768 px and up show both.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { api } from '../api/index.js';
import { BrandMark, ClinicScene, DoctorAvatar, Glyph, Kolam } from '../ui/index.js';
import { hasBrowserVoice } from '../lib/audio.js';
import { useInert, navigate } from '../lib/router.js';
import { auth, useAuth } from '../api/auth.js';
import DoctorSignIn, { demoSignIn } from '../doctor/SignIn.jsx';
import QueuePanel from '../doctor/QueuePanel.jsx';
import PatientView from '../doctor/PatientView.jsx';
import AlertsDrawer from '../doctor/AlertsDrawer.jsx';
import { todayLabel } from '../doctor/format.js';
import '../doctor/doctor.css';

const POLL_MS = 8000;
const wide = () => window.matchMedia('(min-width: 768px)').matches;
const visitFromUrl = () => new URLSearchParams(location.search).get('visit');

// What the doctor can expect from "Play brief", in their terms (never the vendor's name).
const VOICE_STATUS = {
  server: { label: 'Voice ready', icon: 'speaker', tone: 'bg-teal-soft text-teal-deep', title: 'Briefs play in Aarogya’s natural voice.', phone: null },
  browser: { label: 'Using this browser’s voice', icon: 'speaker', tone: 'bg-mari-soft text-mari-ink', title: 'The voice service is not set up on this server, so briefs play in this browser’s own voice.', phone: 'Briefs play in this phone’s own voice.' },
  none: { label: 'Voice unavailable', icon: 'volumeOff', tone: 'bg-coral-soft text-coral-ink', title: 'No voice is available here. Each brief is shown as text to read.', phone: 'No voice on this phone: read each brief below.' },
};

function NothingSelected({ empty }) {
  return (
    <div className="flex h-full min-h-[30rem] flex-col items-center justify-center px-6 py-10 text-center">
      {empty ? (
        <div className="w-full max-w-[26rem] overflow-hidden rounded-2xl shadow-3">
          <ClinicScene className="block h-auto w-full" />
        </div>
      ) : (
        <Kolam variant="seal" size={96} />
      )}
      <h2 className="mt-6 font-ui text-title text-ink">{empty ? 'No one is waiting right now' : 'Choose a patient to hear their brief'}</h2>
      <p className="mt-2 max-w-[28rem] text-body text-ink-2">
        {empty
          ? 'Patients routed to you appear here after they talk to Aarogya in their own language, each with a 30-second spoken brief.'
          : 'Each brief is about 30 seconds. Urgent patients are always at the top of the queue.'}
      </p>
    </div>
  );
}

// Signed out: the sign-in screen. A 401 on any doctor call clears the token, which brings it back.
export default function Doctor() {
  const session = useAuth('doctor');
  const [ready, setReady] = useState(() => !new URLSearchParams(location.search).get('as'));
  useEffect(() => {
    const as = new URLSearchParams(location.search).get('as');
    if (!as) return;
    demoSignIn(as).finally(() => {
      const url = new URL(location.href);
      url.searchParams.delete('as');
      history.replaceState(null, '', url.pathname + url.search);
      setReady(true);
    });
  }, []);
  if (!ready) return <div className="world min-h-[100dvh]" />;
  if (!session?.token) return <DoctorSignIn />;
  return <Desk key={session.doctor?.id} me={session.doctor || {}} />;
}

function UrgentCount() {
  const [u, setU] = useState(null);
  const [open, setOpen] = useState(false);
  useEffect(() => {
    const load = () => api.urgentCount().then(setU).catch(() => {});
    load();
    const id = setInterval(load, POLL_MS);
    return () => clearInterval(id);
  }, []);
  if (!u?.count) return null;
  return (
    <div className="relative">
      <button type="button" onClick={() => setOpen((o) => !o)} aria-expanded={open} className="flex h-10 items-center gap-1.5 rounded-full bg-red-soft px-3 text-caption font-extrabold text-red-deep shadow-[0_0_0_1.5px_#F2CFC8]">
        <Glyph name="alert" size={17} />
        <span className="hidden sm:inline">Urgent in clinic:</span> {u.count}
      </button>
      {open && (
        <div className="anim-rise absolute right-0 top-12 z-30 w-60 rounded-lg bg-paper p-2 shadow-3" role="dialog" aria-label="Urgent in clinic">
          <p className="px-2 pb-1 text-caption text-ink-3">Every doctor sees this, so no emergency is missed.</p>
          <ul>
            {u.items.map((it, i) => (
              <li key={i} className="flex items-center gap-2 rounded-[12px] px-2 py-1.5">
                <span className="rounded-full bg-red-deep px-2 py-0.5 text-caption font-extrabold text-white">{it.token}</span>
                <span className="text-body-sm font-bold text-ink-2">{it.department}</span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}

function Desk({ me }) {
  const [queue, setQueue] = useState(null);
  const [queueError, setQueueError] = useState(false);
  const [updatedAt, setUpdatedAt] = useState(null);
  const [details, setDetails] = useState({}); // visitId -> { factsEn, reasonEn } for the queue's reason line
  const [fresh, setFresh] = useState(() => new Set());
  const [alerts, setAlerts] = useState([]);
  const [selected, setSelectedRaw] = useState(visitFromUrl);
  const [drawer, setDrawer] = useState(false);
  const [serverVoice, setServerVoice] = useState(null); // null until /api/health answers
  const [browserVoice, setBrowserVoice] = useState(null);
  const [announce, setAnnounce] = useState('');
  const seen = useRef(null);
  const mainRef = useRef(null);
  const fetching = useRef(new Set());
  const layoutRef = useRef(null);
  const bellRef = useRef(null);
  useInert(layoutRef, drawer);
  const closeDrawer = useCallback(() => {
    setDrawer(false);
    requestAnimationFrame(() => bellRef.current?.focus());
  }, []);

  const setSelected = useCallback((id) => {
    setSelectedRaw(id);
    if (mainRef.current) mainRef.current.scrollTop = 0;
    const url = new URL(location.href);
    if (id) url.searchParams.set('visit', id);
    else url.searchParams.delete('visit');
    history.replaceState(null, '', url.pathname + url.search);
  }, []);

  const refresh = useCallback(() => {
    api
      .queue()
      .then((q) => {
        setQueue(q);
        setQueueError(false);
        setUpdatedAt(new Date().toISOString());
        const ids = q.map((r) => r.visitId);
        if (seen.current) {
          const added = q.filter((r) => !seen.current.has(r.visitId));
          if (added.length) {
            setFresh(new Set(added.map((r) => r.visitId)));
            setAnnounce(`New patient: ${added.map((r) => r.patient?.displayName || r.patient?.name || 'walk-in patient').join(', ')}`);
            setTimeout(() => setFresh(new Set()), 4000);
          }
        }
        seen.current = new Set(ids);
      })
      .catch(() => setQueueError(true));
    api.alerts().then(setAlerts).catch(() => {});
  }, []);

  useEffect(() => {
    const health = () =>
      api
        .health()
        .then((h) => setServerVoice(Boolean(h.voiceAI)))
        .catch(() => setServerVoice((v) => v ?? false));
    health();
    hasBrowserVoice().then(setBrowserVoice);
    refresh();
    const id = setInterval(refresh, POLL_MS);
    const hid = setInterval(health, 60000);
    return () => {
      clearInterval(id);
      clearInterval(hid);
    };
  }, [refresh]);

  // Each queue row's one-line reason ("Right knee pain · two years"): the server's `reasonLine`, or built from
  // the visit's English facts when the queue item has none.
  useEffect(() => {
    (queue || []).forEach((r) => {
      if (r.reasonLine || details[r.visitId] || fetching.current.has(r.visitId)) return;
      fetching.current.add(r.visitId);
      api
        .visit(r.visitId)
        .then((v) => setDetails((d) => ({ ...d, [r.visitId]: { factsEn: v.factsEn || [], reasonEn: v.reasonEn || null } })))
        .catch(() => {})
        .finally(() => fetching.current.delete(r.visitId));
    });
  }, [queue, details]);

  // On a laptop or tablet, open the first patient straight away.
  useEffect(() => {
    if (!queue?.length) return;
    if (selected && !queue.some((r) => r.visitId === selected)) setSelected(null);
    else if (!selected && wide()) setSelected(queue[0].visitId);
  }, [queue, selected, setSelected]);

  // The patient's language sets the script of the native name; older servers send alerts without it, so it is
  // borrowed from the queue then.
  const alertsWithLang = useMemo(
    () => alerts.map((a) => ({ ...a, language: a.language || (queue || []).find((r) => r.patient?.id === a.patient?.id)?.language || null })),
    [alerts, queue]
  );
  const openCount = alerts.filter((a) => !a.resolved).length;
  const voice = serverVoice === null || (!serverVoice && browserVoice === null) ? null : VOICE_STATUS[serverVoice ? 'server' : browserVoice ? 'browser' : 'none'];

  const resolveAlert = (a) => api.resolveAlert(a.id).then(refresh);
  const openAlertPatient = (a) => {
    // The patient's most recent visit in the queue (their prescriptions from every visit show there).
    const rows = (queue || []).filter((r) => r.patient?.id && r.patient.id === a.patient?.id);
    const latest = rows.sort((x, y) => String(y.createdAt).localeCompare(String(x.createdAt)))[0];
    setSelected(latest?.visitId || a.visitId);
    setDrawer(false);
  };

  return (
    <div className="ui-latin world flex h-[100dvh] flex-col font-ui text-ink">
      <div ref={layoutRef} className="flex min-h-0 flex-1 flex-col">
      {selected && (
        <a href="#patient" className="sr-only z-50 rounded-full bg-paper px-4 py-2 font-bold text-teal-deep shadow-2 focus:not-sr-only focus:fixed focus:left-4 focus:top-3">
          Skip to the patient
        </a>
      )}
      <header className="flex h-16 shrink-0 items-center gap-3 border-b border-line bg-paper/80 px-4 md:px-5">
        <button type="button" onClick={() => navigate('/')} aria-label="Aarogya home" className="flex items-center gap-2">
        <BrandMark size={30} />
        <div className="flex items-baseline gap-2">
          <span className="font-display text-[1.375rem] font-bold leading-none text-teal-deep">Aarogya</span>
          <span className="hidden font-ui text-[0.9375rem] font-bold text-ink-3 sm:inline">· Doctor</span>
        </div>
        </button>
        <span className="ml-3 hidden text-caption text-ink-3 lg:inline">{todayLabel()}</span>
        <div className="flex-1" />
        {voice && (
          <span className={`hidden h-9 items-center gap-1.5 rounded-full px-3 text-caption font-bold sm:inline-flex ${voice.tone}`} title={voice.title}>
            <Glyph name={voice.icon} size={17} />
            {voice.label}
          </span>
        )}
        <button
          ref={bellRef}
          type="button"
          onClick={() => setDrawer(true)}
          title="Medicine alerts"
          aria-label={`Medicine alerts${openCount ? `, ${openCount} open` : ''}`}
          className="relative grid h-12 w-12 place-items-center rounded-[14px] bg-white text-ink shadow-[0_0_0_1px_#D5EBDC] hover:text-teal-deep"
        >
          <Glyph name="bell" size={22} />
          {openCount > 0 && (
            <span className="absolute -right-1.5 -top-1.5 grid h-[22px] min-w-[22px] place-items-center rounded-full border-2 border-white bg-coral-ink px-1 text-[0.75rem] font-extrabold leading-none text-white">
              {openCount}
            </span>
          )}
        </button>
        <UrgentCount />
        <div className="hidden items-center gap-2.5 md:flex">
          <span className="h-10 w-10 overflow-hidden rounded-full shadow-[0_0_0_2px_#fff]">
            <DoctorAvatar gender={me.gender === 'm' ? 'm' : 'f'} size={40} />
          </span>
          <div className="max-w-[12rem] leading-tight">
            <p className="truncate text-[0.9375rem] font-bold text-ink">{me.name || 'Doctor'}</p>
            <p className="truncate text-[0.78125rem] font-semibold text-ink-3">{me.department || 'OPD'}</p>
          </div>
        </div>
        <button
          type="button"
          onClick={() => { api.doctorLogout(); auth.signOut('doctor'); }}
          title="Sign out"
          aria-label="Sign out"
          className="grid h-12 w-12 place-items-center rounded-[14px] bg-white text-ink-2 shadow-[0_0_0_1px_#D5EBDC] hover:text-coral-ink"
        >
          <Glyph name="logout" size={22} />
        </button>
      </header>

      {voice?.phone && (
        <div className="flex shrink-0 items-center gap-2 bg-mari-wash px-4 py-2 text-caption text-mari-ink sm:hidden">
          <Glyph name={voice.icon} size={16} />
          {voice.phone}
        </div>
      )}

      <div className="flex min-h-0 flex-1">
        <aside className={`${selected ? 'hidden md:block' : 'block'} w-full shrink-0 overflow-y-auto border-line bg-[rgba(255,255,255,.62)] md:w-[20.5rem] md:border-r lg:w-[21rem] xl:w-[22rem]`} aria-label="Today’s queue">
          <QueuePanel queue={queue} details={details} selectedId={selected} fresh={fresh} error={queueError} updatedAt={updatedAt} onSelect={setSelected} onRefresh={refresh} />
        </aside>
        <main ref={mainRef} id="patient" tabIndex={-1} className={`${selected ? 'block' : 'hidden md:block'} min-w-0 flex-1 overflow-y-auto`}>
          {selected ? (
            <PatientView
              key={selected}
              visitId={selected}
              serverVoice={Boolean(serverVoice)}
              alerts={alertsWithLang}
              onBack={() => setSelected(null)}
              onChanged={refresh}
              onResolveAlert={resolveAlert}
              me={me}
            />
          ) : (
            <NothingSelected empty={Boolean(queue) && !queue.length} />
          )}
        </main>
      </div>
      </div>
      <p className="sr-only" aria-live="polite">
        {announce}
      </p>

      {drawer && <AlertsDrawer alerts={alertsWithLang} onClose={closeDrawer} onOpen={openAlertPatient} onResolve={resolveAlert} />}
    </div>
  );
}
