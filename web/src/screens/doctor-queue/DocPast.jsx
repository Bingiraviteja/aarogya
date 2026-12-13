// DocPast (wireframe DocPast): this patient's earlier consultations, with summary and call recording.
import React from 'react';
import { useParams, useSearchParams } from 'react-router-dom';
import { Screen, TopBar, Spacer, Card, AudioPlayer, Loading, ErrorBox, C } from '../../ui/index.js';
import { useResource, fileUrl } from '../../api.js';
import { who, InfoStrip, note } from './common.jsx';

function PastCard({ x, i }) {
  const mins = x.call?.durationSec ? Math.max(1, Math.round(x.call.durationSec / 60)) : null;
  const text = x.summary?.text || [x.intake?.concern && `${x.intake.concern} for ${x.intake.since}.`, x.rx?.advice].filter(Boolean).join(' ');
  return (
    <Card data-testid={`docpast-item-${i}`}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', gap: 8 }}>
        <div style={{ fontSize: 16, fontWeight: 600 }}>{x.date} · {x.type === 'visit' ? 'hospital visit' : 'call'}</div>
        {mins ? <div style={{ fontSize: 13, color: C.muted }}>{mins} min</div> : null}
      </div>
      <div style={{ fontSize: 14, color: C.muted }}>{x.doctor?.name}{x.doctor?.specialty ? ` · ${x.doctor.specialty}` : ''}</div>
      {text ? <div style={{ fontSize: 15, lineHeight: 1.6 }}>{text}</div> : null}
      {x.rx?.items?.length ? (
        <div data-testid={`docpast-rx-${i}`} style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
          <div style={{ fontSize: 14, fontWeight: 600, color: C.dark }}>Medicines given</div>
          {x.rx.items.map((m, k) => (
            <div key={k} style={{ fontSize: 15, lineHeight: 1.5 }}>
              {[m.name, m.strength].filter(Boolean).join(' ')}{m.amount ? `, ${m.amount}` : ''}{m.times?.length ? `, ${m.times.join(' and ')}` : ''}{m.food && m.food !== 'any' ? `, ${m.food} food` : ''}{m.days ? `, ${m.days} days` : ''}
            </div>
          ))}
        </div>
      ) : x.rx?.noMedicines ? <div style={{ fontSize: 14, color: C.muted }}>No medicines given</div> : null}
      {x.rx?.advice && x.rx.advice !== text ? <div style={{ fontSize: 14, lineHeight: 1.5, color: C.text }}><span style={{ fontWeight: 600 }}>Advice: </span>{x.rx.advice}</div> : null}
      {x.call ? <AudioPlayer src={fileUrl(x.call.recordingUrl)} fallbackSec={x.call.durationSec} testid={`docpast-play-${i}`} /> : null}
    </Card>
  );
}

export default function DocPast() {
  const { cid } = useParams();
  const [params] = useSearchParams();
  const fromHome = params.get('from') === 'home'; // opened from the doctor's previous consultations: this one included
  const { data, error, refetch } = useResource(`/api/doctor/consults/${cid}/past${fromHome ? '?all=1' : ''}`, { live: ['consult.updated'] });
  const past = data?.past || [];
  const p = data?.patient;
  const allergies = p?.allergies || p?.medicines;
  return (
    <Screen testid="docpast">
      <TopBar back={fromHome ? '/doctor' : `/doctor/c/${cid}`} title={fromHome ? 'Patient history' : 'Past consultations'}
        sub={data ? `${who(p)} · ${past.length ? `${past.length} ${fromHome ? `consultation${past.length === 1 ? '' : 's'}` : 'earlier'}` : 'none earlier'}` : ' '} />
      {error && !data ? <ErrorBox error={error} onRetry={refetch} /> : null}
      {!data && !error ? <Loading /> : null}
      {past.map((x, i) => <PastCard key={x.id} x={x} i={i} />)}
      {data && !past.length ? (
        <Card data-testid="docpast-empty"><div style={{ fontSize: 15, lineHeight: 1.6 }}>This is {p?.name || 'the patient'}'s first consultation on Aarogya.</div></Card>
      ) : null}
      {data ? <InfoStrip icon="file">{allergies ? String(allergies) : 'No allergies or regular medicines on record.'}</InfoStrip> : null}
      <Spacer />
      <div style={note}>{fromHome ? 'Every consultation this patient has had on Aarogya, newest first.' : 'You see past consultations only for patients waiting for you.'}</div>
    </Screen>
  );
}
