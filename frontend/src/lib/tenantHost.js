// Wildcard-subdomain tenant router.
// gd-school.selectionaim.com  →  slug "gd-school"
// gd-school.localhost       →  slug "gd-school"  (local demo)
const RESERVED = new Set([
  'www', 'app', 'api', 'admin', 'mail', 'smtp', 'ftp', 'cdn',
  'static', 'assets', 'uploads', 'docs', 'blog', 'status', 'support', 'help',
  // Hosts that serve the main SaaS app itself (never a tenant website):
  'smartweb', 'erp',
]);

export const SAAS_ROOT_DOMAIN =
  (import.meta.env.VITE_SAAS_ROOT_DOMAIN || 'selectionaim.com').toLowerCase();

function rootDomain() {
  return SAAS_ROOT_DOMAIN;
}

/** Slug for the current host, or '' when we are on the main app domain. */
export function tenantSlug(hostname = window.location.hostname) {
  const host = String(hostname || '').toLowerCase().split(':')[0].replace(/\.$/, '');
  if (!host) return '';
  if (host === 'localhost' || /^\d+\.\d+\.\d+\.\d+$/.test(host)) return '';

  let label = '';
  if (host.endsWith(`.${rootDomain()}`)) {
    label = host.slice(0, -(rootDomain().length + 1));
  } else if (host.endsWith('.localhost')) {
    label = host.slice(0, -'.localhost'.length);
  } else {
    return '';
  }
  // keep only the left-most label (a.b.root → a)
  label = label.split('.').filter(Boolean)[0] || '';
  return RESERVED.has(label) ? '' : label;
}

/** Path to use for internal links when the page is served from a subdomain. */
export function tenantPathPrefix() {
  return tenantSlug() ? '' : '';
}

/**
 * True when the page is served from a hostname that is NOT ours.
 *
 * Tenant subdomains (`slug.selectionaim.com`) and the platform's own hosts
 * (localhost, raw IPs, *.run.app previews) are excluded — everything else is a
 * client's own domain and must be resolved through /public/resolve-host.
 */
const PLATFORM_SUFFIXES = [
  '.run.app', '.web.app', '.firebaseapp.com', '.onrender.com',
  '.ngrok-free.app', '.ngrok.io', '.vercel.app', '.netlify.app',
];

export function isCustomHost(hostname = window.location.hostname) {
  const host = String(hostname || '').toLowerCase().split(':')[0].replace(/\.$/, '');
  if (!host) return false;
  if (host === 'localhost' || host === '127.0.0.1' || host.endsWith('.localhost')) return false;
  if (/^\d+\.\d+\.\d+\.\d+$/.test(host) || host.includes(':')) return false;
  if (host === rootDomain() || host.endsWith(`.${rootDomain()}`)) return false;
  if (PLATFORM_SUFFIXES.some((suffix) => host.endsWith(suffix))) return false;
  return host.includes('.');
}

/** Host of the main SaaS app (subdomain stripped off), e.g. 'selectionaim.com'. */
export function appBaseHost(hostname = window.location.hostname, port = window.location.port) {
  const host = String(hostname || '').toLowerCase();
  const slug = tenantSlug(host);
  if (!slug) return host + (port ? `:${port}` : '');
  if (host.endsWith('.localhost')) {
    return `localhost${port ? `:${port}` : ''}`;
  }
  return host.slice(slug.length + 1);
}

/**
 * Absolute login URL for the main app, or `''` when this host already is the app.
 *
 * Awaits the host resolution first, because the app origin is not derivable from
 * a client domain: the apex is the marketing site and production runs the app on
 * `smartweb.selectionaim.com`. `?school=` carries which client the visitor came
 * from (context only — credentials still decide the tenant).
 */
export async function appLoginUrl(slug) {
  if (isCustomHost() || tenantSlug()) {
    if (!resolveSettled()) await resolveCustomHost();
  }
  if (isAppHost()) return '';
  const base = `${appBaseUrl()}/login`;
  const target = String(slug || cachedSlug() || tenantSlug() || '').trim();
  return target ? `${base}?school=${encodeURIComponent(target)}` : base;
}

// ---------------------------------------------------------------------------
// App origin
// ---------------------------------------------------------------------------

