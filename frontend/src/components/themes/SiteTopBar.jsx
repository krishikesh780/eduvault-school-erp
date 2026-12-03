import { Mail, Phone } from 'lucide-react';
import { Link } from 'react-router-dom';
import { admissionSession } from '../../lib/session';

// One utility strip for every public theme, always above the navbar:
// phone + email on the left, current admission session CTA on the right.
export default function SiteTopBar({ w = {}, slug = '', qs = '', pal = {}, ctaLabel = '' }) {
  const bar = pal.s600 || '#1e3a8a';
  const ink = pal.s700 || bar;
  const href = slug ? `/school/${slug}/admissions${qs}` : '#contact';
  const label = (ctaLabel || '').trim() || `Admissions ${admissionSession(w)}`;
  return (
    <div className="text-white text-[11px] sm:text-xs" style={{ backgroundColor: bar }}>
      <div className="max-w-7xl mx-auto px-4 sm:px-6 h-9 flex items-center justify-between gap-3">
        <div className="flex items-center gap-3 sm:gap-5 min-w-0">
          {w.phone && (
            <a
              href={`tel:${w.phone}`}
              className="inline-flex items-center gap-1.5 font-semibold whitespace-nowrap hover:opacity-80 transition"
            >
              <Phone className="w-3.5 h-3.5 shrink-0" />
              {w.phone}
            </a>
          )}
          {w.email && (
            <a
              href={`mailto:${w.email}`}
              className="hidden sm:inline-flex items-center gap-1.5 min-w-0 truncate hover:opacity-80 transition"
            >
              <Mail className="w-3.5 h-3.5 shrink-0" />
              <span className="truncate">{w.email}</span>
            </a>
          )}
        </div>
        <Link
          to={href}
          className="shrink-0 inline-flex items-center px-3 py-1 rounded-md bg-white font-bold whitespace-nowrap hover:bg-white/90 transition"
          style={{ color: ink }}
        >
          {label}
        </Link>
      </div>
    </div>
  );
}
