// Single source of truth for "where does this signed-in user belong".
export function homePathFor(account) {
  if (!account) return '/login';
  if (account.role === 'super_admin') {
    const p = account.permissions || {};
    if (account.account_type !== 'team' || p.manage_saas_website) return '/admin/saas-website';
    if (p.manage_schools) return '/admin/clients';
    return '/admin/settings';
  }
  return '/dashboard';
}