// The app origin is never guessable from a client domain: the apex
// (`selectionaim.com`) is the marketing site and a client domain only serves the
// public website. Production actually runs the app on `PUBLIC_APP_URL`
// (`https://smartweb.selectionaim.com`), so the server tells us — `/public/resolve-host`
// is already called on every custom host, so this costs no extra round trip.
let _appBaseUrl = '';
let _resolvedSlug = '';
let _resolveSettled = false;

function _trimBase(value) {
  return String(value || '').trim().replace(/\/+$/, '');
}

/**
 * Origin of the main app, e.g. `https://smartweb.selectionaim.com`.
 *
 * Order: value reported by the server → `VITE_APP_BASE_URL` → current origin on
 * the app host → `protocol//rootDomain` (last resort, kept for local dev).
 */
export function appBaseUrl() {
  if (_appBaseUrl) return _appBaseUrl;
  const configured = _trimBase(import.meta.env.VITE_APP_BASE_URL);
  if (configured) return configured;
  // Local demo: `gd-school.localhost` is served by the same Vite dev server, so
  // the app host is `localhost:<port>` and is derivable without the server.
  if (String(window.location.hostname || '').toLowerCase().endsWith('.localhost')) {
    return `${window.location.protocol}//${appBaseHost()}`;
  }
  if (!isCustomHost() && !tenantSlug()) return _trimBase(window.location.origin);
  // Unresolved client host (the lookup failed): the apex is the only predictable
  // host. `isAppHost` refuses client hosts, so this cannot become a redirect loop.
  return `${window.location.protocol}//${rootDomain()}`;
}

/** True when this host is the app itself, so app routes stay relative. */
export function isAppHost(hostname = window.location.hostname) {
  const host = String(hostname || '').toLowerCase().split(':')[0];
  if (!host) return false;
  // A client host never serves the app: without this a failed lookup (which
  // falls back to the current origin) would compare equal and loop the redirect.
  if (isCustomHost(host)) return false;
  let base = '';
  try {
    base = String(new URL(appBaseUrl()).hostname || '').toLowerCase();
  } catch {
    base = '';
  }
  return Boolean(base) && host === base;
}

/** Absolute URL for an app route when on a client host; relative path otherwise. */
export function appHref(path) {
  const clean = path && path.startsWith('/') ? path : `/${path || ''}`;
  if (!isCustomHost() && !tenantSlug()) return clean;
  if (isAppHost()) return clean;
  // Always the resolved app origin: `appBaseHost()` strips the tenant label and
  // lands on the apex, which is the marketing site, not the app.
  return `${appBaseUrl()}${clean}`;
}

/** True once the custom-host lookup has finished (matched or not). */
export function resolveSettled() {
  return _resolveSettled;
}

/** Slug this host resolved to, or '' when it is not a client host. */
export function resolvedSlug() {
  return _resolvedSlug;
}

// One resolution per page load — the hostname cannot change without a reload.
let _customHostSlug;
const _customHostPromise = { current: null };

/**
 * Ask the backend which client website this custom domain belongs to.
 *
 * Uses `/public/resolve-host` (no auth): any domain a Super Admin mapped to a
 * published site resolves to its slug, which the router then renders exactly
 * like a `slug.selectionaim.com` tenant. Resolves `''` when nothing matches.
 */
export function resolveCustomHost() {
  if (_customHostSlug !== undefined) return Promise.resolve(_customHostSlug);
  if (_customHostPromise.current) return _customHostPromise.current;
  const base = '/api/v1';
  // Send the hostname explicitly: behind a rewriting proxy (Firebase Hosting ->
  // Cloud Run) the request Host header is the service URL, not the visitor's.
  const host = String(window.location.hostname || '').toLowerCase();
  _customHostPromise.current = fetch(
    `${base}/public/resolve-host?host=${encodeURIComponent(host)}`,
    { headers: { Accept: 'application/json' } },
  )
    .then((res) => (res.ok ? res.json() : null))
    .then((data) => {
      const serverBase = _trimBase(data && data.app_base_url);
      if (serverBase) _appBaseUrl = serverBase;
      _customHostSlug = data && data.matched ? String(data.slug || '') : '';
      _resolvedSlug = _customHostSlug;
      return _customHostSlug;
    })
    .catch(() => '')
    .finally(() => {
      _resolveSettled = true;
      _customHostPromise.current = null;
    });
  return _customHostPromise.current;
}

/** Cached resolution without triggering a request (used by `appLoginUrl`). */
export function cachedSlug() {
  return _customHostSlug || '';
}
