// Shared e2e helpers. API calls go straight to the Node server (PORT); pages run on the Vite dev server.
export const API = `http://localhost:${Number(process.env.PORT || 4100)}`;

export async function apiCall(request, method, path, { token, data } = {}) {
  const res = await request.fetch(`${API}${path}`, {
    method, data, headers: token ? { Authorization: `Bearer ${token}` } : {},
  });
  const body = await res.json().catch(() => null);
  if (!res.ok()) throw new Error(`${method} ${path} → ${res.status()} ${JSON.stringify(body)}`);
  return body;
}

/** Sign in through the API and put the token into the page's localStorage before the app loads. */
export async function signIn(page, request, { role = 'patient', phone = '9000000001' } = {}) {
  const { token, user } = await apiCall(request, 'POST', '/api/auth/verify', { data: { phone, code: '123456', role } });
  await page.addInitScript(([r, t, u]) => {
    localStorage.setItem(`aarogya.token.${r}`, t);
    localStorage.setItem(`aarogya.user.${r}`, JSON.stringify(u));
  }, [role, token, user]);
  return { token, user };
}

export async function resetDemo(request) {
  return apiCall(request, 'POST', '/api/demo/reset');
}

export async function fixtures(request, fresh = true) {
  return apiCall(request, 'POST', '/api/demo/fixtures', { data: { fresh } });
}

/** Collect console errors + page errors; call .check() at the end. */
export function watchErrors(page) {
  const errors = [];
  page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
  page.on('console', (m) => {
    if (m.type() !== 'error') return;
    const t = m.text();
    if (/favicon|fonts\.g|Failed to load resource: net::ERR_|WebSocket|status of 40[134]/.test(t)) return;
    errors.push(`console: ${t}`);
  });
  return { errors };
}
