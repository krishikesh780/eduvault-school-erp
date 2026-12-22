import React from 'react';
import { Link } from 'react-router-dom';
import { Mail, MapPin, Phone } from 'lucide-react';
import { BrandMark } from '../BrandLogo';

function isInternal(link) {
  if (!link) return false;
  if (/^(https?:|mailto:|tel:|#)/i.test(link)) return false;
  return link.startsWith('/');
}

/**
 * Footer. Link columns are CMS rows (`site_footer.columns`), so a new page can
 * be linked without touching code. Phones use native `details` accordions —
 * no JS, works with the keyboard, and keeps the footer short.
 */
export default function LandingFooter({
  brand = {},
  copy = {},
  contact = {},
  primaryEmail = '',
  telHref = '',
  school,
  homeHref = '/login',
}) {
  const columns = (copy.columns || [])
    .map((col) => ({
      ...col,
      links: (col?.links || []).filter((link) => link?.href !== '#compare'),
    }))
    .filter((col) => col?.title);
  const linkFor = (link) => {
    if (isInternal(link.href)) return <Link to={link.href} className="hover:text-white">{link.label}</Link>;
    return (
      <a href={link.href || '#'} className="hover:text-white">
        {link.label}
      </a>
    );
  };

  return (
    <footer className="bg-[#131E3A] text-slate-300">
      <div className="mx-auto max-w-7xl px-4 py-10 sm:px-6 sm:py-12">
        <div className="grid grid-cols-1 gap-7 lg:grid-cols-12 lg:gap-8">
          <div className="space-y-3 lg:col-span-5">
            <div className="flex items-center gap-2.5">
              <BrandMark className="h-9 w-9" />
              <div className="min-w-0">
                <p className="truncate text-base font-bold leading-none text-white">{brand.name}</p>
                <p className="mt-0.5 truncate text-[10px] font-semibold text-[#FBBF24]">
                  {brand.footer_powered_by || brand.powered_by}
                </p>
              </div>
            </div>
            {copy.tagline ? (
              <p className="max-w-sm text-[11.5px] leading-relaxed text-slate-400">{copy.tagline}</p>
            ) : null}
            <div className="space-y-1.5 pt-1 text-[11.5px]">
              {contact.address ? (
                <p className="flex items-start gap-2">
                  <MapPin className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#FBBF24]" />
                  <span>{contact.address}</span>
                </p>
              ) : null}
              {contact.phone ? (
                <p className="flex items-center gap-2">
                  <Phone className="h-3.5 w-3.5 shrink-0 text-[#FBBF24]" />
                  <a href={telHref || `tel:${String(contact.phone).replace(/[^+\d]/g, '')}`} className="font-semibold hover:text-white">
                    {contact.phone}
                  </a>
                </p>
              ) : null}
              {primaryEmail ? (
                <p className="flex items-center gap-2">
                  <Mail className="h-3.5 w-3.5 shrink-0 text-[#FBBF24]" />
                  <a href={`mailto:${primaryEmail}`} className="truncate hover:text-white">
                    {primaryEmail}
                  </a>
                </p>
              ) : null}
            </div>
          </div>

          {/* Phones: accordion columns */}
          <div className="space-y-1.5 md:hidden">
            {columns.map((col, idx) => (
              <details key={`${col.title}-${idx}`} className="group rounded-xl border border-white/10 bg-white/[0.03]">
                <summary className="flex min-h-[44px] cursor-pointer list-none items-center justify-between px-3 text-[11px] font-bold uppercase tracking-wider text-white">
                  {col.title}
                  <span className="text-white/40 transition group-open:rotate-45">+</span>
                </summary>
                <ul className="space-y-2 px-3 pb-3 text-[12px] text-slate-400">
                  {(col.links || []).map((link, i) => (
                    <li key={`${link.label}-${i}`}>{linkFor(link)}</li>
                  ))}
                </ul>
              </details>
            ))}
          </div>

          {/* Desktop: static columns */}
          <div className="hidden gap-8 md:grid md:grid-cols-3 lg:col-span-7">
            {columns.map((col, idx) => (
              <div key={`${col.title}-${idx}`}>
                <h3 className="text-[11px] font-bold uppercase tracking-wider text-white">{col.title}</h3>
                <ul className="mt-2.5 space-y-2 text-[12px] text-slate-400">
                  {(col.links || []).map((link, i) => (
                    <li key={`${link.label}-${i}`}>{linkFor(link)}</li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
        </div>

        {school ? (
          <div className="mt-7 border-t border-white/10 pt-4">
            <Link to={homeHref} className="text-[11px] font-semibold text-[#FBBF24] hover:text-white">
              Open your dashboard
            </Link>
          </div>
        ) : null}
      </div>

      <div className="border-t border-white/10">
        <div className="mx-auto flex max-w-7xl flex-col gap-1.5 px-4 py-4 text-[10.5px] text-slate-400 sm:flex-row sm:items-center sm:justify-between sm:px-6">
          <p>
            © {new Date().getFullYear()} {contact.copyright_text}
          </p>
          {copy.note ? <p className="text-slate-500">{copy.note}</p> : null}
        </div>
      </div>
    </footer>
  );
}
