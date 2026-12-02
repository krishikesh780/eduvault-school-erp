import { Link } from 'react-router-dom';
import { Bell } from 'lucide-react';
import { HIGHLIGHTED_NAV_ID } from '../../lib/siteNav';

/**
 * Highlighted nav pill for the NOTICES link — one shared look on every theme so
 * families notice exam / result updates. Always rendered last in the navbar.
 */
export default function NavNoticePill({
  to,
  id = HIGHLIGHTED_NAV_ID,
  label = 'NOTICES',
  active = false,
  color = '#1e3a8a',
  size = 'md',
  onClick,
  className = '',
}) {
  if (id !== HIGHLIGHTED_NAV_ID) return null;

  const pad = size === 'sm' ? 'px-2.5 py-1' : 'px-3.5 py-1.5';

  return (
    <Link
      to={to}
      onClick={onClick}
      aria-current={active ? 'page' : undefined}
      className={`relative inline-flex items-center gap-1.5 rounded-full font-black uppercase tracking-wider text-white whitespace-nowrap shadow-sm transition hover:shadow-md hover:brightness-110 ${pad} ${className}`}
      style={{ backgroundColor: color, fontSize: size === 'sm' ? 10 : 11 }}
    >
      <span className="relative flex w-1.5 h-1.5 shrink-0">
        <span className="absolute inline-flex w-full h-full rounded-full bg-amber-300 opacity-75 animate-ping" />
        <span className="relative inline-flex w-1.5 h-1.5 rounded-full bg-amber-300" />
      </span>
      <Bell className={size === 'sm' ? 'w-3 h-3' : 'w-3.5 h-3.5'} />
      {label}
    </Link>
  );
}
