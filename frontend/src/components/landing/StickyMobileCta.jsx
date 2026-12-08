import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, Phone } from 'lucide-react';

/**
 * Mobile-only action bar.
 *
 * Appears once the hero is out of view and disappears while the contact form is
 * on screen — a second CTA fighting the form is worse than no CTA. Desktop uses
 * the sticky header instead, so this renders nothing from `lg` up.
 */
export default function StickyMobileCta({
  primaryLabel = 'Start free',
  secondaryLabel = 'Book a demo',
  primaryHref = '/login?mode=register&plan=free',
  phone = '',
  hidden = false,
}) {
  const [past, setPast] = useState(false);
  const [formVisible, setFormVisible] = useState(false);

  useEffect(() => {
    const onScroll = () => setPast(window.scrollY > 520);
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  useEffect(() => {
    const el = document.getElementById('contact');
    if (!el || typeof IntersectionObserver === 'undefined') return undefined;
    const io = new IntersectionObserver(
      (entries) => setFormVisible(entries.some((e) => e.isIntersecting)),
      { rootMargin: '0px 0px -35% 0px', threshold: 0.05 }
    );
    io.observe(el);
    return () => io.disconnect();
  }, []);

  const show = past && !formVisible && !hidden;

  return (
    <div
      className={`fixed inset-x-0 bottom-0 z-40 border-t border-slate-200 bg-white px-3 pt-2 shadow-[0_-8px_24px_-16px_rgba(15,23,42,0.4)] transition-transform duration-300 lg:hidden ${
        show ? 'translate-y-0' : 'pointer-events-none translate-y-full'
      }`}
      style={{ paddingBottom: 'calc(0.5rem + env(safe-area-inset-bottom))' }}
      aria-hidden={!show}
    >
      <div className="flex items-center gap-2">
        <Link
          to={primaryHref}
          tabIndex={show ? 0 : -1}
          className="inline-flex min-h-[44px] flex-1 items-center justify-center gap-1.5 rounded-full bg-gradient-to-r from-[#F59E0B] to-[#EE6330] px-4 text-[13px] font-bold text-white shadow-sm"
        >
          {primaryLabel}
          <ArrowRight className="h-3.5 w-3.5" />
        </Link>
        {phone ? (
          <a
            href={`tel:${String(phone).replace(/[^+\d]/g, '')}`}
            tabIndex={show ? 0 : -1}
            aria-label={`Call ${phone}`}
            className="inline-flex min-h-[44px] shrink-0 items-center justify-center gap-1.5 rounded-full border border-slate-300 px-4 text-[13px] font-semibold text-[#1D2B4F]"
          >
            <Phone className="h-4 w-4" />
            Call
          </a>
        ) : (
          <a
            href="#contact"
            tabIndex={show ? 0 : -1}
            onClick={(e) => {
              e.preventDefault();
              document.getElementById('contact')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
            }}
            className="inline-flex min-h-[44px] shrink-0 items-center justify-center rounded-full border border-slate-300 px-4 text-[13px] font-semibold text-[#1D2B4F]"
          >
            {secondaryLabel}
          </a>
        )}
      </div>
    </div>
  );
}
