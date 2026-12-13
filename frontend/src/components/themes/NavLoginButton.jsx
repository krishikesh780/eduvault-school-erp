import { LayoutDashboard, LogIn } from 'lucide-react';
import { Link } from 'react-router-dom';
import { useAuth } from '../../context/AuthContext';
import { homePathFor } from '../../lib/homePath';
import { appHref } from '../../lib/tenantHost';
import useSiteInlineEdit from './useSiteInlineEdit';

/**
 * "Login" entry point shown in every public theme navbar. Opens that school's
 * own login page (/school/:slug/login), which paints itself in the school theme.
 *
 * If the visitor already has a session it turns into a "Dashboard" link, so an
 * open tab never makes a signed-in user think they are logged out.
 */
export default function NavLoginButton({
  to,
  color = '#1e3a8a',
  active = false,
  size = 'md',
  onClick,
  className = '',
  controls = {},
}) {
  const { school } = useAuth();
  // `school` is the single source of truth (AuthContext paints it from the
  // cached session instantly), so a signed-in admin never sees "Login".
  const authed = Boolean(school);
  const compact = size === 'sm';
  // On a client domain `/dashboard` falls into the catch-all route and reopens
  // the public site, so a signed-in admin needs the absolute app URL.
  const href = authed ? appHref(homePathFor(school)) : to;
  const fallback = authed ? 'Dashboard' : 'Login';
  const { et } = useSiteInlineEdit({ theme_controls: controls });
  const label = et(controls, authed ? 'btn_dashboard' : 'btn_login', fallback);
  const Icon = authed ? LayoutDashboard : LogIn;

  return (
    <Link
      to={href}
      onClick={onClick}
      aria-label={authed ? 'Go to dashboard' : 'School login'}
      title={authed ? `Signed in as ${school?.email || school?.school_name || 'your account'}` : 'School login'}
      className={`inline-flex items-center justify-center gap-1.5 rounded-md font-bold uppercase tracking-wider whitespace-nowrap border transition hover:opacity-90 ${
        compact ? 'px-2.5 py-1.5 text-[10px]' : 'px-3 py-1.5 text-[11px]'
      } ${className}`}
      style={{
        color,
        borderColor: `${color}55`,
        backgroundColor: active ? `${color}14` : 'transparent',
      }}
    >
      <Icon className={compact ? 'w-3 h-3' : 'w-3.5 h-3.5'} />
      {label}
    </Link>
  );
}
