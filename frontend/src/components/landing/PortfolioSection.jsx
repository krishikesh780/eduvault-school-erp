import React, { useEffect, useState } from 'react';
import { ChevronDown, ChevronUp, ExternalLink } from 'lucide-react';
import SectionHead from './SectionHead';
import ThemeLivePreview from '../ThemeLivePreview';
import { stockImageSet } from '../../lib/themeStockImages';

// A single matchMedia hook: the portfolio must not mount 1280 px iframes on a
// phone (that is what made the old grid half-load). Static posters under `md`.
function useMinWidth(query = '(min-width: 768px)') {
  const [match, setMatch] = useState(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return false;
    return window.matchMedia(query).matches;
  });
  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return undefined;
    const mq = window.matchMedia(query);
    const onChange = () => setMatch(mq.matches);
    if (mq.addEventListener) mq.addEventListener('change', onChange);
    else mq.addListener(onChange);
    return () => {
      if (mq.removeEventListener) mq.removeEventListener('change', onChange);
      else mq.removeListener(onChange);
    };
  }, [query]);
  return match;
}

function Poster({ image, meta }) {
  return (
    <div className="relative aspect-[4/3] w-full overflow-hidden bg-slate-100">
      {image ? (
        <img
          src={image}
          alt={meta ? `${meta} website design preview` : 'Website design preview'}
          loading="lazy"
          className="h-full w-full object-cover object-top"
        />
      ) : (
        <div className="h-full w-full bg-gradient-to-br from-[#1D2B4F] to-[#263B6B]" />
      )}
      <div className="absolute inset-0 bg-gradient-to-t from-[#0B1226]/80 via-[#0B1226]/5 to-transparent" />
      <div className="absolute inset-x-0 bottom-0 p-3">
        {meta ? <p className="truncate text-[10px] font-semibold text-white/85">{meta}</p> : null}
        <p className="mt-0.5 truncate text-[9px] uppercase tracking-wider text-white/50">Live website</p>
      </div>
    </div>
  );
}

/**
 * Designs + industries in one section.
 *
 * These used to be two sections: a 12-tile industry grid that only scrolled to
 * a second row of category chips on the portfolio below it. Now the chips ARE
 * the industry picker — each carries its live design count — so a visitor picks
 * a vertical and sees the work in the same place.
 *
 * Counts come from `/public/website-samples`; nothing here is hardcoded.
 */
