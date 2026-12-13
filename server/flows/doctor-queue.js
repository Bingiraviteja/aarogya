// doctor-queue flow: extra doctor routes the queue screens need on top of the SPEC API.
//   GET  /api/doctor/queue              live queue rows (with waitedFrom so wait times tick on the client)
//   GET  /api/doctor/agenda             doctor reminders + callbacks at a time the doctor suggested (DocHome, DocReminders)
//   POST /api/doctor/register           DocLogin registration step (demo: auto-verified)
//   POST /api/doctor/reminders/:id/move {at}   DocSuggest opened from a reminder's "Move"
//   GET  /api/doctor/earnings/pdf       "Download this month as PDF"
import PDFDocument from 'pdfkit';
import { formatDate, formatTime, slotLabel, isToday, minutesSince, rupees, istParts } from '../../web/src/ui/format.js';

const QUEUE_STATUSES = ['requested', 'suggested', 'missed', 'ringing', 'checked_in', 'turn', 'in_room'];

export default function doctorQueue(r, ctx) {
  const { auth, wrap, HttpError, store, emit } = ctx;
  const db = () => ctx.db();
  const who = (p) => (p ? `${p.name || 'Patient'}${p.age ? `, ${p.age}` : ''}` : 'Patient');

  function queueRow(c, now) {
    const p = store.getPatient(c.patientId);
    const waitedFrom = c.type === 'visit' ? c.checkedInAt || c.createdAt : c.requestedAt || c.createdAt;
    return {
      id: c.id, type: c.type, status: c.status, name: p?.name || 'Patient', age: p?.age ?? null, who: who(p),
      concern: c.intake?.concern || '', since: c.intake?.since || '',
      waitedFrom, waitMin: minutesSince(waitedFrom, now), suggestedTime: c.suggestedTime || null, slot: c.slot || null,
      to: c.type === 'visit' ? `/doctor/room/${c.id}${c.status === 'ended' ? '/live' : c.status === 'drafting' ? '/pdf' : ''}`
        : ['ended', 'drafting'].includes(c.status) ? `/doctor/c/${c.id}/after` : `/doctor/c/${c.id}`,
    };
  }

  r.get('/doctor/queue', auth('doctor'), (req, res) => {
    const now = new Date();
    const d = store.getDoctor(req.userId);
    const statuses = [...QUEUE_STATUSES, ...(ctx.config.autoDoctor ? [] : ['ended', 'drafting']), ...(ctx.config.desk ? [] : ['pending', 'booked'])]; // over but not sent; booked with no desk
    const rows = db().consults
      .filter((c) => c.doctorId === req.userId && statuses.includes(c.status))
      .map((c) => queueRow(c, now))
      .sort((a, b) => new Date(a.waitedFrom) - new Date(b.waitedFrom));
    res.json({ now: now.toISOString(), online: !!d?.online, requests: rows });
  });

  function agendaFor(doctorId, now = new Date()) {
    const cutoff = now.getTime() - 30 * 60000;
    const items = db().doctorReminders
      .filter((x) => x.doctorId === doctorId && new Date(x.at).getTime() > cutoff)
      .map((x) => ({ id: x.id, kind: 'reminder', consultId: x.consultId, at: x.at, title: x.text, sub: x.sub }));
    const covered = new Set(items.map((x) => x.consultId));
    for (const c of db().consults) {
      if (c.doctorId !== doctorId || c.type !== 'call' || covered.has(c.id)) continue;
      const at = c.status === 'suggested' ? c.suggestedTime : c.status === 'requested' && c.acceptedTimeAt ? c.slot : null;
      if (!at || new Date(at).getTime() <= cutoff) continue;
      const p = store.getPatient(c.patientId);
      items.push({
        id: `cb_${c.id}`, kind: 'callback', consultId: c.id, at, title: `Call back ${who(p)}`,
        sub: `${c.intake?.concern || 'Callback'} · ${c.status === 'suggested' ? 'you suggested this time' : 'they said yes to this time'}`,
      });
    }
    return items
      .sort((a, b) => new Date(a.at) - new Date(b.at))
      .map((x) => ({ ...x, time: formatTime(x.at), label: slotLabel(x.at, now), today: isToday(x.at, now) }));
  }

  r.get('/doctor/agenda', auth('doctor'), (req, res) => {
    const items = agendaFor(req.userId);
    res.json({ reminders: items, todayCount: items.filter((x) => x.today).length });
  });

  r.post('/doctor/register', auth('doctor'), (req, res) => {
    const d = store.getDoctor(req.userId);
    if (!d) throw new HttpError(401, 'sign in again');
    const b = req.body || {};
    const name = String(b.name || '').trim();
    const regNo = String(b.regNo || '').trim();
    const council = String(b.council || '').trim();
    const specialty = String(b.specialty || '').trim() || 'General Physician';
    if (!name.replace(/^dr\.?\s*/i, '')) throw new HttpError(400, 'Enter your name');
    if (!regNo) throw new HttpError(400, 'Enter your medical registration number');
    if (!council) throw new HttpError(400, 'Enter your state medical council');
    d.name = /^dr\.?\s/i.test(name) ? name.replace(/^dr\.?\s*/i, 'Dr. ') : `Dr. ${name}`;
    d.regNo = regNo;
    d.council = /council/i.test(council) ? council : `${council} Medical Council`;
    d.specialty = specialty;
    d.verified = true; // demo: the council check is simulated as instant
    d.verifiedAt = new Date().toISOString();
    store.save();
    res.json({ user: ctx.domain.publicDoctor(d) });
  });

  r.post('/doctor/reminders/:id/move', auth('doctor'), (req, res) => {
    const x = db().doctorReminders.find((y) => y.id === req.params.id && y.doctorId === req.userId);
    if (!x) throw new HttpError(404, 'reminder not found');
    const at = new Date(req.body?.at);
    if (Number.isNaN(at.getTime())) throw new HttpError(400, 'bad time');
    x.at = at.toISOString();
    store.save();
    emit([req.userId], { type: 'doctor.queue', consultId: x.consultId, data: { reminder: x.id } });
    res.json({ ...x, time: formatTime(x.at), label: slotLabel(x.at) });
  });

  r.get('/doctor/earnings/pdf', auth('doctor'), wrap(async (req, res) => {
    const d = store.getDoctor(req.userId);
    const e = db().earnings[req.userId] || { baseTotal: 0, baseCount: 0, payoutDay: 'Monday', latest: [] };
    const now = new Date();
    const nowP = istParts(now);
    const month = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Kolkata', month: 'long', year: 'numeric' }).format(now);
    const rows = e.latest.filter((x) => { const p = istParts(x.at); return p.y === nowP.y && p.m === nowP.m; });
    const todays = e.latest.filter((x) => x.consultId && isToday(x.at, now));
    const today = e.baseTotal + todays.reduce((s, x) => s + (x.fee || 0), 0);
    const count = e.baseCount + todays.length;
    const buf = await earningsPdf({ doctor: d, month, rows, today, count, payoutDay: e.payoutDay });
    const fname = `earnings-${nowP.y}-${String(nowP.m).padStart(2, '0')}.pdf`;
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `${req.query.inline ? 'inline' : 'attachment'}; filename="${fname}"`);
    res.send(buf);
  }));
}

