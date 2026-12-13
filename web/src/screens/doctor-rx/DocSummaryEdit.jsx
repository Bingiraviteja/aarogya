// DocSummaryEdit (/doctor/c/:cid/summary[?back=]): edit the written summary; "Say the change" records the doctor
// and the AI rewrites the summary (fallback: the sample change is appended). Save → back.
import React, { useEffect, useState } from 'react';
import { Navigate, useParams } from 'react-router-dom';
import { C, Screen, Spacer, PrimaryButton, Icon, ListeningBars, Spinner, ErrorBox } from '../../ui/index.js';
import { api, useResource } from '../../api.js';
import { Gate, Header, afterPath, labelStyle, noteStyle, pdfPath, pron, textareaStyle, useBack, useDoctorVoice, useLeave, who } from './common.jsx';

export default function DocSummaryEdit() {
  const { cid } = useParams();
  // Live: a send from elsewhere moves this form to the PDF. The text is filled once, so a refetch never overwrites it.
  const { data: c, error, refetch } = useResource(`/api/consults/${cid}`, { live: ['consult.updated'] });
  const back = useBack(c ? afterPath(c, cid) : `/doctor/c/${cid}/after`);
  const leave = useLeave(back);
  const [text, setText] = useState(null);
  const [saving, setSaving] = useState(false);
  const [saveErr, setSaveErr] = useState(null);
  const [heard, setHeard] = useState('');

  useEffect(() => {
    if (c && text === null) setText(c.summary?.text || '');
  }, [c, text]);

  const voice = useDoctorVoice(`/api/doctor/consults/${cid}/summary/voice`, {
    maxMs: 20000,
    onResult: (out) => {
      if (out?.text) setText(out.text);
      setHeard(out?.heard || '');
    },
  });

  if (!c) return <Gate c={c} error={error} refetch={refetch} back={back} />;
  // Already sent: nothing can change any more, show what was sent.
  if (c.status === 'sent') return <Navigate to={pdfPath(c, cid)} replace />;

  const p = c.patient;
  const { he } = pron(p);
  const save = async () => {
    const t = String(text || '').trim();
    if (!t) { setSaveErr(new Error('Write the summary first.')); return; }
    setSaving(true);
    setSaveErr(null);
    try {
      await api.put(`/api/doctor/consults/${cid}/summary`, { text: t });
      leave();
    } catch (e) {
      setSaveErr(e);
      setSaving(false);
      refetch();
    }
  };

  const listening = voice.listening;
  const thinking = voice.thinking;

  return (
    <Screen testid="docsummaryedit">
      <Header back={back} onBack={leave} title="Edit the summary" sub={`${who(p)} · ${he} ${he === 'they' ? 'see' : 'sees'} this after you send`} />
      <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
        <label htmlFor="se-text" style={labelStyle}>Summary of the call</label>
        <textarea id="se-text" data-testid="docsummaryedit-text" rows={8} value={text ?? ''} onChange={(e) => setText(e.target.value)} style={textareaStyle} />
      </div>
      <button type="button" onClick={listening ? voice.stop : voice.start} disabled={thinking} aria-pressed={listening} data-testid="docsummaryedit-say"
        style={{ display: 'flex', alignItems: 'center', gap: 14, minHeight: 72, padding: '12px 16px', border: `1px solid ${C.green}`, borderRadius: 14, background: C.tint,
          fontFamily: 'inherit', textAlign: 'left', color: C.text, flexShrink: 0 }}>
        <span style={{ width: 48, height: 48, borderRadius: 24, background: C.green, display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
          {thinking ? <Spinner size={22} color={C.white} /> : <Icon name={listening ? 'check' : 'mic'} size={22} color={C.white} />}
        </span>
        <span style={{ display: 'flex', flexDirection: 'column', gap: 2, flexGrow: 1 }}>
          <span style={{ fontSize: 17, fontWeight: 600 }}>{listening ? 'Listening… tap when done' : thinking ? 'Changing the summary…' : 'Say the change'}</span>
          <span style={{ fontSize: 14, color: C.muted }}>{heard && !listening && !thinking ? `You said: “${heard}”` : `For example: add that ${he} ${he === 'they' ? 'have' : 'has'} no allergies`}</span>
        </span>
        {listening ? <ListeningBars count={5} height={24} /> : null}
      </button>
      {voice.error ? <ErrorBox error={voice.error} /> : null}
      <Spacer />
      <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
        {saveErr ? <ErrorBox error={saveErr} /> : null}
        <div style={noteStyle}>The recording is never changed, only the written summary.</div>
        <PrimaryButton onClick={save} loading={saving} disabled={listening || thinking} testid="docsummaryedit-save">Save summary</PrimaryButton>
      </div>
    </Screen>
  );
}
