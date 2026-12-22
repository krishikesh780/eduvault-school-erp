/**
 * Tenant preview session.
 *
 * The Super Admin Plugins console can run any module against that vertical's
 * sandbox QA tenant. The preview token lives in `sessionStorage` — which is
 * per-tab — so the admin's own `localStorage` session is never overwritten and
 * the console stays signed in everywhere else.
 *
 * Reads/writes are defensive: a browser with storage disabled must fall back to
 * "no preview" rather than throw and blank the app.
 */
const PREVIEW_KEY = 'eduvault_preview';

function storage() {
  try {
    return typeof window !== 'undefined' ? window.sessionStorage : null;
  } catch {
    return null;
  }
}

export function readPreview() {
  const store = storage();
  if (!store) return null;
  try {
    const raw = store.getItem(PREVIEW_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || !parsed.token) return null;
    return parsed;
  } catch {
    return null;
  }
}

export function writePreview(data) {
  const store = storage();
  if (!store || !data?.token) return;
  try {
    store.setItem(PREVIEW_KEY, JSON.stringify(data));
  } catch {
    /* quota or private mode — the preview simply won't persist a reload */
  }
}

export function clearPreview() {
  const store = storage();
  if (!store) return;
  try {
    store.removeItem(PREVIEW_KEY);
  } catch {}
}

/** Mutate the stored preview in place (used to swap in a renewed token). */
export function patchPreview(patch) {
  const current = readPreview();
  if (!current) return null;
  const next = { ...current, ...(patch || {}) };
  writePreview(next);
  return next;
}

export function isPreviewExpired(session = readPreview()) {
  if (!session) return false;
  if (!session.expires_at) return false;
  // 20s of slack so a token never dies mid-request.
  return Date.now() > Number(session.expires_at) - 20_000;
}

export function isPreviewActive() {
  return Boolean(readPreview()?.token);
}

/**
 * Turn a `POST .../sandbox/token` response into a preview session, then leave
 * the caller to navigate. `tenant_path` is the real client route to open.
 */
export function startPreview(payload) {
  if (!payload?.access_token) return null;
  const session = {
    token: payload.access_token,
    admin_token: payload.admin_token || '',
    module_key: payload.module_key || '',
    school_id: payload.school_id || null,
    school_name: payload.school_name || payload.category_label || 'Sandbox tenant',
    category: payload.category || '',
    category_label: payload.category_label || '',
    tenant_path: payload.tenant_path || '/dashboard',
    website_slug: payload.website_slug || '',
    public_path: payload.public_path || '',
    expires_at: Date.now() + Math.max(60, Number(payload.expires_in) || 1800) * 1000,
  };
  writePreview(session);
  return session;
}
