// doctor-rx flow: extra doctor routes for DocNoRx / DocPdf / RoomPdf.
//
//   POST /api/doctor/consults/:id/follow-up {on, days=3} → consult view
//        "Remind me to call Ravi in 3 days": creates (on) or removes (off) the doctor's reminder for this consult
//        right away, before or after sending, so the toggle survives a refresh and shows on DocHome / DocReminders.
export default function doctorRxFlow(r, ctx) {
  const { auth, HttpError, store, emit, emitConsult, consultView } = ctx;

  function load(req) {
    const c = store.getConsult(req.params.id);
    if (!c) throw new HttpError(404, 'consultation not found');
    if (c.doctorId !== req.userId) throw new HttpError(403, 'not your patient');
    return c;
  }

  r.post('/doctor/consults/:id/follow-up', auth('doctor'), (req, res, next) => {
    try {
      const c = load(req);
      const db = ctx.db();
      const on = !!req.body?.on;
      const days = Math.max(1, Math.min(60, Number(req.body?.days) || 3));
      // Drop the follow-up reminder(s) this consult already has.
      for (let i = db.doctorReminders.length - 1; i >= 0; i--) {
        const x = db.doctorReminders[i];
        if (x.consultId === c.id && (x.followUp || x.sub?.includes('you set this after'))) db.doctorReminders.splice(i, 1);
      }
      if (on) {
        const p = store.getPatient(c.patientId);
        const at = new Date(Date.now() + days * 86400000).toISOString();
        store.insert('doctorReminders', {
          id: store.newId('dr'), doctorId: c.doctorId, consultId: c.id, at, followUp: true,
          text: `Call ${p?.name || 'the patient'}${p?.age ? `, ${p.age}` : ''}`,
          sub: `${c.intake?.concern || 'Follow-up'} · you set this after the ${c.type === 'visit' ? 'visit' : 'call'}`,
        });
        c.followUp = { doctorReminderAt: at, days };
      } else {
        c.followUp = null;
      }
      store.save();
      emitConsult(c, 'consult.updated', { followUp: !!c.followUp });
      emit([c.doctorId], { type: 'doctor.queue', consultId: c.id, data: { reminders: true } });
      res.json(consultView(c));
    } catch (e) {
      next(e);
    }
  });
}
