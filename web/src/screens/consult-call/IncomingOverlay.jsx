// Global incoming-call overlay: mounted by App on every patient screen. On 'call.ringing' it covers the screen
// with the Incoming view (ringtone + vibration); it closes when the call is answered, declined, missed or ended.
import React, { useCallback, useEffect, useState } from 'react';
import { useLocation } from 'react-router-dom';
import { api, useLive } from '../../api.js';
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

  // A call may already be ringing when the app opens (push notification tap, refresh).
  useEffect(() => {
    let alive = true;
    api.get('/api/consults', { role: 'patient' }).then((r) => {
      // Only a ring from the last minute (demo fixtures sit in 'ringing' forever: leave those to their route).
      const fresh = (c) => c.status === 'ringing' && !c.fixture && Date.now() - new Date(c.call?.ringAt || 0).getTime() < 60000;
      const ringing = (r?.consults || []).filter(fresh).slice(-1)[0];
      if (alive && ringing) setConsult(ringing);
    }).catch(() => {});
    return () => { alive = false; };
  }, []);

  if (!consult) return null;
  // The Incoming route and the call screen show the call themselves.
  if (loc.pathname === `/c/${consult.id}/incoming` || loc.pathname === `/c/${consult.id}/call`) return null;
  return <IncomingView consult={consult} overlay onDone={() => setConsult(null)} />;
}
