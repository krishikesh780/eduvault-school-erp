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

/** Absolute login URL for the main app (used from client subdomains). */
export function appLoginUrl() {
  if (!tenantSlug()) return '/login';
  return `${window.location.protocol}//${appBaseHost()}/login`;
}