const GREEN = '#0B9E3A';
const TEXT = '#12261A';
const MUTED = '#4B5F52';
const BORDER = '#D5EBDC';
const rs = (n) => rupees(n).replace('₹', 'Rs. '); // Helvetica has no rupee glyph

function earningsPdf({ doctor, month, rows, today, count, payoutDay }) {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ size: 'A4', margin: 56, info: { Title: `Earnings ${month}`, Author: doctor?.name || 'Aarogya' } });
    const chunks = [];
    doc.on('data', (c) => chunks.push(c));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);
    const left = 56;
    const right = doc.page.width - 56;
    doc.fillColor(TEXT).font('Helvetica-Bold').fontSize(18).text(`Earnings · ${month}`, left, 56);
    doc.fillColor(MUTED).font('Helvetica').fontSize(11).text(`${doctor?.name || ''}${doctor?.regNo ? ` · Reg. No. ${doctor.regNo}` : ''}`, left, doc.y + 2);
    const ruleY = doc.y + 10;
    doc.moveTo(left, ruleY).lineTo(right, ruleY).lineWidth(2).stroke(GREEN);
    let y = ruleY + 16;
    doc.fillColor(MUTED).fontSize(11).text('Today', left, y);
    doc.fillColor(TEXT).font('Helvetica-Bold').fontSize(22).text(rs(today), left, doc.y + 2);
    doc.fillColor(MUTED).font('Helvetica').fontSize(11).text(`${count} consultation${count === 1 ? '' : 's'}`, left, doc.y + 2);
    y = doc.y + 20;
    doc.fillColor(TEXT).font('Helvetica-Bold').fontSize(13).text('This month', left, y);
    y = doc.y + 8;
    if (!rows.length) {
      doc.fillColor(MUTED).font('Helvetica').fontSize(11).text('No consultations recorded yet this month.', left, y);
      y = doc.y + 8;
    }
    for (const x of rows) {
      doc.fillColor(TEXT).font('Helvetica-Bold').fontSize(12).text(x.name, left, y, { width: 300 });
      doc.font('Helvetica').fontSize(12).text(rs(x.fee || 0), right - 120, y, { width: 120, align: 'right' });
      doc.fillColor(MUTED).fontSize(10).text(`${x.kind} · ${formatDate(x.at)} · ${formatTime(x.at)}`, left, doc.y + 1);
      y = doc.y + 6;
      doc.moveTo(left, y).lineTo(right, y).lineWidth(0.5).stroke(BORDER);
      y += 8;
    }
    const total = rows.reduce((s, x) => s + (x.fee || 0), 0);
    doc.fillColor(TEXT).font('Helvetica-Bold').fontSize(12).text('Listed total', left, y + 4);
    doc.text(rs(total), right - 120, y + 4, { width: 120, align: 'right' });
    doc.fillColor(MUTED).font('Helvetica').fontSize(10)
      .text(`Paid to your bank account every ${payoutDay || 'Monday'}. Made with Aarogya.`, left, doc.page.height - 80, { width: right - left, align: 'center' });
    doc.end();
  });
}
