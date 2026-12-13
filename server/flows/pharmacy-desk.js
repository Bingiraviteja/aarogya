// pharmacy-desk flow routes: the doctor's room notes (RoomLive).
//
//   POST /api/doctor/room/:id/notes  multipart {audio?, segment?}  → live draft (notes + prescription) while the
//        visit goes on. Does NOT end the visit (the Foundation /doctor/consults/:id/recording does). Keeps whatever
//        the doctor already edited (summary.editedAt, or rx items changed since our last draft).
//   POST /api/doctor/room/:id/end    multipart {audio?, durationSec?} → visit over: recording saved, final draft
//        (again keeping the doctor's edits), status drafting. RoomPdf then signs and sends.
import { draftFor } from '../voice-clinic.js';
import { interpretedDraft } from '../voice-interpret.js';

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
    if (draft.voice && !rxEdited) c.voice = draft.voice;
    c.liveNotesAt = store.nowIso();
  }

  // After the visit has ended, the recording it ended with is the visit's recording: a later upload (a second tap on
  // End, a screen opened again) never replaces it.
  const ENDED = ['ended', 'drafting'];
  const liveBusy = new Set(); // consults with a live draft being written: the next 30 s upload only saves its audio

  r.post('/doctor/room/:id/notes', auth('doctor'), upload.single('audio'), wrap(async (req, res) => {
    const c = loadRoomConsult(req);
    if (!ROOM_OK.includes(c.status)) throw new HttpError(409, `the visit is not going on (status ${c.status})`);
    if (ENDED.includes(c.status)) return res.json(consultView(c)); // the visit is over: its final draft is the one that counts
    saveAudio(req, c);
    store.save();
    // One live draft at a time: a draft takes up to 45 s and a new upload comes every 30 s; started together they
    // piled up and slowed the final one.
    if (liveBusy.has(c.id)) return res.json(consultView(c));
    liveBusy.add(c.id);
    let draft;
    try { draft = await ai.draftFromRecording({ audio: req.file?.buffer, mime: req.file?.mimetype, consult: c, patient: store.getPatient(c.patientId) }); }
    finally { liveBusy.delete(c.id); }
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
    if (ENDED.includes(c.status) && c.call?.recordingUrl) {
      // Already ended: keep its recording and its draft (or the one being written); just answer.
      return res.json(consultView(c));
    }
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
    const needDraft = !c.summary?.text || !c.rx || req.file;
    c.writingDraft = !!needDraft; // the prescription screen waits for it instead of starting another draft
    store.save();
    emitConsult(c, 'consult.updated', { over: true });
    // Answer now: the doctor goes on to the prescription screen at once. The final draft from the whole recording is
    // written in the background and lands on the consult (and on that screen) when ready.
    res.json(consultView(c));
    if (!needDraft) return;
    const audio = req.file ? { buffer: req.file.buffer, mime: req.file.mimetype } : null;
    (async () => {
      try {
        // The final draft comes from the voice backend listening to the room recording once, here at the end (it writes
        // a record into the patient's memory each time, so it is not run on every 30-second segment). The room recording
        // is the doctor's; if there is none, the one made on the patient's phone is used.
        const patientSide = c.patientRecordingUrl ? files.readFile(files.fileNameFromUrl(c.patientRecordingUrl))?.buffer : null;
        const heard = await interpretedDraft(c) || await draftFor(c, { room: audio?.buffer || patientSide });
        const draft = heard && !heard.nothing ? heard
          : await ai.draftFromRecording({ audio: audio?.buffer, mime: audio?.mime, consult: c, patient: store.getPatient(c.patientId), heardNothing: !!heard?.nothing });
        const cur = store.getConsult(c.id);
        if (!cur || cur.status === 'sent' || cur.status === 'cancelled') return;
        if (draft) applyLiveDraft(cur, draft);
        cur.status = 'drafting';
      } catch (e) {
        console.error('[room] final draft failed:', e.message);
        const cur = store.getConsult(c.id);
        if (cur && !['sent', 'cancelled'].includes(cur.status)) cur.status = 'drafting'; // the live draft stays; the doctor edits and sends
      } finally {
        const cur = store.getConsult(c.id);
        if (cur) { cur.writingDraft = false; store.save(); emitConsult(cur, 'consult.updated', { drafted: true }); }
      }
    })();
  }));
}
