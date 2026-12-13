/* Imported into the generated service worker: web push + notification clicks. */
self.addEventListener('push', (event) => {
  let data = {};
  try { data = event.data ? event.data.json() : {}; } catch { data = { title: 'Aarogya', body: event.data && event.data.text() }; }
  const title = data.title || 'Aarogya';
  const opts = {
    body: data.body || '',
    icon: '/icons/icon-192.png',
    badge: '/icons/icon-192.png',
    tag: data.tag || undefined,
    renotify: !!data.tag,
    requireInteraction: !!data.urgent,
    vibrate: data.urgent ? [300, 150, 300, 150, 300] : [120],
    data: { url: data.url || '/', nudge: data.nudge || null },
    // A nudge from Aarogya's memory carries its answers as buttons (Done, Later), in the person's language.
    actions: Array.isArray(data.actions) ? data.actions.slice(0, 2) : [],
  };
  event.waitUntil(self.registration.showNotification(title, opts));
});
// A tap opens the app in the right window: a doctor's notification in a doctor window, a patient's in a patient
// window. A window on a live call screen is only focused, never navigated (that would drop the call); the app's
// own overlay there shows what happened. No matching window: open a new one.
const isDoctorPath = (p) => p === '/doctor' || p.startsWith('/doctor/');
const onCallScreen = (p) => /^\/(doctor\/)?c\/[^/]+\/call\/?$/.test(p) || /^\/doctor\/room\/[^/]+\/live\/?$/.test(p) || /^\/v\/[^/]+\/room\/?$/.test(p);
self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  // A button on a nudge: the answer goes straight back into memory, without opening the app.
  const nudge = event.notification.data && event.notification.data.nudge;
  if (event.action && nudge && nudge.id && nudge.key) {
    event.waitUntil(fetch(`/api/nudges/${nudge.id}/answer`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ key: nudge.key, outcome: event.action }),
    }).catch(() => {}));
    return;
  }
  const url = new URL((event.notification.data && event.notification.data.url) || '/', self.location.origin);
  const doctor = isDoctorPath(url.pathname);
  event.waitUntil((async () => {
    const all = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    const same = all.filter((c) => {
      try {
        const u = new URL(c.url);
        return u.origin === url.origin && isDoctorPath(u.pathname) === doctor;
      } catch { return false; }
    });
    if (!same.length) { await self.clients.openWindow(url.href); return; }
    const path = (c) => { try { return new URL(c.url).pathname; } catch { return ''; } };
    // Prefer a window already on that page, then the focused one, then any.
    const pick = same.find((c) => path(c) === url.pathname) || same.find((c) => c.focused) || same[0];
    if (onCallScreen(path(pick)) || path(pick) === url.pathname) {
      if ('focus' in pick) await pick.focus();
      return;
    }
    try {
      if ('navigate' in pick) { const nav = await pick.navigate(url.href); await (nav || pick).focus(); return; }
    } catch { /* not controlled by this worker: fall through */ }
    if ('focus' in pick) await pick.focus();
    else await self.clients.openWindow(url.href);
  })());
});
