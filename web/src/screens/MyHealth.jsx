// `/me` My health, the patient side (SPEC_V3): sign in with phone + demo code, then today's medicines, the next
// check-in call, the open visit pass, prescriptions, past visits and "Talk to Aarogya" (/me/talk). Polls /api/me;
// when the server says a check-in is ringing, the incoming-call screen comes up.
import { lazy, Suspense, useCallback, useEffect, useState } from 'react';
import { deviceLanguage, getChoice, useChoice } from '../lib/langChoice.js';
import { api } from '../api/index.js';
import { auth, useAuth } from '../api/auth.js';
import { navigate } from '../lib/router.js';
import { TopBar } from '../patient/talk.jsx';
import SignIn from '../me/SignIn.jsx';
import Home from '../me/Home.jsx';
import { PatientLive } from './Patient.jsx';

const CheckinCall = lazy(() => import('../patient/CheckinCall.jsx'));
const POLL_MS = 5000;

export default function MyHealth({ path }) {
  const session = useAuth('patient');
  const [ready, setReady] = useState(() => !new URLSearchParams(location.search).get('as'));
  const [voice, setVoice] = useState(true);
  useEffect(() => {
    api.health().then((h) => setVoice(Boolean(h.voiceAI))).catch(() => {});
    const as = new URLSearchParams(location.search).get('as');
    if (!as) return;
    // Demo switcher: sign in as the demo patient with the demo code.
    (async () => {
      if (auth.patient()?.phone !== as) {
        try {
          const { demoCode } = await api.patientOtp(as);
          const out = await api.patientLogin(as, demoCode);
          auth.signIn('patient', { token: out.token, patient: out.patient });
        } catch {
          /* the sign-in screen */
        }
      }
      navigate(location.pathname, { replace: true });
      setReady(true);
    })();
  }, []);

  if (!ready) return <div className="world min-h-[100dvh]" />;
  const choice = useChoice();
  const lang = choice || session?.patient?.language || rememberedLanguage();
  if (session?.token && path === '/me/talk') {
    return <PatientLive known language={lang} onExit={() => navigate('/me')} />;
  }
  return (
    <div className="world min-h-[100dvh]">
      <div className="mx-auto flex min-h-[100dvh] max-w-[34rem] flex-col px-4 pb-[max(1rem,env(safe-area-inset-bottom))] md:max-w-[44rem] land:max-w-[72rem] land:px-8">
        <TopBar language={lang} home="/" homeLang={lang} onHome={() => navigate('/')} />
        {session?.token ? <Signed lang={lang} voice={voice} /> : <SignIn lang={lang} voice={voice} />}
      </div>
    </div>
  );
}

function rememberedLanguage() {
  try {
    return localStorage.getItem('aarogya.lang') || deviceLanguage();
  } catch {
    return deviceLanguage();
  }
}

function Signed({ lang, voice }) {
  const [data, setData] = useState(null);
  const [error, setError] = useState(false);
  const [declined, setDeclined] = useState(null); // the ringing check-in the patient said "Later" to
  const [call, setCall] = useState(null);

  const load = useCallback(() => {
    api.me().then((d) => {
      setData(d);
      setError(false);
      if (d?.patient?.language && d.patient.language !== auth.patient()?.language) auth.update('patient', { patient: { ...auth.patient(), ...d.patient } });
    }).catch(() => setError(true));
  }, []);
  useEffect(() => {
    load();
    const id = setInterval(load, POLL_MS);
    window.addEventListener('aarogya:refresh-me', load);
    return () => {
      clearInterval(id);
      window.removeEventListener('aarogya:refresh-me', load);
    };
  }, [load]);

  const ring = data?.ringing;
  const ringingRx = ring && (data.medicines || []).concat(data.prescriptions || []).find((m) => m.prescriptionId === ring.prescriptionId);
  const showCall = call || (ring && ring.checkinId !== declined && !call);
  const language = getChoice() || data?.patient?.language || lang;

  return (
    <>
      <Home data={data} error={error} lang={language} onDose={async (rxId, slot) => { await api.dose(rxId, slot, 'taken').catch(() => {}); load(); }} onTalk={() => navigate('/me/talk')} onSignOut={() => { api.patientLogout(); auth.signOut('patient'); }} onRetry={load} />
      {showCall && (
        <Suspense fallback={null}>
          <CheckinCall
            key={(call || ring).checkinId || 'call'}
            rx={(call || {}).rx || ringingRx}
            language={language}
            begin={() => {
              setCall({ ...ring, rx: ringingRx });
              return api.answerCheckin(ring.prescriptionId);
            }}
            send={(payload) => api.checkinTurn(payload, 'patient')}
            onLater={() => {
              setDeclined(ring?.checkinId);
              api.ringLater();
            }}
            onClose={() => {
              setDeclined(ring?.checkinId);
              setCall(null);
              load();
            }}
          />
        </Suspense>
      )}
    </>
  );
}
