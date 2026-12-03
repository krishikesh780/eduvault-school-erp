import { Clock, Mail, MapPin, Phone } from 'lucide-react';
import { Link } from 'react-router-dom';
import { resolveMediaUrl } from '../../api/client';
import SocialLinks from './SocialLinks';
import { SITE_PAGES } from '../../lib/siteNav';
import { admissionSession, copyrightYear } from '../../lib/session';

// One footer for every public theme: identical links, labels and contact rows.
// `variant` only changes the paint/layout, never the content.
const VARIANTS = {
  light: {
    shell: 'bg-white border-t border-neutral-200',
    heading: 'uppercase tracking-widest text-[11px] text-[#1c7c54]',
    text: 'text-neutral-700',
    link: 'hover:text-[#1c7c54]',
    icon: 'text-neutral-500',
    brand: 'text-[#1c7c54]',
    bottom: 'border-t border-neutral-200 text-neutral-500',
    social: { borderColor: '#1c7c54', color: '#ea8f37' },
  },
  dark: {
    shell: 'bg-black text-neutral-300',
    heading: 'uppercase tracking-widest text-[11px] text-white',
    text: 'text-neutral-400',
    link: 'hover:text-white',
    icon: 'text-neutral-500',
    brand: 'text-white',
    bottom: 'border-t border-white/10 text-neutral-500',
    social: { borderColor: '#ffffff33', color: '#ffffff' },
  },
  blocks: {
    shell: 'text-slate-300',
    heading: 'uppercase tracking-widest text-[11px] text-white',
    text: 'text-slate-300',
    link: 'hover:text-white',
    icon: 'text-slate-400',
    brand: 'text-white',
    bottom: 'border-t border-white/10 text-slate-400',
    social: { borderColor: '#ffffff33', color: '#ffffff' },
  },
  minimal: {
    shell: 'text-white/60',
    heading: 'uppercase tracking-widest text-[11px] text-white',
    text: 'text-white/60',
    link: 'hover:text-white',
    icon: 'text-white/50',
    brand: 'text-white',
    bottom: 'border-t border-white/10 text-white/50',
    social: { borderColor: '#ffffff33', color: '#ffffff' },
  },
};

export default function SiteFooter({
  w = {},
  slug = '',
  qs = '',
  pal = {},
  variant = 'light',
  nav = null,
  sampleNote = '',
  image = '',
}) {
  const style = VARIANTS[variant] || VARIANTS.light;
  const raw = Array.isArray(nav) && nav.length
    ? nav
    : SITE_PAGES.map((p) => ({ id: p.id, label: p.label, to: `/school/${slug}${p.path}${qs}` }));
  // Footer keeps its own reading order — NOTICES is only moved last in the navbar.
  const FOOTER_ORDER = ['home', 'about', 'academics', 'gallery', 'notices', 'admissions', 'contact'];
  const links = [...raw].sort(
    (a, b) => FOOTER_ORDER.indexOf(a.id) - FOOTER_ORDER.indexOf(b.id),
  );
  const session = admissionSession(w);
  const ink = variant === 'light' ? '#1c7c54' : (pal.s600 || '#ffffff');

  return (
    <footer
      className={style.shell}
      style={variant === 'blocks' ? { backgroundColor: pal.s700 } : variant === 'minimal' ? { backgroundColor: '#0b1220' } : undefined}
    >
      <div className="max-w-7xl mx-auto px-5 sm:px-8 py-12 grid grid-cols-1 md:grid-cols-2 lg:grid-cols-12 gap-10 text-xs">
        {/* Brand */}
        <div className="md:col-span-2 lg:col-span-5 space-y-3">
          <div className="flex items-center gap-2.5">
            {w.logo_url ? (
              <img src={resolveMediaUrl(w.logo_url)} alt={w.brand_name || 'School logo'} className="w-10 h-10 object-contain" />
            ) : (
              <span
                className="w-10 h-10 rounded-full flex items-center justify-center text-white text-[11px] font-black"
                style={{ backgroundColor: ink }}
              >
                {(w.brand_name || 'School').split(/\s+/).slice(0, 2).map((p) => p[0]).join('').toUpperCase()}
              </span>
            )}
            <span className={`font-bold text-sm ${style.brand}`}>{w.brand_name || 'School Name'}</span>
          </div>
          {w.tagline && <p className={`${style.text} leading-relaxed max-w-xs`}>{w.tagline}</p>}
          <p className={`${style.text} leading-relaxed max-w-xs`}>
            {sampleNote || `${w.board || 'Co-educational'} · Admissions open for session ${session}.`}
          </p>
          <SocialLinks w={w} style={style.social} />
        </div>

        {/* Quick links — every page in one clean list, always the same order */}
        <div className="lg:col-span-3 space-y-3">
          <h3 className={`inline-block font-bold ${style.heading}`}>Quick Links</h3>
          <ul className={`flex flex-col gap-2 ${style.text}`}>
            {links.map((l) => (
              <li key={l.id}>
                <Link to={l.to} className={`inline-flex items-center gap-1.5 transition ${style.link}`}>
                  <span className="opacity-40">›</span>
                  {l.label.charAt(0) + l.label.slice(1).toLowerCase()}
                </Link>
              </li>
            ))}
          </ul>
        </div>

        {/* Contact */}
        <div className="lg:col-span-4 space-y-3">
          <h3 className={`inline-block font-bold ${style.heading}`}>Get in Touch</h3>
          <div className={`space-y-2.5 ${style.text}`}>
            {w.address && (
              <p className="flex items-start gap-2">
                <MapPin className={`w-4 h-4 shrink-0 mt-0.5 ${style.icon}`} />
                <span>{w.address}</span>
              </p>
            )}
            {w.phone && (
              <p className="flex items-center gap-2">
                <Phone className={`w-4 h-4 shrink-0 ${style.icon}`} />
                <a href={`tel:${w.phone}`} className={style.link}>{w.phone}</a>
              </p>
            )}
            {w.email && (
              <p className="flex items-center gap-2">
                <Mail className={`w-4 h-4 shrink-0 ${style.icon}`} />
                <a href={`mailto:${w.email}`} className={`break-all ${style.link}`}>{w.email}</a>
              </p>
            )}
            {w.school_hours && (
              <p className="flex items-center gap-2">
                <Clock className={`w-4 h-4 shrink-0 ${style.icon}`} />
                <span>{w.school_hours}</span>
              </p>
            )}
          </div>
        </div>
      </div>

      {variant === 'light' && image ? (
        <div className="max-w-7xl mx-auto px-5 sm:px-8 pb-6">
          <div className="rounded-xl overflow-hidden border border-neutral-200 max-w-xs">
            <img src={image} alt={w.brand_name || 'Campus'} className="w-full h-24 object-cover" />
          </div>
        </div>
      ) : null}

      <div className={`border-t ${style.bottom}`}>
        <div className="max-w-7xl mx-auto px-5 sm:px-8 py-4 pr-16 flex flex-col sm:flex-row items-center justify-between gap-2 text-[11px]">
          <span>© {copyrightYear()} {w.brand_name || 'School'}. All rights reserved.</span>
          <span>Academic Session {session}</span>
        </div>
      </div>
    </footer>
  );
}
