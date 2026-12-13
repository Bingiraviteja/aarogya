// DocNoRx (/doctor/c/:cid/no-rx): send the summary + advice with no medicines. Follow-up toggle, Send, Next patient.
import React, { useEffect, useState } from 'react';
import { useParams } from 'react-router-dom';
import { C, Screen, Spacer, PrimaryButton, SecondaryButton, ErrorBox, Spinner, formatTime } from '../../ui/index.js';
import { api, useResource } from '../../api.js';
import { CONSULT_LIVE, FollowToggle, Gate, Header, SentBar, SentLine, afterPath, firstName, isVisit, labelStyle, noteStyle, textareaStyle, who } from './common.jsx';

export default function DocNoRx() {
  const { cid } = useParams();
  const { data: c, error, refetch, setData } = useResource(`/api/consults/${cid}`, { live: CONSULT_LIVE });
  const [advice, setAdvice] = useState(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState(null);

  useEffect(() => {
    if (c && advice === null) setAdvice(c.rx?.advice || '');
  }, [c, advice]);

  if (!c) return <Gate c={c} error={error} refetch={refetch} back={`/doctor/c/${cid}/after`} />;

  const name = firstName(c.patient);
  const back = afterPath(c, cid);
  const sent = c.status === 'sent';
  const ended = c.call?.endedAt;
  const sub = `${who(c.patient)}${ended ? ` · ${isVisit(c) ? 'visit' : 'call'} ended ${formatTime(ended)}` : ''}`;

  const send = async () => {
    if (sent) return;
    setBusy(true);
    setErr(null);
    try {
      await api.put(`/api/doctor/consults/${cid}/rx`, { items: [], advice: advice || '', noMedicines: true });
      const out = await api.post(`/api/doctor/consults/${cid}/send`, {});
      setData(out);
    } catch (e) {
      setErr(e);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Screen testid="docnorx">
      <Header back={back} title="Send without medicines" sub={sub} />
      <div style={{ display: 'flex', flexDirection: 'column', gap: 10, padding: 16, border: `1px solid ${C.border}`, borderRadius: 16, background: C.white }}>
        <h2 style={{ margin: 0, fontSize: 16, fontWeight: 600, color: C.text }}>Summary of the call</h2>
        {c.summary?.text ? (
          <div data-testid="docnorx-summary" style={{ fontSize: 15, lineHeight: 1.6 }}>{c.summary.text}</div>
        ) : (
          <div role="status" style={{ display: 'flex', alignItems: 'center', gap: 10, fontSize: 15, color: C.muted }}><Spinner size={20} />Aarogya is writing the summary…</div>
        )}
        <div style={noteStyle}>No medicines prescribed.</div>
      </div>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
        <label htmlFor="nr-advice" style={labelStyle}>Advice for the patient</label>
        <textarea id="nr-advice" data-testid="docnorx-advice" rows={3} value={advice ?? ''} onChange={(e) => setAdvice(e.target.value)} readOnly={sent}
          placeholder="For example: Rest and plenty of fluids." style={textareaStyle} />
      </div>
      <FollowToggle c={c} onChange={setData} />
      <Spacer />
      <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
        {err ? <ErrorBox error={err} /> : null}
        {!sent ? (
          <>
            <PrimaryButton onClick={send} loading={busy} disabled={!c.summary?.text} testid="docnorx-send">Send to {name}</PrimaryButton>
            <SecondaryButton to={back} testid="docnorx-add">Add medicines after all</SecondaryButton>
          </>
        ) : (
          <>
            <SentLine />
            <SentBar name={name} />
            <SecondaryButton to="/doctor/requests" testid="docnorx-next">Next patient</SecondaryButton>
          </>
        )}
      </div>
    </Screen>
  );
}
