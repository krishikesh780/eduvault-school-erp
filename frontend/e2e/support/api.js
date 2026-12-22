// Thin REST client for the FastAPI backend, used by fixtures/teardown so tests
// assert against real data instead of assuming a clean DB.

export const API = process.env.E2E_API_URL || 'http://127.0.0.1:8020/api/v1';

export const ADMIN = {
  email: process.env.E2E_ADMIN_EMAIL || 'admin@eduvault.in',
  password: process.env.E2E_ADMIN_PASSWORD || '',
};

export const TENANTS = {
  // School A (CBSE) — 9 published sites exist; dpia owns slug delhi-public-international-academy
  a: {
    email: process.env.E2E_TENANT_A_EMAIL || 'dpia@eduvault.in',
    password: process.env.E2E_TENANT_A_PASSWORD || '',
  },
  // School B — used for cross-tenant isolation checks
  b: {
    email: process.env.E2E_TENANT_B_EMAIL || 'xaviers@eduvault.in',
    password: process.env.E2E_TENANT_B_PASSWORD || '',
  },
};

/** Raw request that never throws on non-2xx — callers assert the status. */
export async function call(request, method, path, { token, data } = {}) {
  const res = await request.fetch(`${API}${path}`, {
    method,
    headers: token ? { Authorization: `Bearer ${token}` } : {},
    data,
    failOnStatusCode: false,
  });
  const text = await res.text();
  let body = null;
  try {
    body = text ? JSON.parse(text) : null;
  } catch {
    body = { _raw: text };
  }
  return { status: res.status(), body, text };
}

export const get = (request, path, token) => call(request, 'GET', path, { token });
export const post = (request, path, token, data) => call(request, 'POST', path, { token, data });
export const put = (request, path, token, data) => call(request, 'PUT', path, { token, data });
export const del = (request, path, token) => call(request, 'DELETE', path, { token });

/** Login and return {access_token, refresh_token, school}. */
export async function login(request, creds) {
  const res = await post(request, '/auth/login', null, creds);
  if (res.status !== 200) {
    throw new Error(`login failed for ${creds.email}: ${res.status} ${res.text.slice(0, 200)}`);
  }
  return res.body;
}

export async function adminLogin(request) {
  return login(request, ADMIN);
}

/** All client rows the Super Admin console uses (school + website payload). */
export async function adminClients(request, token) {
  const res = await get(request, '/website/admin/all', token);
  if (res.status !== 200) throw new Error(`admin/all failed: ${res.status} ${res.text.slice(0, 200)}`);
  return res.body.items || [];
}

/**
 * Pick a client deterministically. `filter` receives the raw row.
 * Returns { school, website } — the shape /website/admin/all emits.
 */
export async function pickClient(request, token, filter = () => true) {
  const rows = await adminClients(request, token);
  const row = rows.find(filter);
  if (!row) throw new Error('no client matched the selector');
  return row;
}
