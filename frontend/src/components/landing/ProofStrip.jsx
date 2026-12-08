import React from 'react';
import { ExternalLink } from 'lucide-react';

/**
 * Live-client trust line.
 *
 * Deliberately NOT a section: it sits directly under the hero as a single
 * eyebrow line plus one marquee row, because these names are repeated again as
 * cards in the designs portfolio. A heading + subtitle here would just be a
 * third introduction before the real content starts.
 *
 * The names are real published sites resolved from `/public/website-samples`.
 */
export default function ProofStrip({ copy = {}, items = [] }) {
  const list = (items || []).filter((item) => item?.name);
  if (!list.length) return null;

  const chip = (item, idx) => (
    <a
      key={`${item.name}-${idx}`}
      href={item.href}
      target="_blank"
      rel="noreferrer"
      className="group inline-flex shrink-0 items-center gap-2 rounded-full border border-slate-200 bg-white py-1.5 pl-1.5 pr-3 transition hover:border-[#F59E0B]"
    >
      <span
        className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-[9px] font-bold text-white"
        style={{ backgroundColor: item.swatch || '#1D2B4F' }}
        aria-hidden="true"
      >
        {String(item.name)
          .split(/\s+/)
          .slice(0, 2)
          .map((w) => w[0])
          .join('')
          .toUpperCase()}
      </span>
      <span className="max-w-[150px] truncate text-[11px] font-semibold text-[#1D2B4F]">
        {item.name}
      </span>
      <ExternalLink className="h-2.5 w-2.5 shrink-0 text-slate-300 transition group-hover:text-[#EE6330]" />
    </a>
  );

  return (
    <section className="border-y border-slate-100 bg-white py-4 sm:py-5">
      <div className="mx-auto flex max-w-7xl items-center gap-3 px-4 sm:px-6">
        <p className="hidden shrink-0 text-[10px] font-bold uppercase tracking-[0.16em] text-slate-400 sm:block">
          {copy.eyebrow || 'Live on SmartWeb'}
        </p>

        {/* Phones + tablets: marquee, with faded edges so it reads as a list. */}
        <div className="relative min-w-0 flex-1 overflow-hidden lg:hidden">
          <div className="animate-school-marquee items-center gap-2">
            {[0, 1].map((row) => (
              <div key={row} className="flex items-center gap-2 pr-2" aria-hidden={row === 1}>
                {list.map((item, idx) => chip(item, idx))}
              </div>
            ))}
          </div>
          <div className="pointer-events-none absolute inset-y-0 left-0 w-5 bg-gradient-to-r from-white to-transparent" />
          <div className="pointer-events-none absolute inset-y-0 right-0 w-5 bg-gradient-to-l from-white to-transparent" />
        </div>

        <div className="hidden min-w-0 flex-1 items-center gap-2 lg:flex">
          {list.slice(0, 6).map((item, idx) => chip(item, idx))}
        </div>
      </div>
    </section>
  );
}
