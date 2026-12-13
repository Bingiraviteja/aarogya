// Router: every route from routes.js (generated), role guards, the global incoming-call overlay, /__screens.
import React, { Suspense, useEffect, useState } from 'react';
import { Routes, Route, Navigate, useLocation } from 'react-router-dom';
import { ROUTES } from './routes.js';
import { auth, api, onAuthChange, currentRole, useLive } from './api.js';
import { syncLangFromUser } from './i18n/index.js';
import { Loading } from './ui/index.js';
import IncomingOverlay from './screens/consult-call/IncomingOverlay.jsx';
import ScreensIndex from './ScreensIndex.jsx';

function useAuthTick() {
  const [, setN] = useState(0);
  useEffect(() => onAuthChange(() => setN((n) => n + 1)), []);
}

function Guard({ guard, children }) {
  const loc = useLocation();
  useAuthTick();
  if (guard === 'patient' && !auth.signedIn('patient')) {
    // The installed app always opens at "/". A phone that is only signed in as a doctor belongs on the doctor's home.
    if (loc.pathname === '/' && auth.signedIn('doctor')) return <Navigate to="/doctor" replace />;
    return <Navigate to="/start" replace state={{ from: loc.pathname + loc.search }} />;
  }
  if (guard === 'doctor' && !auth.signedIn('doctor')) return <Navigate to="/doctor/login" replace state={{ from: loc.pathname + loc.search }} />;
  return children;
}

class Boundary extends React.Component {
  constructor(p) { super(p); this.state = { error: null }; }
  static getDerivedStateFromError(error) { return { error }; }
  componentDidCatch(error) {
    // After a new version is published the old page asks for code files that no longer exist. Loading the page
    // again gets the new version and keeps the person on the same screen. Once only, so a real fault still shows.
    const stale = /dynamically imported module|Importing a module script failed|error loading dynamically|ChunkLoadError|Failed to fetch/i.test(String(error?.message || error));
    try {
      const last = Number(sessionStorage.getItem('aarogya.reloaded') || 0);
      if (stale && Date.now() - last > 30000) {
        sessionStorage.setItem('aarogya.reloaded', String(Date.now()));
        window.location.reload();
      }
    } catch { /* private mode: show the message */ }
  }
  componentDidUpdate(prev) { if (prev.path !== this.props.path && this.state.error) this.setState({ error: null }); }
  render() {
    if (this.state.error) {
      return (
        <div role="alert" style={{ maxWidth: 480, margin: '0 auto', padding: 24, display: 'flex', flexDirection: 'column', gap: 12 }}>
          <h1 style={{ margin: 0, fontSize: 20 }}>This screen hit a problem</h1>
          <div style={{ color: '#4B5F52' }}>{String(this.state.error.message || this.state.error)}</div>
          <a href={String(this.props.path || '').startsWith('/doctor') ? '/doctor' : '/'} style={{ fontWeight: 600 }}>Go home</a>
        </div>
      );
    }
    return this.props.children;
  }
}

export default function App() {
  const loc = useLocation();
  const role = currentRole(loc.pathname);
  useAuthTick();

  // One live connection for as long as this person is signed in, whichever screen is open. Without it the
  // connection closed on screens that listen to nothing, and the server took a doctor who was there for absent.
  useLive(role !== 'desk' && auth.signedIn(role) ? '*' : '', () => {}, { role });

  // Keep the app's language in step with the signed-in patient.
  useEffect(() => {
    if (role !== 'patient' || !auth.signedIn('patient')) return;
    api.get('/api/me', { role: 'patient' }).then((r) => { if (r && r.user) { auth.setUser('patient', r.user); syncLangFromUser(r.user); } }).catch((e) => {
      if (e && e.status === 401) auth.signOut('patient');
    });
  }, [role]);

  return (
    <Boundary path={loc.pathname}>
      <Suspense fallback={<Loading />}>
        <Routes>
          {ROUTES.map((r) => (
            <Route key={r.path} path={r.path} element={<Guard guard={r.guard}><r.Component /></Guard>} />
          ))}
          <Route path="/__screens" element={<ScreensIndex />} />
          <Route path="*" element={<Navigate to={role === 'doctor' ? '/doctor' : '/'} replace />} />
        </Routes>
      </Suspense>
      {role === 'patient' && auth.signedIn('patient') ? <IncomingOverlay /> : null}
    </Boundary>
  );
}
