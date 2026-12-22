import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, Megaphone, Menu, Sparkles, X } from 'lucide-react';
import { BrandMark } from '../BrandLogo';

// Announcement dismissals are remembered per copy string: new copy re-appears.
const DISMISS_KEY = 'smartweb:announce:dismissed';

export const NAV_LINKS = [
  { id: 'home', label: 'Home' },
  { id: 'features', label: 'Platform' },
  { id: 'product', label: 'Dashboard' },
  { id: 'designs', label: 'Designs' },
  { id: 'pricing', label: 'Pricing' },
  { id: 'faq', label: 'FAQs' },
  { id: 'contact', label: 'Contact' },
];

export function orderedNavLinks(order = []) {
  const byId = new Map(NAV_LINKS.map((item) => [item.id, item]));
  const out = [];
  const seen = new Set();
  (Array.isArray(order) ? order : []).forEach((id) => {
    const item = byId.get(id);
    if (item && !seen.has(id)) {
      seen.add(id);
      out.push(item);
    }
  });
  NAV_LINKS.forEach((item) => {
    if (!seen.has(item.id)) out.push(item);
  });
  return out;
}

export default function LandingNav({
  brand,
  home = {},
  activeSection,
  onNavigate,
  school,
  homeHref,
  announce = null,
  sections = {},
  order = [],
}) {
  const [open, setOpen] = useState(false);
  const [announceOpen, setAnnounceOpen] = useState(false);
  const links = orderedNavLinks(order).filter((item) => sections[item.id] !== false);

  const announceText = String(announce?.text || '');
  useEffect(() => {
    if (!announceText) return;
    let dismissed = '';
    try {
      dismissed = window.localStorage.getItem(DISMISS_KEY) || '';
    } catch {
      dismissed = '';
    }
    setAnnounceOpen(announce?.enabled !== false && dismissed !== announceText);
  }, [announceText, announce?.enabled]);

  function dismissAnnounce() {
    setAnnounceOpen(false);
    try {
      window.localStorage.setItem(DISMISS_KEY, announceText);
    } catch {
      /* private mode: the bar simply comes back on reload */
    }
  }

  // Sheet behaviour: Esc closes, page scroll is locked while it is open.
  useEffect(() => {
    if (!open) return undefined;
    const onKey = (e) => {
      if (e.key === 'Escape') setOpen(false);
    };
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    window.addEventListener('keydown', onKey);
    return () => {
      document.body.style.overflow = prev;
      window.removeEventListener('keydown', onKey);
    };
  }, [open]);

  function go(e, id) {
    e.preventDefault();
    setOpen(false);
    onNavigate(id === 'home' ? 'top' : id);
  }

  const isActive = (id) => activeSection === id || (id === 'home' && activeSection === 'top');
  const hrefFor = (id) => (id === 'home' ? '#top' : `#${id}`);

  const primaryHref = school ? homeHref : '/login?mode=register&plan=free';

  return (
    <>
      {announceOpen ? (
        <div className="relative bg-[#1D2B4F] text-white">
          <div className="mx-auto flex max-w-7xl items-center gap-2 px-4 py-2 sm:px-6">
            <Megaphone className="h-3.5 w-3.5 shrink-0 text-[#FBBF24]" />
            <p className="min-w-0 flex-1 text-[11px] font-medium leading-snug text-white/85 min-[420px]:line-clamp-1 min-[420px]:truncate sm:text-xs">
              {announceText}
            </p>
            <Link
              to={primaryHref}
              className="hidden shrink-0 items-center gap-1 rounded-full bg-white/10 px-3 py-1 text-[11px] font-bold text-white transition hover:bg-white/20 sm:inline-flex"
            >
              {announce?.cta_label || 'Start free'}
              <ArrowRight className="h-3 w-3" />
            </Link>
            <button
              type="button"
              onClick={dismissAnnounce}
              aria-label="Dismiss announcement"
              className="ml-1 inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-white/60 transition hover:bg-white/10 hover:text-white"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      ) : null}

      <header className="sticky top-0 z-50 border-b border-slate-100 bg-white/95 shadow-sm backdrop-blur">
        <div className="mx-auto flex h-[60px] max-w-7xl items-center justify-between gap-2 px-4 sm:h-[68px] sm:gap-3 sm:px-6">
          <a href="#top" onClick={(e) => go(e, 'top')} className="flex min-w-0 items-center gap-2">
            <BrandMark className="h-9 w-9 shrink-0 sm:h-10 sm:w-10" />
            <span className="min-w-0">
              <span className="block truncate text-[16px] font-bold leading-none tracking-tight text-[#1D2B4F] sm:text-[19px]">
                {brand.name}
              </span>
              <span className="mt-0.5 block truncate text-[9px] font-semibold text-[#EE6330] sm:text-[10px]">
                {brand.powered_by}
              </span>
            </span>
          </a>

          <nav className="hidden items-center gap-5 text-[12px] font-semibold uppercase tracking-[0.08em] text-[#1D2B4F] lg:flex xl:gap-6">
            {links.map((item) => (
              <a
                key={item.id}
                href={hrefFor(item.id)}
                onClick={(e) => go(e, item.id)}
                className={`whitespace-nowrap border-b-2 pb-1 transition ${
                  isActive(item.id)
                    ? 'border-[#F59E0B] text-[#EE6330]'
                    : 'border-transparent hover:border-[#F59E0B] hover:text-[#EE6330]'
                }`}
              >
                {item.label}
              </a>
            ))}
          </nav>

          <div className="flex shrink-0 items-center gap-2">
            {school ? (
              <Link
                to={homeHref}
                className="inline-flex items-center rounded-full bg-gradient-to-r from-[#F59E0B] to-[#EE6330] px-3.5 py-2 text-[11px] font-semibold text-white shadow-sm transition hover:opacity-95 sm:px-4 sm:text-xs"
              >
                Open dashboard
              </Link>
            ) : (
              <>
                <Link
                  to="/login"
                  className="hidden items-center rounded-full border border-[#F59E0B] px-4 py-2 text-xs font-semibold text-[#D97706] transition hover:bg-[#FFF9F0] sm:inline-flex"
                >
                  Login
                </Link>
                <Link
                  to="/login?mode=register&plan=free"
                  className="inline-flex items-center gap-1 rounded-full bg-gradient-to-r from-[#F59E0B] to-[#EE6330] px-3.5 py-2 text-[11px] font-bold text-white shadow-sm transition hover:opacity-95 sm:px-4 sm:text-xs"
                >
                  <Sparkles className="h-3 w-3 sm:h-3.5 sm:w-3.5" />
                  {home.primary_cta || 'Start free'}
                </Link>
              </>
            )}
            <button
              type="button"
              aria-label="Open navigation menu"
              aria-expanded={open}
              aria-controls="landing-mobile-menu"
              onClick={() => setOpen(true)}
              className="inline-flex h-9 w-9 items-center justify-center rounded-xl border border-orange-200 bg-[#FFFDF9] text-[#1D2B4F] transition hover:bg-[#FFF7ED] lg:hidden"
            >
              <Menu className="h-5 w-5" />
            </button>
          </div>
        </div>
      </header>

      {/* Mobile sheet — a real panel, so long link lists never push the page. */}
      {open ? (
        <div className="fixed inset-0 z-[60] lg:hidden" role="dialog" aria-modal="true" aria-label="Site navigation">
          <button
            type="button"
            aria-label="Close navigation menu"
            onClick={() => setOpen(false)}
            className="absolute inset-0 bg-[#0B1226]/60 backdrop-blur-sm"
          />
          <div
            id="landing-mobile-menu"
            className="absolute inset-x-0 top-0 flex max-h-[92dvh] flex-col overflow-y-auto rounded-b-3xl bg-white p-4 shadow-2xl"
            style={{ paddingBottom: 'calc(1rem + env(safe-area-inset-bottom))' }}
          >
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <BrandMark className="h-9 w-9" />
                <div>
                  <p className="text-[15px] font-bold leading-none text-[#1D2B4F]">{brand.name}</p>
                  <p className="mt-0.5 text-[9px] font-semibold text-[#EE6330]">{brand.powered_by}</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setOpen(false)}
                aria-label="Close navigation menu"
                className="inline-flex h-9 w-9 items-center justify-center rounded-xl border border-slate-200 text-[#1D2B4F]"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <nav className="mt-4 flex flex-col gap-1">
              {links.map((item) => (
                <a
                  key={item.id}
                  href={hrefFor(item.id)}
                  onClick={(e) => go(e, item.id)}
                  className={`flex min-h-[46px] items-center justify-between rounded-xl px-3.5 text-sm font-semibold transition ${
                    isActive(item.id)
                      ? 'border border-[#FED7AA] bg-[#FFF7ED] text-[#EE6330]'
                      : 'text-[#1D2B4F] hover:bg-slate-50'
                  }`}
                >
                  {item.label}
                  <ArrowRight className="h-4 w-4 opacity-50" />
                </a>
              ))}
            </nav>

            <div className="mt-4 grid grid-cols-2 gap-2 border-t border-slate-100 pt-4">
              <Link
                to={school ? homeHref : '/login'}
                onClick={() => setOpen(false)}
                className="inline-flex min-h-[44px] items-center justify-center rounded-full border border-[#FED7AA] bg-[#FFF7ED] px-3 text-xs font-bold text-[#1D2B4F]"
              >
                {school ? 'Open dashboard' : 'Login'}
              </Link>
              <Link
                to={primaryHref}
                onClick={() => setOpen(false)}
                className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-full bg-gradient-to-r from-[#F59E0B] to-[#EE6330] px-3 text-xs font-bold text-white shadow-sm"
              >
                {school ? 'Open dashboard' : home.primary_cta || 'Start free'}
                <ArrowRight className="h-3.5 w-3.5" />
              </Link>
            </div>
          </div>
        </div>
      ) : null}
    </>
  );
}
