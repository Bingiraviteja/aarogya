// Hospital-visit flow routes (owner: hospital builder). Auto-loaded by server/index.js.
//
//   GET  /api/visits/source                 → {consultId|null}  latest consult with an intake (Hospital screen without ?cid)
//   GET  /api/visits/:id/queue              → {status, checkedInAt, ahead}  (Queue: "Ahead of you")
//   POST /api/visits/:id/help               → patient is inside but cannot find reception: tell the desk (CheckInHelp)
//   POST /api/visits/:id/patient-recording  multipart audio → the patient phone's recording of the room (InVisit)
//
// Also runs a small ticker that sends the "visit in one hour" push (VisitBooked: "Reminder set for 5:30 PM").
import { db, save, getConsult, getHospital, nowIso, emitConsult } from '../store.js';
import { consultView, HttpError } from '../domain.js';
import { saveFile, deleteFile, fileNameFromUrl } from '../files.js';
import { sendPush } from '../push.js';
import { slotLabel } from '../../web/src/ui/format.js';

const HOUR = 60 * 60000;

function mine(req) {
  const c = getConsult(req.params.id);
  if (!c) throw new HttpError(404, 'consultation not found');
  if (c.patientId !== req.userId) throw new HttpError(403, 'not your consultation');
  return c;
}

/** Send each booked visit's reminder once, one hour before the slot. */
export function visitReminderTick(now = new Date()) {
  if (!db) return 0;
  let sent = 0;
  for (const c of db.consults) {
    if (c.type !== 'visit' || c.status !== 'booked' || !c.slot || c.visitReminderSentAt) continue;
    const at = new Date(c.slot).getTime() - HOUR;
    if (now.getTime() >= at && now.getTime() < new Date(c.slot).getTime()) {
      c.visitReminderSentAt = nowIso();
      const h = getHospital(c.hospitalId);
      sendPush(c.patientId, {
        title: 'Your hospital visit is in one hour', body: `${h?.name || 'Hospital'} · ${slotLabel(c.slot)}`,
        url: `/v/${c.id}`, tag: `visit-remind-${c.id}`, kind: 'appointment',
      });
      sent += 1;
    }
  }
  if (sent) save();
  return sent;
}

let ticker = null;

export default function hospitalFlow(r, ctx) {
  const { auth, upload, wrap } = ctx;

  r.get('/visits/source', auth('patient'), (req, res) => {
    const list = db.consults
      .filter((c) => c.patientId === req.userId && c.intake && (c.intake.concern || '').trim())
      .sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
    const open = list.find((c) => c.status === 'intake');
    const pick = open || list[0] || null;
    res.json({ consultId: pick ? pick.id : null });
  });

  r.get('/visits/:id/queue', auth('patient'), (req, res) => {
    const c = mine(req);
    const mineAt = new Date(c.checkedInAt || c.slot || c.createdAt).getTime();
    const fresh = (x) => Date.now() - new Date(x.checkedInAt || x.inRoomAt || x.createdAt).getTime() < 3 * HOUR; // stale rows do not count
    const same = db.consults.filter((x) => x.id !== c.id && x.type === 'visit' && x.hospitalId === c.hospitalId && x.doctorId === c.doctorId && fresh(x));
    const withDoctor = same.some((x) => ['turn', 'in_room'].includes(x.status)) ? 1 : 0; // one patient in the room at a time
    const waiting = c.status === 'checked_in'
      ? same.filter((x) => x.status === 'checked_in' && new Date(x.checkedInAt || 0).getTime() < mineAt).length
      : 0;
    const ahead = c.status === 'checked_in' ? withDoctor + waiting : 0;
    res.json({ status: c.status, checkedInAt: c.checkedInAt, ahead });
  });

  r.post('/visits/:id/help', auth('patient'), (req, res) => {
    const c = mine(req);
    if (c.type !== 'visit') throw new HttpError(409, 'not a hospital visit');
    c.arrivedAt = c.arrivedAt || nowIso();
    c.helpAt = nowIso();
    save();
    emitConsult(c, 'consult.updated', { arrived: true, help: true });
    res.json(consultView(c));
  });

  r.post('/visits/:id/patient-recording', auth('patient'), upload.single('audio'), wrap(async (req, res) => {
    const c = mine(req);
    if (!req.file) throw new HttpError(400, 'attach the recording');
    const f = saveFile({ buffer: req.file.buffer, mime: req.file.mimetype, consultId: c.id, kind: 'recording' });
    // The phone sends the recording so far every 30 seconds (and as the page closes), so a reload loses little.
    // Each upload replaces the last one of the same segment; a reload starts a new segment, and the older one is kept.
    const prev = c.patientRecordingUrl;
    const seg = String(req.body.segment || '1');
    const old = (c.patientRecordingSegments || []).find((x) => x.segment === seg);
    if (old && old.url !== f.url) { const n = fileNameFromUrl(old.url); if (n) deleteFile(n); }
    c.patientRecordingSegments = [...(c.patientRecordingSegments || []).filter((x) => x.segment !== seg), { segment: seg, url: f.url, at: nowIso() }];
    c.patientRecordingUrl = f.url;
    c.call = { ...(c.call || {}) };
    if (!c.call.recordingUrl || c.call.recordingUrl === prev) c.call.recordingUrl = f.url;
    if (req.body.durationSec && (!c.call.durationSec || c.call.recordingUrl === f.url)) c.call.durationSec = Number(req.body.durationSec);
    save();
    emitConsult(c, 'consult.updated', { recording: true });
    res.json(consultView(c));
  }));

  if (!ticker) {
    ticker = setInterval(() => { try { visitReminderTick(); } catch (e) { console.error('[hospital] reminder', e); } }, 30000);
    ticker.unref?.();
  }
}
