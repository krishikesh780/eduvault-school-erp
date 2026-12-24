import { GraduationCap, Mail, MapPin, Phone } from 'lucide-react';
import { admissionSession } from '../../lib/session';
import { siteCopy } from '../../lib/siteCategoryCopy';

/**
 * Default admission notice — shared by EVERY public theme.
 * New themes must render <AdmissionNoticeBar site={w} /> so the dynamic
 * session year + enquiry contacts always appear, without any extra setup.
 */
export function admissionNoticePoints(site) {
  const copy = siteCopy(site?.category || site?.business_category || site?.theme_category || 'school');
  const points = [
    {
      key: 'session',
      icon: GraduationCap,
      text: copy.edu
        ? `Admissions open for Session ${admissionSession(site)}`
        : `${copy.admissionsOpen} · ${copy.sessionLabel} ${admissionSession(site)}`,
    },
  ];
  if (site?.phone) {
    points.push({ key: 'call', icon: Phone, text: `Enquiry: ${site.phone}`, href: `tel:${site.phone}` });
  }
  if (site?.email) {
    points.push({ key: 'mail', icon: Mail, text: site.email, href: `mailto:${site.email}` });
  }
  const place = site?.address || site?.city;
  if (place) points.push({ key: 'visit', icon: MapPin, text: `Visit: ${place}` });
  return points;
}

/** Notice-board entry built from the same points (always present, never editable away). */
export function defaultAdmissionNotice(site) {
  const points = admissionNoticePoints(site);
  return {
    id: 'default-admission-notice',
    category: 'Admission',
    title: siteCopy(site?.category || site?.business_category || site?.theme_category || 'school').edu
      ? `Admissions Open — Session ${admissionSession(site)}`
      : `${siteCopy(site?.category || site?.business_category || site?.theme_category || 'school').admissionsOpen} — ${admissionSession(site)}`,
    body: points.map((p) => `• ${p.text}`).join('\n'),
    event_date: '',
    is_pinned: true,
    created_at: '',
  };
}

export default function AdmissionNoticeBar({ site, accent = '#1e3a8a', className = '' }) {
  const points = admissionNoticePoints(site);
  if (!points.length) return null;
  return (
    <div
      className={`w-full px-3 py-1.5 overflow-x-auto ${className}`}
      style={{ backgroundColor: `${accent}12`, borderBottom: `1px solid ${accent}26` }}
      role="note"
      aria-label="Admission notice"
    >
      <div className="mx-auto max-w-6xl flex items-center justify-center gap-x-3 gap-y-1 flex-wrap text-[10px] sm:text-[11px] font-semibold" style={{ color: accent }}>
        {points.map((p, i) => {
          const Icon = p.icon;
          const content = (
            <span className="inline-flex items-center gap-1 whitespace-nowrap">
              <Icon className="w-3 h-3 shrink-0" />
              {p.text}
            </span>
          );
          return (
            <span key={p.key} className="inline-flex items-center gap-3">
              {i > 0 && <span aria-hidden="true" className="opacity-40">•</span>}
              {p.href ? (
                <a href={p.href} className="hover:underline">{content}</a>
              ) : (
                content
              )}
            </span>
          );
        })}
      </div>
    </div>
  );
}
