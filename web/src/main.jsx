import React from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import App from './App.jsx';
import { primeAudio } from './voice/live.js';

// Patient taps wake the voice audio so the Talk screen can speak and listen on phones (see voice/live.js).
// Not on the doctor or desk screens, which never use it.
document.addEventListener('pointerdown', () => {
  if (!/^\/(doctor|desk)/.test(location.pathname)) primeAudio();
}, { capture: true, passive: true });

createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    {/* Future flags set explicitly (silences the v7 warnings). startTransition stays off: wrapping navigations in a transition races the screens' status redirects. */}
    <BrowserRouter future={{ v7_startTransition: false, v7_relativeSplatPath: true }}>
      <App />
    </BrowserRouter>
  </React.StrictMode>,
);
