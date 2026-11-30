// The selected patient: header + REASON strip, the brief player (hero), feedback, at a glance, their own
// words, prescriptions with check-ins and alerts, history, and the full record. Two columns from 1280 px
// wide; one column (in reading order) below that.
import { useCallback, useEffect, useState } from 'react';
import { api } from '../api/index.js';
import { Glyph } from '../ui/index.js';
import PatientHeader from './PatientHeader.jsx';
import BriefPlayer from './BriefPlayer.jsx';
import Feedback from './Feedback.jsx';
import { AtAGlance, OwnWords } from './Glance.jsx';
import History from './History.jsx';
import Prescriptions from './Prescriptions.jsx';
import FullRecord from './FullRecord.jsx';
import { useSpeaker } from '../lib/useSpeaker.js';

const latestCheckin = (checkins, rxId) => [...(checkins || [])].filter((c) => c.prescriptionId === rxId && c.status).sort((a, b) => String(a.createdAt).localeCompare(String(b.createdAt))).pop() || null;

// Prescriptions from every visit of this patient, each with its latest check-in status.
async function prescriptionsFor(visit, history) {
  const withRx = (history?.visits || []).filter((h) => h.prescriptions?.length && h.visitId !== visit.id);
  const others = await Promise.all(withRx.map((h) => api.visit(h.visitId).catch(() => null)));
  return [visit, ...others.filter(Boolean)].flatMap((v) =>
    (v.prescriptions || []).map((rx) => {
      const c = latestCheckin(v.checkins, rx.id);
      return { ...rx, visitId: rx.visitId || v.id, lastStatus: c?.status || null, lastAt: c?.createdAt || null };
    })
  );
}

function Loading() {
  return (
    <div className="mx-auto flex max-w-[1180px] flex-col gap-4 p-4 md:p-6" aria-label="Loading the patient">
      <div className="flex items-center gap-4">
        <span className="shimmer h-16 w-16 rounded-[18px]" />
        <div className="flex flex-1 flex-col gap-2">
          <span className="shimmer h-6 w-1/2 rounded-full" />
          <span className="shimmer h-4 w-1/3 rounded-full" />
        </div>
      </div>
      <span className="shimmer h-12 w-full rounded-[20px]" />
      <span className="shimmer h-56 w-full rounded-[28px]" />
    </div>
  );
}

export default function PatientView({ visitId, serverVoice, alerts, onBack, onChanged, onResolveAlert, me }) {
  const [visit, setVisit] = useState(null);
  const [history, setHistory] = useState(null);
  const [rxItems, setRxItems] = useState(null);
  const [error, setError] = useState(false);
  const [heard, setHeard] = useState(false);
  const player = useSpeaker({ serverVoice });
  const historyPlayer = useSpeaker({ serverVoice });

  const load = useCallback(async () => {
    try {
      const v = await api.visit(visitId);
      setVisit(v);
      setHeard((h) => h || Boolean(v.briefPlayed));
      setError(false);
      const hist = v.patient?.id ? await api.patient(v.patient.id).catch(() => null) : null;
      setHistory(hist || { visits: [{ visitId: v.id, createdAt: v.createdAt, department: v.department, factsEn: v.factsEn, prescriptions: v.prescriptions, brief: v.brief }] });
      setRxItems(await prescriptionsFor(v, hist));
    } catch {
      setError(true);
    }
  }, [visitId]);

  useEffect(() => {
    load();
  }, [load]);

  // An urgent visit is saved first and checked a few seconds later: pick up the checked summary.
  useEffect(() => {
    if (visit?.verification?.status !== 'pending') return undefined;
    const t = setTimeout(load, 4000);
    return () => clearTimeout(t);
  }, [visit, load]);

  const onHeard = () => {
    if (heard) return;
    setHeard(true);
    api.markPlayed(visitId).then(onChanged).catch(() => {});
  };

  if (error && !visit) {
    return (
      <div className="mx-auto flex max-w-xl flex-col items-center gap-3 p-8 text-center">
        <Glyph name="alert" size={36} className="text-coral-ink" />
        <h2 className="text-heading text-ink">Could not open this patient</h2>
        <p className="text-body-sm text-ink-2">The clinic server did not answer. The queue keeps refreshing on its own.</p>
        <div className="flex gap-2">
          {onBack && (
            <button type="button" onClick={onBack} className="btn btn-quiet btn-sm md:hidden">
              Back to queue
            </button>
          )}
          <button type="button" onClick={load} className="btn btn-primary btn-sm px-6">
            Try again
          </button>
        </div>
      </div>
    );
  }
  if (!visit) return <Loading />;

  const patientAlerts = (alerts || []).filter((a) => a.patient?.id && a.patient.id === visit.patient?.id);

  return (
    <article className="anim-fade mx-auto flex max-w-[1180px] flex-col gap-4 p-4 pb-28 md:p-6 md:pb-28">
      <PatientHeader visit={visit} history={history} onBack={onBack} />
      <div className="flex flex-col gap-5 xl:grid xl:grid-cols-[minmax(0,1fr)_minmax(340px,392px)] xl:items-start">
        <div className="contents xl:flex xl:flex-col xl:gap-5">
          <div className="order-1">
            <BriefPlayer visit={visit} player={player} serverVoice={serverVoice} heard={heard} onHeard={onHeard} />
          </div>
          <div className="order-2">
            <Feedback visit={visit} unlocked={heard} onSaved={onChanged} />
          </div>
          <div className="order-6">
            <History history={history} currentId={visit.id} player={historyPlayer} briefLanguage={visit.briefLanguage || 'en-IN'} patient={visit.patient} me={me} />
          </div>
          <div className="order-7">
            <FullRecord visit={visit} />
          </div>
        </div>
        <div className="contents xl:flex xl:flex-col xl:gap-5">
          <div className="order-3">
            <AtAGlance visit={visit} />
          </div>
          <div className="order-4">
            <OwnWords visit={visit} />
          </div>
          <div className="order-5">
            <Prescriptions items={rxItems} visit={visit} me={me} alerts={patientAlerts} onChanged={load} onResolve={onResolveAlert} />
          </div>
        </div>
      </div>
    </article>
  );
}
