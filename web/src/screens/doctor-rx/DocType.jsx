// DocType (/doctor/c/:cid/type[?back=]): type the prescription — medicines added one by one (DocRxEdit) + advice.
// Make the PDF → DocPdf (RoomPdf for a hospital visit). Speak it instead → DocAfter (or back).
import React, { useEffect, useRef, useState } from 'react';
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom';
import { C, Screen, Spacer, PrimaryButton, SecondaryButton, Icon, ErrorBox } from '../../ui/index.js';
import { api, useResource } from '../../api.js';
import { Gate, Header, SentLine, afterPath, isVisit, labelStyle, noteStyle, pdfPath, textareaStyle, useBack, who } from './common.jsx';
import { MedicineRow } from './DocRx.jsx';

function subLine(c) {
  const i = c.intake || {};
  const what = [String(i.concern || '').toLowerCase(), i.since].filter(Boolean).join(', ');
  return [who(c.patient), what].filter(Boolean).join(' · ');
}

export default function DocType() {
  const { cid } = useParams();
  const navigate = useNavigate();
  const loc = useLocation();
  const { data: c, error, refetch, setData } = useResource(`/api/consults/${cid}`, { live: ['consult.updated'] });
  const back = useBack(c ? afterPath(c, cid) : `/doctor/c/${cid}/after`);
  const [advice, setAdvice] = useState(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState(null);
  const savedAdvice = useRef(null);

  useEffect(() => {
    if (c && advice === null) {
      setAdvice(c.rx?.advice || '');
      savedAdvice.current = c.rx?.advice || '';
    }
  }, [c, advice]);

  if (!c) return <Gate c={c} error={error} refetch={refetch} back={back} />;

  const items = c.rx?.items || [];
  const sent = c.status === 'sent';
  const here = encodeURIComponent(`${loc.pathname}${loc.search}`);

  const saveAdvice = async () => {
    if (sent) return true;
    if (advice === null || advice === savedAdvice.current) return true;
    try {
      const out = await api.put(`/api/doctor/consults/${cid}/rx`, { advice, noMedicines: false });
      savedAdvice.current = advice;
      setData(out);
      return true;
    } catch (e) {
      setErr(e);
      return false;
    }
  };

  const makePdf = async () => {
    if (!items.length) { setErr(new Error('Add at least one medicine, or go back and choose No medicines.')); return; }
    setBusy(true);
    setErr(null);
    if (await saveAdvice()) navigate(pdfPath(c, cid));
    else setBusy(false);
  };

  const speakTo = isVisit(c) ? back : `/doctor/c/${cid}/after`;

  return (
    <Screen testid="doctype">
      <Header back={back} title="Type the prescription" sub={subLine(c)} />
      <h2 style={{ margin: 0, fontSize: 16, fontWeight: 600, color: C.text }}>Medicines</h2>
      {items.length ? items.map((it, i) => (
        <MedicineRow key={`${i}-${it.name}`} item={it} i={i} editTo={sent ? null : `/doctor/c/${cid}/rx/${i}?back=${here}`} testid={`doctype-item-${i}`} />
      )) : (
        <div data-testid="doctype-empty" style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 4, padding: '20px 16px', border: `1px dashed ${C.input}`, borderRadius: 14, textAlign: 'center' }}>
          <div style={{ fontSize: 15, fontWeight: 600 }}>No medicines yet</div>
          <div style={{ fontSize: 14, color: C.muted }}>Add each one with its dose and days.</div>
        </div>
      )}
      {!sent ? (
        <Link to={`/doctor/c/${cid}/rx/new?back=${here}`} state={{ fromList: true }} data-testid="doctype-add" onClick={() => { saveAdvice(); }}
          style={{ height: 52, borderRadius: 12, border: `1px solid ${C.green}`, background: C.tint, display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 8,
            fontSize: 16, fontWeight: 600, textDecoration: 'none', boxSizing: 'border-box', flexShrink: 0, color: C.dark }}>
          <Icon name="plus" size={20} />Add a medicine
        </Link>
      ) : null}
      <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
        <label htmlFor="ty-advice" style={labelStyle}>Advice for the patient</label>
        <textarea id="ty-advice" data-testid="doctype-advice" rows={3} value={advice ?? ''} onChange={(e) => setAdvice(e.target.value)} onBlur={saveAdvice} readOnly={sent}
          placeholder="For example: Rest and plenty of fluids." style={textareaStyle} />
      </div>
      <Spacer />
      <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
        {err ? <ErrorBox error={err} /> : null}
        {sent ? (
          <>
            <SentLine />
            <PrimaryButton to={pdfPath(c, cid)} testid="doctype-pdf">See the prescription</PrimaryButton>
          </>
        ) : (
          <>
            <div style={noteStyle}>Please check every dose. Nothing is sent until you approve.</div>
            <PrimaryButton onClick={makePdf} loading={busy} testid="doctype-pdf">Make the PDF</PrimaryButton>
            <SecondaryButton to={speakTo} testid="doctype-speak">Speak it instead</SecondaryButton>
          </>
        )}
      </div>
    </Screen>
  );
}
