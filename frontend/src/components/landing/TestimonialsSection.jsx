import React from 'react';
import { Quote, Star } from 'lucide-react';
import SectionHead from './SectionHead';

/**
 * Reviews. The rows are CMS-owned and were never rendered on `/site` before —
 * this is the section that carries third-party proof, so it stays honest: the
 * aggregate rating is computed from the visible rows, never typed in.
 */
export default function TestimonialsSection({ copy = {} }) {
  const items = (copy.items || []).filter((item) => item?.quote);
  if (!items.length) return null;

  const rated = items.filter((item) => Number(item.rating) > 0);
  const average = rated.length
    ? (rated.reduce((sum, item) => sum + Number(item.rating), 0) / rated.length).toFixed(1)
    : '';

  return (
    <section id="reviews" className="scroll-mt-24 border-y border-slate-100 bg-[#FCFCFD] py-14 sm:py-20">
      <div className="mx-auto max-w-7xl px-4 sm:px-6">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
          <SectionHead eyebrow={copy.eyebrow} heading={copy.heading} subtitle={copy.subtitle} />
          {average ? (
            <div className="flex shrink-0 items-center gap-2 rounded-2xl border border-slate-200 bg-white px-3.5 py-2.5">
              <span className="text-[22px] font-extrabold leading-none text-[#1D2B4F]">{average}</span>
              <span>
                <span className="flex items-center gap-0.5">
                  {[0, 1, 2, 3, 4].map((i) => (
                    <Star
                      key={i}
                      className={`h-3 w-3 ${
                        i < Math.round(Number(average))
                          ? 'fill-[#F59E0B] text-[#F59E0B]'
                          : 'text-slate-300'
                      }`}
                    />
                  ))}
                </span>
                <span className="mt-0.5 block text-[10px] font-semibold text-slate-400">
                  {rated.length} verified reviews
                </span>
              </span>
            </div>
          ) : null}
        </div>

        <div className="no-scrollbar -mx-4 mt-6 flex snap-x snap-mandatory gap-3 overflow-x-auto px-4 pb-2 sm:mx-0 sm:grid sm:snap-none sm:grid-cols-2 sm:overflow-visible sm:px-0 lg:grid-cols-3">
          {items.map((item, idx) => (
            <figure
              key={`${item.name}-${idx}`}
              className="flex w-[85%] shrink-0 snap-start flex-col rounded-2xl border border-slate-200 bg-white p-4 sm:w-auto sm:p-5"
            >
              <Quote className="h-5 w-5 shrink-0 text-[#FED7AA]" />
              <blockquote className="mt-2 flex-1 text-[12px] leading-relaxed text-slate-700 sm:text-[13px]">
                “{item.quote}”
              </blockquote>
              <div className="mt-4 flex items-center gap-2.5 border-t border-slate-100 pt-3">
                <span className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[#1D2B4F] text-[10px] font-bold text-white">
                  {String(item.name)
                    .split(/\s+/)
                    .slice(0, 2)
                    .map((w) => w[0])
                    .join('')
                    .toUpperCase()}
                </span>
                <figcaption className="min-w-0">
                  <p className="truncate text-[12px] font-bold text-[#1D2B4F]">{item.name}</p>
                  <p className="truncate text-[10px] font-medium text-slate-400">
                    {[item.role, item.meta].filter(Boolean).join(' · ')}
                  </p>
                </figcaption>
                {Number(item.rating) > 0 ? (
                  <span className="ml-auto flex shrink-0 items-center gap-0.5">
                    {Array.from({ length: Math.min(5, Number(item.rating)) }).map((_, i) => (
                      <Star key={i} className="h-2.5 w-2.5 fill-[#F59E0B] text-[#F59E0B]" />
                    ))}
                  </span>
                ) : null}
              </div>
            </figure>
          ))}
        </div>
      </div>
    </section>
  );
}
