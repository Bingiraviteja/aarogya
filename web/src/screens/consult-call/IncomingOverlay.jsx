// Global incoming-call overlay: mounted by App on every patient screen. On 'call.ringing' it covers the screen
// with the Incoming view (ringtone + vibration); it closes when the call is answered, declined, missed or ended.
import React, { useCallback, useEffect, useState } from 'react';
import { useLocation } from 'react-router-dom';
import { api, useLive, useCatchUp } from '../../api.js';
import { IncomingView } from './Incoming.jsx';

export default function IncomingOverlay() {
  const loc = useLocation();
  const [consult, setConsult] = useState(null);

  const show = useCallback(async (consultId) => {
    try {
      const c = await api.get(`/api/consults/${consultId}`, { role: 'patient' });
      setConsult(c && c.status === 'ringing' ? c : null);
    } catch { /* ignore */ }
  }, []);

  useLive(['call.ringing'], (ev) => { if (ev.consultId) show(ev.consultId); }, { role: 'patient' });
  useLive(['call.answered', 'call.declined', 'call.missed', 'call.ended', 'consult.updated'], (ev) => {
    setConsult((cur) => {
      if (!cur) return cur;
      if (ev.data?.reset) return null;
      if (ev.consultId === cur.id && ev.data?.status && ev.data.status !== 'ringing') return null;
      return cur;
    });
  }, { role: 'patient' });

  // A call may already be ringing when the app opens (push notification tap, refresh), or may have started
  // ringing while the phone was asleep and the live connection was down: look again whenever we come back.
  const look = useCallback(() => {
    api.get('/api/consults', { role: 'patient' }).then((r) => {
      // Demo fixtures sit in 'ringing' for ever: leave those to their route. The server ends a real ring itself.
      const ringing = (r?.consults || []).filter((c) => c.status === 'ringing' && !c.fixture).slice(-1)[0];
      setConsult((cur) => ringing || (cur && (r?.consults || []).some((c) => c.id === cur.id && c.status === 'ringing') ? cur : null));
    }).catch(() => {});
  }, []);
  useEffect(() => { look(); }, [look]);
  useCatchUp(look, 'patient');

  if (!consult) return null;
  // The Incoming route and the call screen show the call themselves.
  if (loc.pathname === `/c/${consult.id}/incoming` || loc.pathname === `/c/${consult.id}/call`) return null;
  return <IncomingView consult={consult} overlay onDone={() => setConsult(null)} />;
}
