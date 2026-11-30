import React from 'react';
import { createRoot } from 'react-dom/client';
// Self-hosted fonts (no CDN at runtime). Each file declares unicode-range subsets, so a browser only
// downloads the scripts a page actually shows. Poppins: Latin text; Baloo 2 family: Indic text; Nunito: fallback.
import '@fontsource/poppins/400.css';
import '@fontsource/poppins/500.css';
import '@fontsource/poppins/600.css';
import '@fontsource/poppins/700.css';
import '@fontsource/poppins/800.css';
import '@fontsource-variable/nunito';
import '@fontsource-variable/baloo-2';
import '@fontsource-variable/baloo-tamma-2';
import '@fontsource-variable/baloo-thambi-2';
import '@fontsource-variable/baloo-tammudu-2';
import '@fontsource-variable/baloo-da-2';
import './index.css';
import App from './App.jsx';

createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
);

// The first screen is laid out (which starts its fonts loading) but shown only once they have arrived, or after
// 1.5 s at most, so text never jumps when a script's font swaps in.
const reveal = () => document.documentElement.classList.add('fonts-ready');
requestAnimationFrame(() => Promise.race([document.fonts?.ready, new Promise((r) => setTimeout(r, 1500))]).then(reveal, reveal));
