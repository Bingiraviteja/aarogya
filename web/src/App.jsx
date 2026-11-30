import { lazy, Suspense, useEffect } from 'react';
import { navigate, useLocation } from './lib/router.js';
import DemoNav from './components/DemoNav.jsx';
import Patient from './screens/Patient.jsx';

// One app, two sides (SPEC_V3): `/` welcome (talk straight away, or go to "My health" / "I'm a doctor"),
// `/me` the patient side, `/doctor` the doctor side. The welcome screen loads first; the others are fetched
// only when opened. /design is the design-system reference for developers (not linked from any screen).
const MyHealth = lazy(() => import('./screens/MyHealth.jsx'));
const Doctor = lazy(() => import('./screens/Doctor.jsx'));
const Gallery = lazy(() => import('./screens/Gallery.jsx'));
const DebugTimings = lazy(() => import('./components/DebugTimings.jsx'));
const Flow = lazy(() => import('./flow/Flow.jsx'));

const SCREENS = { '/me': MyHealth, '/me/talk': MyHealth, '/doctor': Doctor, '/design': Gallery };

export default function App() {
  const { path, search } = useLocation();
  const kiosk = search.get('kiosk') === '1';
  // The old follow-up page is now the patient's incoming call in My health.
  useEffect(() => {
    if (path === '/followup') navigate('/me', { replace: true });
  }, [path]);
  if (path === '/followup') return <div className="world min-h-[100dvh]" />;
  const Screen = path.startsWith('/flow') ? Flow : SCREENS[path] || Patient;
  // The doctor and My health screens keep their state across their own sub-routes.
  const key = path.startsWith('/me') ? '/me' : path + (kiosk ? '?k' : '');
  return (
    <>
      <Suspense fallback={<div className="world min-h-[100dvh]" />}>
        <Screen key={key} kiosk={kiosk} path={path} />
      </Suspense>
      {(path.startsWith('/me') || path === '/doctor') && !kiosk && <DemoNav path={path} />}
      {search.get('debug') === '1' && <Suspense fallback={null}><DebugTimings /></Suspense>}
    </>
  );
}
