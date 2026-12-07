const TOKEN_KEY = 'eduvault_token';
const REFRESH_KEY = 'eduvault_refresh';

let refreshPromise = null;

export function getToken() {
  return localStorage.getItem(TOKEN_KEY) || '';
}

export function setToken(token) {
  if (token) localStorage.setItem(TOKEN_KEY, token);
  else localStorage.removeItem(TOKEN_KEY);
}

export function getRefreshToken() {
  return localStorage.getItem(REFRESH_KEY) || '';
}

export function setRefreshToken(token) {
  if (token) localStorage.setItem(REFRESH_KEY, token);
  else localStorage.removeItem(REFRESH_KEY);
}

export function clearSession() {
  setToken('');
  setRefreshToken('');
  // Drop every tenant/user-scoped cache so the next account on a shared
  // machine never sees the previous tenant's slug, feature gates or tour state.
  try {
    const keep = new Set(['eduvault_platform_theme']);
    Object.keys(localStorage)
      .filter((key) => key.startsWith('eduvault_') && !keep.has(key))
      .forEach((key) => localStorage.removeItem(key));
  } catch {
    /* storage unavailable — nothing to purge */
  }
}

async function refreshAccessToken() {
  const rt = getRefreshToken();
  if (!rt) return null;
  if (!refreshPromise) {
    refreshPromise = fetch('/api/v1/auth/refresh', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ refresh_token: rt }),
    })
      .then(async (res) => {
        if (!res.ok) return null;
        const data = await res.json();
        setToken(data.access_token);
        setRefreshToken(data.refresh_token);
        return data.access_token;
      })
      .catch(() => null)
      .finally(() => {
        refreshPromise = null;
      });
  }
  return refreshPromise;
}

function notifySessionExpired() {
  if (typeof window !== 'undefined') window.dispatchEvent(new Event('eduvault:session-expired'));
}

export async function apiFetch(path, options = {}, allowRetry = true) {
  const build = (tok) => {
    const headers = { ...(options.headers || {}) };
    if (tok) headers.Authorization = `Bearer ${tok}`;
    if (!(options.body instanceof FormData) && options.body && !headers['Content-Type']) {
      headers['Content-Type'] = 'application/json';
    }
    return fetch(`/api/v1${path}`, { ...options, headers });
  };

  let res = await build(getToken());

  const isAuthCall = path.startsWith('/auth/login') || path.startsWith('/auth/refresh') || path.startsWith('/auth/register');
  if (res.status === 401 && allowRetry && !isAuthCall) {
    const newToken = await refreshAccessToken();
    if (newToken) {
      res = await build(newToken);
    } else {
      clearSession();
      notifySessionExpired();
    }
  }

  if (!res.ok) {
    let msg = `Request failed (${res.status})`;
    try {
      const err = await res.json();
      msg = err.detail || err.message || msg;
    } catch {}
    const error = new Error(msg);
    error.status = res.status;
    throw error;
  }
  if (res.status === 204) return null;
  const ct = res.headers.get('content-type') || '';
  if (ct.includes('application/json')) return res.json();
  return res;
}

/** Stream a Server-Sent-Events POST and hand every JSON frame to `onEvent`. */
export async function apiStream(path, body, onEvent, signal) {
  const res = await fetch(`/api/v1${path}`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Accept: 'text/event-stream',
      ...(getToken() ? { Authorization: `Bearer ${getToken()}` } : {}),
    },
    body: JSON.stringify(body || {}),
    signal,
  });
  if (!res.ok) {
    let msg = `Request failed (${res.status})`;
    try {
      const err = await res.json();
      msg = err.detail || err.message || msg;
    } catch {}
    throw new Error(msg);
  }
  if (!res.body) throw new Error('Streaming is not supported by this browser.');

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    let idx = buffer.indexOf('\n\n');
    while (idx !== -1) {
      const frame = buffer.slice(0, idx);
      buffer = buffer.slice(idx + 2);
      idx = buffer.indexOf('\n\n');
      for (const line of frame.split('\n')) {
        if (!line.startsWith('data:')) continue;
        const raw = line.slice(5).trim();
        if (!raw) continue;
        try {
          onEvent?.(JSON.parse(raw));
        } catch {}
      }
    }
  }
}

export async function logoutSession() {
  const rt = getRefreshToken();
  clearSession();
  if (!rt) return;
  try {
    await fetch('/api/v1/auth/logout', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ refresh_token: rt }),
    });
  } catch {}
}

export function resolveMediaUrl(url) {
  if (!url) return '';
  if (url.startsWith('http://') || url.startsWith('https://') || url.startsWith('/')) return url;
  return `/${url}`;
}

export async function downloadStudentsCsv() {
  const token = getToken();
  const res = await fetch('/api/v1/students/export/csv', {
    headers: { Authorization: `Bearer ${token}` },
  });
  if (!res.ok) throw new Error('CSV export failed');
  const blob = await res.blob();
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = 'students_directory.csv';
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}
