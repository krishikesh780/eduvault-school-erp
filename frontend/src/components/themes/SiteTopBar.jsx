import { Mail, Phone } from 'lucide-react';
import { Link } from 'react-router-dom';
import { getThemeControls, sectionOn } from '../../lib/themeControls';
import { siteCopy } from '../../lib/siteCategoryCopy';
import { skinHex } from './SectionSkin';
import useSiteInlineEdit from './useSiteInlineEdit';

// One utility strip for every public theme, always above the navbar:
// phone + email on the left, a single working CTA on the right.
// Its colours come from `theme_controls.section_style.top_bar` so a client can
// restyle the top strip (the blue band) from Edit Theme → Bars.
export default function SiteTopBar({ w = {}, slug = '', siteBase = '', qs = '', pal = {}, ctaLabel = '', ctaHref = '' }) {
  const { ed, t } = useSiteInlineEdit(w);
  const controls = getThemeControls(w);
  // `header_bar` is the shared on/off key for this strip on every theme.
  if (!sectionOn(controls, 'header_bar')) return null;
  const skin = controls?.section_style?.top_bar || {};
  const bar = skinHex(skin.bg) || pal.s600 || '#1e3a8a';
  const ink = skinHex(skin.ink) || '#ffffff';
  const ctaInk = pal.s700 || bar;
  const copy = siteCopy(w.category || w.business_category || w.theme_category || 'school');
  const base = siteBase || (slug ? `/school/${slug}` : '');
  const href = (ctaHref || '').trim() || (base ? `${base}/admissions${qs}` : '#contact');
  const label = (ctaLabel || '').trim() || copy.admissionsOpen || 'Admissions open';
  return (
    <div className="text-[11px] sm:text-xs" style={{ backgroundColor: bar, color: ink }}>
      <div className="max-w-7xl mx-auto px-4 sm:px-6 h-9 flex items-center justify-between gap-3">
        <div className="flex items-center gap-3 sm:gap-5 min-w-0">
          {w.phone && (
            <a
              href={`tel:${w.phone}`}
              className="inline-flex items-center gap-1.5 font-semibold whitespace-nowrap hover:opacity-80 transition"
            >
              <Phone className="w-3.5 h-3.5 shrink-0" />
              {ed('phone', w.phone)}
            </a>
          )}
          {w.email && (
            <a
              href={`mailto:${w.email}`}
              className="hidden sm:inline-flex items-center gap-1.5 min-w-0 truncate hover:opacity-80 transition"
            >
              <Mail className="w-3.5 h-3.5 shrink-0" />
              <span className="truncate">{ed('email', w.email)}</span>
            </a>
          )}
        </div>
        <Link
          to={href}
          className="shrink-0 inline-flex items-center px-3 py-1 rounded-md bg-white font-bold whitespace-nowrap hover:bg-white/90 transition"
          style={{ color: ctaInk }}
        >
          {t(controls, ctaLabel ? 'topbar_cta' : 'topbar_cta_default', label)}
        </Link>
      </div>
    </div>
  );
}
