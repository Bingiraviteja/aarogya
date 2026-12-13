// consult-request flow: extra routes for Talk / AddReport / Emergency / Waiting.
//
//   GET    /api/consults/:id/eta            → {auto, ringAt, seconds, total}   (Waiting countdown, only while the auto-doctor drives)
//   POST   /api/consults/:id/claim-reports  → moves the patient's pending reports into this consult
//   GET    /api/reports/pending             → {consultId, reports}  (AddReport without ?cid=)
//   POST   /api/reports/pending  multipart  → {report, consultId}
//   DELETE /api/reports/pending/:rid
//   GET    /api/emergency                   → {hospital, family, consultId}
//   PUT    /api/emergency/family {phone, name}
//   POST   /api/emergency/alert {location?} → {sent, hospital, alert}
import { simMs } from '../config.js';
import { readReport } from './voice.js';

const ACTIVE = ['intake', 'requested', 'suggested', 'ringing', 'missed', 'pending', 'booked', 'checked_in', 'turn'];

function km(a, b) {
  const R = 6371;
  const toRad = (x) => (x * Math.PI) / 180;
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

export default function consultRequest(r, ctx) {
  const { auth, upload, HttpError, store, sim, config, files, consultView, emit, emitConsult } = ctx;
  const db = () => store.db;

  const latestActive = (patientId) => db().consults
    .filter((c) => c.patientId === patientId && ACTIVE.includes(c.status))
    .sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt))[0] || null;

  const own = (req) => {
    const c = store.getConsult(req.params.id);
    if (!c) throw new HttpError(404, 'consultation not found');
    if (c.patientId !== req.userId) throw new HttpError(403, 'not your consultation');
    return c;
  };

  // ---- Waiting: when does the doctor call?
  r.get('/consults/:id/eta', auth('patient'), (req, res) => {
    const c = own(req);
    const auto = !!(config.autoDoctor && !sim.isDoctorLive(c.doctorId));
    const total = simMs(sim.DELAYS.autoCall);
    const from = [c.requestedAt, c.callNowAt, c.acceptedTimeAt].filter(Boolean).map((x) => new Date(x).getTime());
    const base = from.length ? Math.max(...from) : null;
    // An agreed later time (NewTime) is when the call comes, not ten seconds after agreeing.
    const slotAt = c.acceptedTimeAt && c.slot ? new Date(c.slot).getTime() : 0;
    const ringAt = auto && c.status === 'requested' && base ? Math.max(base + total, slotAt) : null;
    const ms = ringAt ? ringAt - Date.now() : null;
    res.json({
      auto, status: c.status, now: new Date().toISOString(),
      ringAt: ringAt && ms > 0 ? new Date(ringAt).toISOString() : null,
      seconds: ringAt && ms > 0 ? Math.ceil(ms / 1000) : null,
      total: Math.ceil(total / 1000),
      slot: c.slot || null,
    });
  });

  // ---- reports without a consultation id
  // ?fresh=1 (from Talk or Type, before their consult exists): the reports wait on the patient and are claimed by
  // the consult that talk creates. Without it they would land on whatever older consult is still open.
  r.get('/reports/pending', auth('patient'), (req, res) => {
    const c = req.query.fresh ? null : latestActive(req.userId);
    if (c) return res.json({ consultId: c.id, reports: c.reports || [] });
    const p = store.getPatient(req.userId);
    res.json({ consultId: null, reports: p.pendingReports || [] });
  });

  r.post('/reports/pending', auth('patient'), upload.single('file'), (req, res) => {
    if (!req.file) throw new HttpError(400, 'attach a file');
    const c = req.query.fresh ? null : latestActive(req.userId);
    const p = store.getPatient(req.userId);
    const f = files.saveFile({
      buffer: req.file.buffer, mime: req.file.mimetype, consultId: c ? c.id : null, kind: 'report',
      originalName: req.file.originalname, ownerId: p.id,
    });
    const kind = /^image\//.test(req.file.mimetype) ? 'photo' : 'file';
    const report = {
      id: store.newId('r'), name: req.body.name || (kind === 'photo' ? 'Report photo' : req.file.originalname || 'Report'), kind,
      pages: Number(req.body.pages) || 1, url: f.url, mime: req.file.mimetype, size: req.file.size, addedAt: store.nowIso(),
    };
    if (c) {
      c.reports = [...(c.reports || []), report];
      store.save();
      emitConsult(c, 'report.added', { reportId: report.id });
    } else {
      p.pendingReports = [...(p.pendingReports || []), report];
      store.save();
    }
    if (req.body.name) report.named = true;
    readReport({ patient: p, report, buffer: req.file.buffer, mime: req.file.mimetype, consult: c });
    res.status(201).json({ report, consultId: c ? c.id : null });
  });

  r.patch('/reports/pending/:rid', auth('patient'), (req, res) => {
    const p = store.getPatient(req.userId);
    const rep = (p.pendingReports || []).find((x) => x.id === req.params.rid);
    if (!rep) throw new HttpError(404, 'report not found');
    if (req.body.name) { rep.name = String(req.body.name); rep.named = true; }
    store.save();
    res.json({ report: rep });
  });

  r.delete('/reports/pending/:rid', auth('patient'), (req, res) => {
    const p = store.getPatient(req.userId);
    const rep = (p.pendingReports || []).find((x) => x.id === req.params.rid);
    if (rep) {
      const name = files.fileNameFromUrl(rep.url);
      if (name) files.deleteFile(name);
      p.pendingReports = p.pendingReports.filter((x) => x.id !== rep.id);
      store.save();
    }
    res.json({ reports: p.pendingReports || [] });
  });

  r.post('/consults/:id/claim-reports', auth('patient'), (req, res) => {
    const c = own(req);
    const p = store.getPatient(req.userId);
    const pending = p.pendingReports || [];
    if (pending.length) {
      for (const rep of pending) {
        const name = files.fileNameFromUrl(rep.url);
        if (name && db().files[name]) db().files[name].consultId = c.id;
      }
      c.reports = [...(c.reports || []), ...pending];
      p.pendingReports = [];
      store.save();
      emitConsult(c, 'report.added', { claimed: pending.length });
    }
    res.json(consultView(c));
  });

  // ---- emergency
  function nearestHospital(p) {
    const loc = p?.location && Number.isFinite(p.location.lat) ? p.location : null;
    const list = db().hospitals.map((h) => ({
      id: h.id, name: h.name, lat: h.lat, lng: h.lng, frontDeskPhone: h.frontDeskPhone,
      distanceKm: loc ? Math.round(km(loc, h) * 10) / 10 : h.distanceKm,
    }));
    list.sort((a, b) => a.distanceKm - b.distanceKm);
    return list[0] || null;
  }

  r.get('/emergency', auth('patient'), (req, res) => {
    const p = store.getPatient(req.userId);
    const c = db().consults.filter((x) => x.patientId === p.id).sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt))[0] || null;
    res.json({
      hospital: nearestHospital(p), family: p.family?.phone ? p.family : null, consultId: c ? c.id : null,
      location: p.location || null, name: p.name,
    });
  });

  r.put('/emergency/family', auth('patient'), (req, res) => {
    const p = store.getPatient(req.userId);
    const phone = String(req.body.phone || '').replace(/[^\d+]/g, '');
    if (phone.replace(/\D/g, '').length < 10) throw new HttpError(400, 'enter a 10 digit phone number');
    p.family = { phone, name: String(req.body.name || '').trim() || null };
    store.save();
    res.json({ family: p.family });
  });

  r.post('/emergency/alert', auth('patient'), (req, res) => {
    const p = store.getPatient(req.userId);
    if (req.body.location && Number.isFinite(req.body.location.lat)) p.location = { ...(p.location || {}), ...req.body.location };
    const hospital = nearestHospital(p);
    const c = db().consults.filter((x) => x.patientId === p.id && ACTIVE.includes(x.status))
      .sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt))[0] || null;
    if (!db().emergencies) db().emergencies = [];
    const alert = {
      id: store.newId('em'), patientId: p.id, consultId: c ? c.id : null, hospitalId: hospital?.id || null, at: store.nowIso(),
      briefText: c?.intake?.briefText || `${p.name || 'A patient'}${p.age ? `, ${p.age}` : ''}. Emergency reported in the Aarogya app.`,
      location: p.location || null, phone: p.phone,
    };
    db().emergencies.push(alert);
    store.save();
    emit(['desk'], { type: 'emergency.alert', data: { alertId: alert.id, hospitalId: alert.hospitalId, name: p.name, briefText: alert.briefText } });
    res.status(201).json({ sent: true, hospital, alert });
  });
}
