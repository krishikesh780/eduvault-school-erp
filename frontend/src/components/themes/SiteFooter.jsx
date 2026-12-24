import { useState } from 'react';
import { Clock, Mail, MapPin, Phone, Plus, X } from 'lucide-react';
import { Link } from 'react-router-dom';
import { resolveMediaUrl } from '../../api/client';
import SocialLinks from './SocialLinks';
import { SITE_PAGES } from '../../lib/siteNav';
import { admissionSession, copyrightYear } from '../../lib/session';
import { getThemeControls } from '../../lib/themeControls';
import { postToParent } from '../../lib/inlineEditor';
import useSiteInlineEdit from './useSiteInlineEdit';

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
  siteBase = '',
  qs = '',
  pal = {},
  variant = 'light',
  nav = null,
  sampleNote = '',
  image = '',
}) {
  const style = VARIANTS[variant] || VARIANTS.light;
  const base = siteBase || `/school/${slug}`;
  const { ed, edImg, t, tn, et, el, editMode } = useSiteInlineEdit(w);
  // A client-uploaded footer photo always wins over the theme's stock image.
  const footerCard = w?.theme_images?.footer_card
    ? resolveMediaUrl(w.theme_images.footer_card)
    : image
      ? resolveMediaUrl(image)
      : '';
  const controls = getThemeControls(w);
  const [adding, setAdding] = useState(false);
  const [linkDraft, setLinkDraft] = useState('');
  // Parent Section (contact column) is a repeatable list too, so Add / remove /
  // reorder works there exactly like Quick Links and every in-page bullet list.
  const extraRows = el(controls, 'footer_contacts', []);
  const [rowDraft, setRowDraft] = useState('');
  const addContactRow = () => {
    const text = rowDraft.trim();
    if (!text) return;
    extraRows.add(text);
    setRowDraft('');
  };
  const dropContactRow = (index) =>
    postToParent({
      action: 'update',
      key: extraRows.path,
      value: extraRows.values.filter((_, i) => i !== index),
    });
  const raw = Array.isArray(nav) && nav.length
    ? nav
    : SITE_PAGES.map((p) => ({ id: p.id, label: p.label, to: `${base}${p.path}${qs}` }));
  // Footer keeps its own reading order — NOTICES is only moved last in the navbar.
  const FOOTER_ORDER = ['home', 'about', 'academics', 'gallery', 'notices', 'admissions', 'contact'];
  // Category themes use their own nav ids (nav-1, nav-2…) — keep the theme order there.
  const isSchoolNav = raw.every((l) => FOOTER_ORDER.includes(l.id));
  const links = isSchoolNav
    ? [...raw].sort((a, b) => FOOTER_ORDER.indexOf(a.id) - FOOTER_ORDER.indexOf(b.id))
    : [...raw];
  const session = admissionSession(w);
  const siteCat = String(w.category || w.business_category || w.theme_category || 'school').toLowerCase();
  const isEduSite = ['school', 'coaching', 'university'].includes(siteCat);
  const ink = variant === 'light' ? '#1c7c54' : (pal.s600 || '#ffffff');

  // Footer menu rows the visual editor can extend (Add → Menu link) or trim.
  // Labels may already be rendered nodes in some themes, so serialise plain text.
  const plainLabel = (row) => {
    const v = row.label;
    if (typeof v === 'string') return v;
    if (typeof v === 'number') return String(v);
    return String(row.id || '');
  };
  const navRows = links.map((l, i) => ({
    id: l.id,
    label: plainLabel(l),
    href: typeof l.to === 'string' ? l.to : '',
    visible: true,
    order: i,
    ...(l.custom ? { custom: true } : {}),
  }));
  const saveNavRows = (rows) =>
    postToParent({
      action: 'update',
      key: 'theme_controls.nav',
      value: rows.map((row, index) => ({ ...row, order: index, visible: row.visible !== false })),
    });
  const addFooterLink = () => {
    const label = linkDraft.trim();
    if (!label) return;
    let n = 1;
    const used = new Set(navRows.map((r) => r.id));
    while (used.has(`nav_custom_${n}`)) n += 1;
    saveNavRows([...navRows, { id: `nav_custom_${n}`, label, href: '#contact', custom: true }]);
    setLinkDraft('');
    setAdding(false);
  };
  const dropFooterLink = (row) =>
    saveNavRows(navRows.filter((r) => r.id !== row.id));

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
              <img src={resolveMediaUrl(w.logo_url)} {...edImg('logo_url')} alt={w.brand_name || 'Logo'} className="w-10 h-10 object-contain" />
            ) : (
              <span
                aria-hidden="true"
                className="w-10 h-10 rounded-full flex items-center justify-center text-white text-[11px] font-black"
                style={{ backgroundColor: ink }}
              >
                {(w.brand_name || (isEduSite ? 'School' : 'Business')).split(/\s+/).slice(0, 2).map((p) => p[0]).join('').toUpperCase()}
              </span>
            )}
            <span className={`font-bold text-sm ${style.brand}`}>{ed('brand_name', w.brand_name || (isEduSite ? 'School Name' : 'Business Name'))}</span>
          </div>
          {w.tagline && <p className={`${style.text} leading-relaxed max-w-xs`}>{ed('tagline', w.tagline)}</p>}
          <p className={`${style.text} leading-relaxed max-w-xs`}>
            {sampleNote
              ? et(controls, 'footer_note', sampleNote)
              : (isEduSite
                ? et(controls, 'footer_session_note', `${w.board || 'Co-educational'} · Admissions open for session ${session}.`)
                : w.classes_offered || w.school_hours || (w.address ? ed('address', w.address) : ''))}
          </p>
          <SocialLinks w={w} style={style.social} />
        </div>

        {/* Quick links — every page in one clean list, always the same order */}
        <div className="lg:col-span-3 space-y-3">
          <h3 className={`inline-block font-bold ${style.heading}`}>{t(controls, 'footer_col1_title', 'Quick Links')}</h3>
          <ul
            className={`flex flex-col gap-2 ${style.text}`}
            {...(editMode
              ? { 'data-edit-nav': 'footer', 'data-edit-nav-items': JSON.stringify(navRows) }
              : {})}
          >
            {links.map((l) => (
              <li key={l.id} className="group relative">
                <Link to={l.to} className={`inline-flex items-center gap-1.5 transition ${style.link}`}>
                  <span className="opacity-40">›</span>
                  {tn(controls, l.id, l.label.charAt(0) + l.label.slice(1).toLowerCase())}
                </Link>
                {editMode && (
                  <button
                    type="button"
                    title={l.custom ? 'Remove this link' : 'Hide this link from the menu'}
                    onClick={() => dropFooterLink(navRows.find((r) => r.id === l.id) || { id: l.id })}
                    className="absolute -left-4 top-0.5 hidden group-hover:flex items-center justify-center w-3.5 h-3.5 rounded-full bg-red-500 text-white"
                  >
                    <X className="w-2.5 h-2.5" />
                  </button>
                )}
              </li>
            ))}
            {editMode && (
              <li>
                {adding ? (
                  <div className="flex items-center gap-1">
                    <input
                      autoFocus
                      value={linkDraft}
                      onChange={(e) => setLinkDraft(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') addFooterLink();
                        if (e.key === 'Escape') setAdding(false);
                      }}
                      placeholder="New link label"
                      className="w-32 px-1.5 py-0.5 text-[10px] rounded border border-dashed border-[#EE6330] bg-white/90 text-slate-800 focus:outline-none"
                    />
                    <button type="button" onClick={addFooterLink} className="px-1.5 py-0.5 rounded bg-[#EE6330] text-white text-[9px] font-bold">Add</button>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => setAdding(true)}
                    className="inline-flex items-center gap-1 text-[10px] font-bold text-[#EE6330] hover:underline"
                  >
                    <Plus className="w-3 h-3" /> Add menu link
                  </button>
                )}
              </li>
            )}
          </ul>
        </div>

        {/* Contact */}
        <div className="lg:col-span-4 space-y-3">
          <h3 className={`inline-block font-bold ${style.heading}`}>{t(controls, 'footer_col2_title', 'Get in Touch')}</h3>
          <div className={`space-y-2.5 ${style.text}`} {...extraRows.attrs}>
            {w.address && (
              <p className="flex items-start gap-2">
                <MapPin className={`w-4 h-4 shrink-0 mt-0.5 ${style.icon}`} />
                <span>{ed('address', w.address)}</span>
              </p>
            )}
            {w.phone && (
              <p className="flex items-center gap-2">
                <Phone className={`w-4 h-4 shrink-0 ${style.icon}`} />
                <a href={`tel:${w.phone}`} className={style.link}>{ed('phone', w.phone)}</a>
              </p>
            )}
            {w.email && (
              <p className="flex items-center gap-2">
                <Mail className={`w-4 h-4 shrink-0 ${style.icon}`} />
                <a href={`mailto:${w.email}`} className={`break-all ${style.link}`}>{ed('email', w.email)}</a>
              </p>
            )}
            {w.school_hours && (
              <p className="flex items-center gap-2">
                <Clock className={`w-4 h-4 shrink-0 ${style.icon}`} />
                <span>{ed('school_hours', w.school_hours)}</span>
              </p>
            )}
            {extraRows.items.map((row) => (
              <p key={row.key} className="group relative flex items-start gap-2">
                <span className="w-4 h-4 shrink-0 flex items-center justify-center">
                  <span className="w-1.5 h-1.5 rounded-full" style={{ backgroundColor: ink }} />
                </span>
                <span className="break-words">{row.node}</span>
                {editMode && (
                  <button
                    type="button"
                    title="Remove this row"
                    onClick={() => dropContactRow(row.index)}
                    className="absolute -left-4 top-0.5 hidden group-hover:flex items-center justify-center w-3.5 h-3.5 rounded-full bg-red-500 text-white"
                  >
                    <X className="w-2.5 h-2.5" />
                  </button>
                )}
              </p>
            ))}
            {editMode && (
              <div className="flex items-center gap-1">
                <input
                  value={rowDraft}
                  onChange={(e) => setRowDraft(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') addContactRow();
                  }}
                  placeholder="New row — e.g. Parent helpline · +91 98765 43210"
                  className="w-full min-w-0 px-1.5 py-0.5 text-[10px] rounded border border-dashed border-[#EE6330] bg-white/90 text-slate-800 focus:outline-none"
                />
                <button
                  type="button"
                  onClick={addContactRow}
                  disabled={!rowDraft.trim()}
                  className="shrink-0 px-1.5 py-0.5 rounded bg-[#EE6330] text-white text-[9px] font-bold disabled:opacity-40"
                >
                  Add
                </button>
              </div>
            )}
          </div>
        </div>
      </div>

      {variant === 'light' && footerCard ? (
        <div className="max-w-7xl mx-auto px-5 sm:px-8 pb-6">
          <div className="rounded-xl overflow-hidden border border-neutral-200 max-w-xs">
            <img src={footerCard} {...edImg('theme_images.footer_card')} alt={w.brand_name || 'Campus'} className="w-full h-24 object-cover" />
          </div>
        </div>
      ) : null}

      <div className={`border-t ${style.bottom}`}>
        <div className="max-w-7xl mx-auto px-5 sm:px-8 py-4 pr-16 flex flex-col sm:flex-row items-center justify-between gap-2 text-[11px]">
          <span>{et(controls, 'footer_copyright', `© ${copyrightYear()}`)} {ed('brand_name', w.brand_name || (isEduSite ? 'School' : 'Business'))}. {t(controls, 'footer_rights', 'All rights reserved.')}</span>
          <span>{isEduSite ? et(controls, 'footer_session', `Academic Session ${session}`) : w.school_hours || ''}</span>
        </div>
      </div>
    </footer>
  );
}
