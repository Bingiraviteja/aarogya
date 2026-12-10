// Router: every route from routes.js (generated), role guards, the global incoming-call overlay, /__screens.
import React, { Suspense, useEffect, useState } from 'react';
import { Routes, Route, Navigate, useLocation } from 'react-router-dom';
import { ROUTES } from './routes.js';
import { auth, api, onAuthChange, currentRole } from './api.js';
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
  if (guard === 'patient' && !auth.signedIn('patient')) return <Navigate to="/start" replace state={{ from: loc.pathname + loc.search }} />;
  if (guard === 'doctor' && !auth.signedIn('doctor')) return <Navigate to="/doctor/login" replace state={{ from: loc.pathname + loc.search }} />;
  return children;
}

class Boundary extends React.Component {
  constructor(p) { super(p); this.state = { error: null }; }
  static getDerivedStateFromError(error) { return { error }; }
  componentDidUpdate(prev) { if (prev.path !== this.props.path && this.state.error) this.setState({ error: null }); }
  render() {
    if (this.state.error) {
      return (
        <div role="alert" style={{ maxWidth: 480, margin: '0 auto', padding: 24, display: 'flex', flexDirection: 'column', gap: 12 }}>
          <h1 style={{ margin: 0, fontSize: 20 }}>This screen hit a problem</h1>
          <div style={{ color: '#4B5F52' }}>{String(this.state.error.message || this.state.error)}</div>
          <a href="/" style={{ fontWeight: 600 }}>Go home</a>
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
