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

/** Absolute login URL for the main app (used from client subdomains/domains). */
export function appLoginUrl() {
  if (isCustomHost()) return `${window.location.protocol}//${rootDomain()}/login`;
  if (!tenantSlug()) return '/login';
  return `${window.location.protocol}//${appBaseHost()}/login`;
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
      _customHostSlug = data && data.matched ? String(data.slug || '') : '';
      return _customHostSlug;
    })
    .catch(() => '')
    .finally(() => {
      _customHostPromise.current = null;
    });
  return _customHostPromise.current;
}
