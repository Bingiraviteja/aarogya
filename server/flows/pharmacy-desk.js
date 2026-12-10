// pharmacy-desk flow routes: the doctor's room notes (RoomLive).
//
//   POST /api/doctor/room/:id/notes  multipart {audio?, segment?}  → live draft (notes + prescription) while the
//        visit goes on. Does NOT end the visit (the Foundation /doctor/consults/:id/recording does). Keeps whatever
//        the doctor already edited (summary.editedAt, or rx items changed since our last draft).
//   POST /api/doctor/room/:id/end    multipart {audio?, durationSec?} → visit over: recording saved, final draft
//        (again keeping the doctor's edits), status drafting. RoomPdf then signs and sends.
export default function pharmacyDesk(r, ctx) {
  const { auth, upload, wrap, HttpError, ai, files, sim, emitConsult, consultView, store } = ctx;

  const ROOM_OK = ['checked_in', 'turn', 'in_room', 'ended', 'drafting'];

  function loadRoomConsult(req) {
    const c = store.getConsult(req.params.id);
    if (!c) throw new HttpError(404, 'consultation not found');
    if (c.doctorId !== req.userId) throw new HttpError(403, 'not your patient');
    if (c.type !== 'visit') throw new HttpError(409, 'this is not a hospital visit');
    return c;
  }

  function saveAudio(req, c) {
    if (!req.file || !req.file.buffer?.length) return null;
    const f = files.saveFile({ buffer: req.file.buffer, mime: req.file.mimetype, consultId: c.id, kind: 'recording' });
    const seg = String(req.body?.segment || '1');
    c.roomSegments = [...(c.roomSegments || []).filter((s) => s.segment !== seg), { segment: seg, url: f.url, at: store.nowIso() }];
    return f.url;
  }

  /** Put the draft on the consult without overwriting what the doctor already changed. */
  function applyLiveDraft(c, draft) {
    if (!c.summary?.editedAt) {
      c.summary = { text: draft.summary, patientText: draft.summaryPatient || draft.summary, approved: false, editedAt: null, source: draft.source, live: true };
    }
    const items = draft.rx?.items || [];
    const rxEdited = !!(c.rx && (c.rx.items?.length || c.rx.noMedicines) && JSON.stringify(c.rx.items || []) !== c.roomRxKey);
    if (!rxEdited) {
      c.rx = { items, advice: draft.rx?.advice || '', noMedicines: false, signedAt: null, pdfUrl: null, source: draft.source };
      c.roomRxKey = JSON.stringify(items);
    }
    if (draft.transcript?.length) c.call = { ...(c.call || {}), transcript: draft.transcript };
    c.liveNotesAt = store.nowIso();
  }

  r.post('/doctor/room/:id/notes', auth('doctor'), upload.single('audio'), wrap(async (req, res) => {
    const c = loadRoomConsult(req);
    if (!ROOM_OK.includes(c.status)) throw new HttpError(409, `the visit is not going on (status ${c.status})`);
    saveAudio(req, c);
    store.save();
    const draft = await ai.draftFromRecording({ audio: req.file?.buffer, mime: req.file?.mimetype, consult: c, patient: store.getPatient(c.patientId) });
    const cur = store.getConsult(c.id);
    if (!cur || !ROOM_OK.includes(cur.status)) return res.json(consultView(cur));
    applyLiveDraft(cur, draft);
    store.save();
    emitConsult(cur, 'consult.updated', { notes: true });
    res.json(consultView(cur));
  }));

  r.post('/doctor/room/:id/end', auth('doctor'), upload.single('audio'), wrap(async (req, res) => {
    const c = loadRoomConsult(req);
    if (c.status === 'sent') return res.json(consultView(c));
    if (!ROOM_OK.includes(c.status)) throw new HttpError(409, `the visit is not going on (status ${c.status})`);
    const url = saveAudio(req, c);
    const end = new Date();
    const start = c.inRoomAt || c.checkedInAt || end.toISOString();
    c.call = {
      ...(c.call || {}), startedAt: c.call?.startedAt || start, endedAt: c.call?.endedAt || end.toISOString(),
      durationSec: Number(req.body?.durationSec) || c.call?.durationSec || Math.round((end - new Date(start)) / 1000),
      recordingUrl: url || c.call?.recordingUrl || c.roomSegments?.slice(-1)[0]?.url || null,
    };
    if (c.status !== 'drafting') c.status = 'ended';
    sim.callSettled(c);
    sim.cancel(`sign:${c.id}`);
    store.save();
    emitConsult(c, 'consult.updated', { over: true });
    const needDraft = !c.summary?.text || !c.rx || req.file;
    const draft = needDraft
      ? await ai.draftFromRecording({ audio: req.file?.buffer, mime: req.file?.mimetype, consult: c, patient: store.getPatient(c.patientId) })
      : null;
    const cur = store.getConsult(c.id);
    if (!cur || cur.status === 'sent' || cur.status === 'cancelled') return res.json(consultView(cur));
    if (draft) applyLiveDraft(cur, draft);
    cur.status = 'drafting';
    store.save();
    emitConsult(cur, 'consult.updated', { drafted: true });
    res.json(consultView(cur));
  }));
}
