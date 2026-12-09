// Single source of truth for "where does this signed-in user belong".
//
// Routing is decided by permission codes (`/auth/me.permission_codes`), never by
// a legacy boolean map: a platform role without `platform.websites.manage` must
// land somewhere it can actually open, and the server enforces the same code.
export function homePathFor(account) {
  if (!account) return '/login';
  if (account.role === 'super_admin') {
    const codes = account.permission_codes || [];
    const can = (code) => codes.includes(code);
    if (account.account_type !== 'team' || can('platform.websites.manage')) return '/admin/saas-website';
    if (can('platform.tenants.manage')) return '/admin/clients';
    if (can('platform.billing.manage')) return '/admin/billing';
    return '/admin/settings';
  }
  return '/dashboard';
}