export default function PortfolioSection({
  copy = {},
  industries = {},
  categories = [],
  activeCategory = null,
  activeKey = '',
  onSelectCategory,
  expanded = false,
  onToggleExpand,
  onRequestWebsite,
  blocks = {},
}) {
  const desktop = useMinWidth();
  const on = (key) => blocks[key] !== false;

  if (!categories.length) return null;

  const catKey = activeCategory?.key || '';

  // Each poster must be its own photo: four cards in one category showing the
  // same stock image reads as filler. Build a 12-image pool (two deterministic
  // sets) for the category and hand one slot to each card in order.
  const posterPool = [...stockImageSet(catKey, 'a'), ...stockImageSet(catKey, 'b')];
  const posterAt = (index, explicit = '') => explicit || posterPool[index % posterPool.length] || '';

  const themes = activeCategory?.themes || [];
  const clients = activeCategory?.clients || [];
  const moreThemes = activeCategory?.more_themes || [];
  const moreClients = activeCategory?.more_clients || [];
  const shownThemes = expanded ? [...themes, ...moreThemes] : themes;
  const shownClients = expanded ? [...clients, ...moreClients] : clients;

  const cards = [
    ...shownClients.map((sch, index) => ({
      kind: 'client',
      key: `client-${sch.slug}`,
      name: sch.name,
      meta: [sch.board, sch.city].filter(Boolean).join(' · '),
      href: sch.href || '',
      image: posterAt(index),
    })),
    ...shownThemes.map((theme, index) => ({
      kind: 'theme',
      key: `theme-${theme.id}`,
      name: theme.label,
      meta: theme.tag || activeCategory?.short || '',
      href: `/theme-preview/${theme.id}`,
      image: posterAt(shownClients.length + index, theme.image),
    })),
  ].filter((card) => card.href);

  const hiddenCount = moreThemes.length + moreClients.length;
  const total = activeCategory?.total || cards.length;

  return (
    <section id="designs" className="scroll-mt-24 border-y border-slate-100 bg-[#FFFDF9] py-14 sm:py-20">
      <div className="mx-auto max-w-7xl px-4 sm:px-6">
        {on('designs.heading') ? (
        <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
          <SectionHead
            eyebrow={industries.eyebrow || copy.eyebrow}
            heading={copy.heading}
            subtitle={copy.subheading || industries.subtitle}
          />
          <button
            type="button"
            onClick={onRequestWebsite}
            className="inline-flex min-h-[42px] shrink-0 items-center justify-center gap-1.5 self-start rounded-full bg-gradient-to-r from-[#F59E0B] to-[#EE6330] px-4 text-xs font-bold text-white shadow-sm transition hover:opacity-95 sm:self-auto"
          >
            {copy.cta_label || 'Get my website'}
          </button>
        </div>
        ) : null}

        {/* Industry picker — one chip per live category, with its design count. */}
        {on('designs.industries') ? (
        <div className="no-scrollbar -mx-4 mt-5 flex gap-1.5 overflow-x-auto px-4 pb-1 sm:mx-0 sm:mt-7 sm:flex-wrap sm:px-0">
          {categories.map((cat) => {
            const on = (activeKey || '') === cat.key;
            const count = Number(cat.total || (cat.themes?.length || 0) + (cat.clients?.length || 0));
            return (
              <button
                key={cat.key}
                type="button"
                onClick={() => onSelectCategory?.(cat.key)}
                aria-pressed={on}
                className={`inline-flex min-h-[38px] shrink-0 items-center gap-1.5 rounded-full border px-3.5 text-[11px] font-bold transition ${
                  on
                    ? 'border-[#1D2B4F] bg-[#1D2B4F] text-white'
                    : 'border-slate-200 bg-white text-slate-600 hover:border-[#EE6330] hover:text-[#EE6330]'
                }`}
              >
                {cat.label}
                {count ? (
                  <span
                    className={`rounded-full px-1.5 text-[9px] font-bold ${
                      on ? 'bg-white/15 text-white/80' : 'bg-slate-100 text-slate-500'
                    }`}
                  >
                    {count}
                  </span>
                ) : null}
              </button>
            );
          })}
        </div>
        ) : null}

        {on('designs.industries') && activeCategory?.blurb ? (
          <p className="mt-3 max-w-2xl text-[11px] text-slate-500 sm:text-xs">{activeCategory.blurb}</p>
        ) : null}

        {on('designs.grid') ? (cards.length ? (
          <div className="no-scrollbar -mx-4 mt-4 flex snap-x snap-mandatory gap-3 overflow-x-auto px-4 pb-2 sm:mx-0 sm:grid sm:snap-none sm:grid-cols-2 sm:gap-4 sm:overflow-visible sm:px-0 lg:grid-cols-4">
            {cards.map((card) => (
              <article
                key={card.key}
                className="group w-[76%] shrink-0 snap-start overflow-hidden rounded-2xl border border-slate-200 bg-white transition hover:border-[#F59E0B] hover:shadow-lg sm:w-auto"
              >
                {desktop ? (
                  <div className="border-b border-slate-100 bg-slate-50">
                    <ThemeLivePreview src={card.href} title={card.name} height={900} />
                  </div>
                ) : (
                  <div className="border-b border-slate-100">
                    <Poster image={card.image} meta={card.meta} />
                  </div>
                )}
                <div className="flex items-center justify-between gap-2 p-3">
                  <div className="min-w-0">
                    <h3 className="truncate text-[12px] font-bold text-[#1D2B4F] sm:text-[13px]">
                      {card.name}
                    </h3>
                    <p className="truncate text-[10px] font-medium text-slate-400">{card.meta}</p>
                  </div>
                  <a
                    href={card.href}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex shrink-0 items-center gap-1 rounded-full bg-[#FFF7ED] px-2.5 py-1.5 text-[10px] font-bold text-[#EE6330] transition hover:bg-[#EE6330] hover:text-white"
                  >
                    Preview
                    <ExternalLink className="h-3 w-3" />
                  </a>
                </div>
              </article>
            ))}
          </div>
        ) : (
          <div className="mt-4 rounded-2xl border border-dashed border-orange-200 bg-white p-8 text-center text-xs font-semibold text-slate-500">
            This category is being designed — new themes appear here automatically.
          </div>
        )) : null}

        {on('designs.grid') && hiddenCount > 0 ? (
          <div className="mt-5 flex flex-col items-center gap-2 sm:flex-row sm:justify-center sm:gap-3">
            <p className="text-[11px] font-semibold text-slate-500">
              Showing {cards.length} of {total} {activeCategory?.label} designs
            </p>
            <button
              type="button"
              onClick={onToggleExpand}
              className="inline-flex min-h-[40px] items-center gap-1.5 rounded-full border border-[#EE6330] px-4 text-[11px] font-bold text-[#EE6330] transition hover:bg-[#EE6330] hover:text-white"
            >
              {expanded ? 'Show fewer' : `View all ${total} designs`}
              {expanded ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
            </button>
          </div>
        ) : null}

        {on('designs.note') && industries.note ? (
          <p className="mt-4 text-[10px] font-medium text-slate-400 sm:text-[11px]">{industries.note}</p>
        ) : null}
      </div>
    </section>
  );
}
