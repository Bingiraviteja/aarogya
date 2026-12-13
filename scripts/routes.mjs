// Single route table → web/src/routes.js + stub screens. Run once by the foundation; builders replace stubs.
import fs from 'node:fs';
export const ROUTES = [
  // [path, owner, Component, guard, wireframes it covers]
  ['/start', 'onboarding', 'Language', 'none', 'Language'],
  ['/login', 'onboarding', 'Login', 'none', 'Login'],
  ['/', 'onboarding', 'Home', 'patient', 'Main, MainActive'],
  ['/profile', 'onboarding', 'Profile', 'patient', 'Profile'],
  ['/history', 'onboarding', 'History', 'patient', 'History'],
  ['/talk', 'consult-request', 'Talk', 'patient', 'Talk'],
  ['/type', 'consult-request', 'TypeChat', 'patient', 'TypeChat'],
  ['/reports/add', 'consult-request', 'AddReport', 'patient', 'AddReport'],
  ['/emergency', 'consult-request', 'Emergency', 'patient', 'Emergency'],
  ['/c/:cid/doctor', 'consult-request', 'Handoff', 'patient', 'Handoff'],
  ['/c/:cid/summary', 'consult-request', 'MySummary', 'patient', 'MySummary'],
  ['/c/:cid/consent', 'consult-request', 'Consent', 'patient', 'Consent'],
  ['/c/:cid/waiting', 'consult-request', 'Waiting', 'patient', 'Waiting'],
  ['/c/:cid/cancel', 'consult-request', 'CancelCallback', 'patient', 'CancelCallback'],
  ['/c/:cid/new-time', 'consult-request', 'NewTime', 'patient', 'NewTime'],
  ['/c/:cid/incoming', 'consult-call', 'Incoming', 'patient', 'Incoming'],
  ['/c/:cid/missed', 'consult-call', 'Missed', 'patient', 'Missed'],
  ['/c/:cid/call', 'consult-call', 'InCall', 'patient', 'InCall'],
  ['/c/:cid/preparing', 'consult-call', 'Preparing', 'patient', 'Preparing'],
  ['/c/:cid', 'consult-call', 'ConsultResult', 'patient', 'AfterCall (type call), VisitDone (type visit)'],
  ['/c/:cid/transcript', 'consult-call', 'Transcript', 'patient', 'Transcript'],
  ['/c/:cid/rx', 'consult-call', 'Prescription', 'patient', 'Prescription'],
  ['/reminders', 'consult-call', 'Reminders', 'patient', 'Reminders'],
  ['/c/:cid/schedule', 'consult-call', 'Schedule', 'patient', 'Schedule'],
  ['/visit/location', 'hospital', 'HLocation', 'patient', 'HLocation'],
  ['/visit/area', 'hospital', 'Area', 'patient', 'Area'],
  ['/visit/hospitals', 'hospital', 'Hospital', 'patient', 'Hospital'],
  ['/v/:cid/pending', 'hospital', 'VisitPending', 'patient', 'VisitPending'],
  ['/v/:cid', 'hospital', 'VisitBooked', 'patient', 'VisitBooked'],
  ['/v/:cid/cancel', 'hospital', 'CancelVisit', 'patient', 'CancelVisit'],
  ['/v/:cid/checkin', 'hospital', 'CheckIn', 'patient', 'CheckIn'],
  ['/v/:cid/checkin-help', 'hospital', 'CheckInHelp', 'patient', 'CheckInHelp'],
  ['/v/:cid/queue', 'hospital', 'Queue', 'patient', 'Queue'],
  ['/v/:cid/turn', 'hospital', 'Turn', 'patient', 'Turn'],
  ['/v/:cid/room', 'hospital', 'InVisit', 'patient', 'InVisit'],
  ['/buy/location', 'pharmacy-desk', 'Location', 'patient', 'Location'],
  ['/buy/address', 'pharmacy-desk', 'Address', 'patient', 'Address'],
  ['/o/:oid/finding', 'pharmacy-desk', 'Finding', 'patient', 'Finding'],
  ['/o/:oid/stores', 'pharmacy-desk', 'StoreOptions', 'patient', 'StoreOptions'],
  ['/o/:oid/confirm', 'pharmacy-desk', 'Pharmacy', 'patient', 'Pharmacy'],
  ['/o/:oid/placed', 'pharmacy-desk', 'Placed', 'patient', 'Placed'],
  ['/o/:oid/cancel', 'pharmacy-desk', 'CancelOrder', 'patient', 'CancelOrder'],
  ['/o/:oid', 'pharmacy-desk', 'OrderTrack', 'patient', 'OrderTrack'],
  ['/desk', 'pharmacy-desk', 'Reception', 'none', 'Reception'],
  ['/doctor/room/:cid', 'pharmacy-desk', 'Room', 'doctor', 'Room'],
  ['/doctor/room/:cid/live', 'pharmacy-desk', 'RoomLive', 'doctor', 'RoomLive'],
  ['/doctor/login', 'doctor-queue', 'DocLogin', 'none', 'DocLogin'],
  ['/doctor', 'doctor-queue', 'DocHome', 'doctor', 'DocHome'],
  ['/doctor/reminders', 'doctor-queue', 'DocReminders', 'doctor', 'DocReminders'],
  ['/doctor/earnings', 'doctor-queue', 'DocEarnings', 'doctor', 'DocEarnings'],
  ['/doctor/requests', 'doctor-queue', 'DocRequests', 'doctor', 'DocRequests'],
  ['/doctor/c/:cid', 'doctor-queue', 'Doctor', 'doctor', 'Doctor'],
  ['/doctor/c/:cid/past', 'doctor-queue', 'DocPast', 'doctor', 'DocPast'],
  ['/doctor/c/:cid/reports', 'doctor-queue', 'DocReports', 'doctor', 'DocReports'],
  ['/doctor/c/:cid/suggest', 'doctor-queue', 'DocSuggest', 'doctor', 'DocSuggest'],
  ['/doctor/c/:cid/call', 'doctor-rx', 'DocCall', 'doctor', 'DocCall'],
  ['/doctor/c/:cid/no-answer', 'doctor-rx', 'DocNoAnswer', 'doctor', 'DocNoAnswer'],
  ['/doctor/c/:cid/after', 'doctor-rx', 'DocAfter', 'doctor', 'DocAfter'],
  ['/doctor/c/:cid/summary', 'doctor-rx', 'DocSummaryEdit', 'doctor', 'DocSummaryEdit'],
  ['/doctor/c/:cid/type', 'doctor-rx', 'DocType', 'doctor', 'DocType'],
  ['/doctor/c/:cid/no-rx', 'doctor-rx', 'DocNoRx', 'doctor', 'DocNoRx'],
  ['/doctor/c/:cid/rx', 'doctor-rx', 'DocRx', 'doctor', 'DocRx'],
  ['/doctor/c/:cid/rx/:idx', 'doctor-rx', 'DocRxEdit', 'doctor', 'DocRxEdit'],
  ['/doctor/c/:cid/pdf', 'doctor-rx', 'DocPdf', 'doctor', 'DocPdf'],
  ['/doctor/room/:cid/pdf', 'doctor-rx', 'RoomPdf', 'doctor', 'RoomPdf'],
  // Not in the wireframes: screens for what the voice backend added (memory, nudges, nearby places).
  ['/today', 'care', 'Today', 'patient', '(new) Today: nudges from memory'],
  ['/memory', 'care', 'Memory', 'patient', '(new) My health record'],
  ['/nearby', 'care', 'Nearby', 'patient', '(new) Find nearby'],
];
if (process.argv[1] && process.argv[1].endsWith('routes.mjs')) {
  const lines = ['// GENERATED by scripts/routes.mjs — the route table. Builders: do not edit; replace your stub screens instead.', "import { lazy } from 'react';", '', 'export const ROUTES = ['];
  for (const [p, owner, comp, guard, wf] of ROUTES) {
    lines.push(`  { path: '${p}', owner: '${owner}', name: '${comp}', guard: '${guard}', wireframes: '${wf}', Component: lazy(() => import('./screens/${owner}/${comp}.jsx')) },`);
    const f = `web/src/screens/${owner}/${comp}.jsx`;
    fs.mkdirSync(`web/src/screens/${owner}`, { recursive: true });
    if (!fs.existsSync(f)) fs.writeFileSync(f, `// STUB (${owner}): replace with the real screen. Wireframe(s): ${wf}
import React from 'react';
import { Screen, TopBar } from '../../ui/index.js';

export default function ${comp}() {
  return (
    <Screen testid="stub-${comp}">
      <TopBar back title="${comp}" />
      <p>TODO: ${wf}</p>
    </Screen>
  );
}
`);
  }
  lines.push('];', '');
  fs.writeFileSync('web/src/routes.js', lines.join('\n'));
  const io = 'web/src/screens/consult-call/IncomingOverlay.jsx';
  if (!fs.existsSync(io)) fs.writeFileSync(io, `// STUB (consult-call): full-screen Incoming call overlay shown on ANY patient screen on 'call.ringing'.
export default function IncomingOverlay() {
  return null;
}
`);
  console.log(ROUTES.length, 'routes');
}
