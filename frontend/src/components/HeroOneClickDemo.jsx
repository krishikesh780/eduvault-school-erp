import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowRight, Check, Loader2, Play, Sparkles } from 'lucide-react';

/**
 * Hero build console: proves the "live in one click" promise instead of
 * screenshotting it.
 *
 * One click on a category (or on Build) runs a three-phase sequence —
 * brief -> drafting -> ready — then shows that category's *real* generated
 * design, swatch and demo brand, which come from the live theme catalog.
 *
 * Everything is derived from `categories` (see lib/heroShowcase.js), so the
 * hero can never drift from the portfolio or invent a business type the
 * product cannot actually ship.
 */

// The nine pages the builder drafts. Structural, not marketing copy.
const PAGES = [
  'Header',
  'Hero',
  'About',
  'Services',
  'Pricing',
  'Gallery',
  'FAQ',
  'Contact',
  'Footer',
];

function usePrefersReducedMotion() {
  const [reduced, setReduced] = useState(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return false;
    return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  });
  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return undefined;
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    const onChange = () => setReduced(mq.matches);
    if (mq.addEventListener) mq.addEventListener('change', onChange);
    else mq.addListener(onChange);
    return () => {
      if (mq.removeEventListener) mq.removeEventListener('change', onChange);
      else mq.removeListener(onChange);
    };
  }, []);
  return reduced;
}

function slugify(text) {
  return String(text || '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '')
    .slice(0, 18);
}

function withAlpha(hex, alpha) {
  const raw = String(hex || '').trim();
  if (!/^#[0-9a-f]{6}$/i.test(raw)) return `rgba(238,99,48,${alpha})`;
  return `${raw}${Math.round(alpha * 255)
    .toString(16)
    .padStart(2, '0')}`;
}

export default function HeroOneClickDemo({
  categories = [],
  copy = {},
  activeIndex = 0,
  onSelectCategory,
  previewHref = '',
}) {
  const c = copy || {};
  const reduced = usePrefersReducedMotion();
  const list = Array.isArray(categories) ? categories : [];
  const safeIndex = list.length ? ((activeIndex % list.length) + list.length) % list.length : 0;
  const category = list[safeIndex] || null;

  const [phase, setPhase] = useState('brief');
  const [rowsShown, setRowsShown] = useState(0);
  const [pagesShown, setPagesShown] = useState(0);
  const [runId, setRunId] = useState(0);
  const [touched, setTouched] = useState(false);
  const [hovered, setHovered] = useState(false);
  const [focused, setFocused] = useState(false);
  const startedAt = useRef(0);

  const rows = useMemo(() => {
    if (!category) return [];
    const brand = category.demoBrand || category.previewBrand || category.label || 'Your business';
    return [
      ['Business', brand],
      ['Hero line', category.previewTitle || category.demoHero || ''],
      ['Design', category.themeLabel || `${category.themes || '40+'} designs`],
      ['Domain', `${slugify(brand) || 'yourbusiness'}.com`],
    ].filter(([, value]) => Boolean(value));
  }, [category]);

  const phaseLabel =
    phase === 'ready'
      ? c.ready_label || 'Your website is live'
      : phase === 'drafting'
        ? c.drafting_label || 'Writing your pages'
        : c.briefing_label || 'Reading your brief';

  // Restart the sequence whenever the category changes or the demo is replayed.
  useEffect(() => {
    startedAt.current = typeof performance !== 'undefined' ? performance.now() : Date.now();
    if (reduced) {
      setPhase('ready');
      setRowsShown(rows.length);
      setPagesShown(PAGES.length);
      return;
    }
    setPhase('brief');
    setRowsShown(0);
    setPagesShown(0);
  }, [category?.key, runId, reduced, rows.length]);

  // Phase 1 — the brief fills in row by row.
  useEffect(() => {
    if (reduced || phase !== 'brief') return undefined;
    if (rowsShown >= rows.length) {
      const t = setTimeout(() => setPhase('drafting'), 380);
      return () => clearTimeout(t);
    }
    const t = setTimeout(() => setRowsShown((n) => n + 1), 190);
    return () => clearTimeout(t);
  }, [phase, rowsShown, rows.length, reduced]);

  // Phase 2 — pages get written, one chip at a time.
  useEffect(() => {
    if (reduced || phase !== 'drafting') return undefined;
    if (pagesShown >= PAGES.length) {
      const t = setTimeout(() => setPhase('ready'), 420);
      return () => clearTimeout(t);
    }
    const t = setTimeout(() => setPagesShown((n) => n + 1), 125);
    return () => clearTimeout(t);
  }, [phase, pagesShown, reduced]);

  // Idle autoplay: rotate categories until the visitor takes over (click, or
  // simply hovering / focusing the console so they can read it).
  useEffect(() => {
    if (reduced || touched || hovered || focused || phase !== 'ready') return undefined;
    if (list.length < 2 || !onSelectCategory) return undefined;
    const t = setTimeout(() => onSelectCategory((safeIndex + 1) % list.length), 3800);
    return () => clearTimeout(t);
  }, [phase, touched, hovered, focused, safeIndex, list.length, reduced, onSelectCategory]);

  const elapsed = useMemo(() => {
    if (phase !== 'ready') return '';
    if (typeof performance === 'undefined') return '3s';
    const ms = performance.now() - (startedAt.current || performance.now());
    return `${Math.max(1.4, ms / 1000).toFixed(1)}s`;
  }, [phase, runId, category?.key]);

  if (!category) return null;

  const accent = category.swatch || '#F59E0B';
  const progress = Math.round((pagesShown / PAGES.length) * 100);

  function pick(index) {
    setTouched(true);
    if (onSelectCategory) onSelectCategory(index);
  }

  function buildNow() {
    setTouched(true);
    setRowsShown(rows.length);
    if (reduced) {
      setPagesShown(PAGES.length);
      setPhase('ready');
      return;
    }
    setPhase('drafting');
  }

  function replay() {
    setRunId((n) => n + 1);
  }

  return (
    <div
      className="relative"
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
      onFocusCapture={() => setFocused(true)}
      onBlurCapture={() => setFocused(false)}
    >
      {/* Ambient bloom keyed to the active category's real colour. */}
      <div className="pointer-events-none absolute inset-0 -z-0 overflow-hidden rounded-[2rem]">
        <div
          className="absolute inset-0"
          style={{
            background: `radial-gradient(60% 60% at 74% 26%, ${withAlpha(accent, 0.22)}, transparent 70%)`,
          }}
        />
        <div className="absolute inset-0 bg-[radial-gradient(rgba(29,43,79,0.10)_1px,transparent_1px)] [background-size:24px_24px] [mask-image:radial-gradient(62%_62%_at_58%_44%,black,transparent_76%)]" />
      </div>

      <div className="relative z-10">
        {/* Category picker — one click switches the whole demo. */}
        <div className="mb-3 flex items-center gap-2">
          <span className="shrink-0 text-[10px] font-bold uppercase tracking-wider text-slate-400">
            {c.category_label || 'Pick your business'}
          </span>
          <span aria-hidden="true" className="h-px flex-1 bg-slate-200" />
          <span className="shrink-0 text-[10px] font-semibold text-slate-400">
            {safeIndex + 1}/{list.length}
          </span>
        </div>

        <div
          className="no-scrollbar -mx-1 mb-4 flex gap-1.5 overflow-x-auto px-1 pb-1"
          role="group"
          aria-label={c.category_label || 'Pick your business'}
        >
          {list.map((cat, idx) => {
            const on = idx === safeIndex;
            return (
              <button
                key={cat.key}
                type="button"
                onClick={() => pick(idx)}
                aria-pressed={on}
                className={`shrink-0 inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-[11px] font-bold transition ${
                  on
                    ? 'border-transparent bg-[#1D2B4F] text-white shadow-sm'
                    : 'border-slate-200 bg-white text-slate-600 hover:border-[#EE6330] hover:text-[#EE6330]'
                }`}
              >
                <span aria-hidden="true">{cat.emoji}</span>
                {cat.label}
              </button>
            );
          })}
        </div>

        {/* The console. */}
        <div className="overflow-hidden rounded-2xl border border-slate-200/90 bg-white shadow-[0_30px_70px_-40px_rgba(15,23,42,0.45)] ring-1 ring-white">
          {/* Chrome */}
          <div className="flex items-center gap-1.5 border-b border-gray-100 bg-[#F8FAFC] px-3 py-2">
            <span className="h-2 w-2 rounded-full bg-[#EE6330]" />
            <span className="h-2 w-2 rounded-full bg-[#FBBF24]" />
            <span className="h-2 w-2 rounded-full bg-[#22C55E]" />
            <span className="ml-2 min-w-0 truncate text-[10px] font-semibold text-gray-500">
              {category.demoBrand || category.previewBrand}
            </span>
            <span
              className={`ml-auto inline-flex shrink-0 items-center gap-1 text-[9px] font-bold uppercase tracking-wider ${
                phase === 'ready' ? 'text-emerald-600' : 'text-slate-400'
              }`}
            >
              {phase === 'ready' ? (
                <>
                  <span className="relative flex h-1.5 w-1.5">
                    <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-400 opacity-75" />
                    <span className="relative inline-flex h-1.5 w-1.5 rounded-full bg-emerald-500" />
                  </span>
                  {c.live_badge || 'Live'}
                </>
              ) : (
                <>
                  <Loader2 className="h-2.5 w-2.5 animate-spin" />
                  {phase === 'drafting' ? 'Writing' : 'Brief'}
                </>
              )}
            </span>
          </div>

          {/* Stage */}
          <div className="relative h-[352px] sm:h-[396px]">
            {/* Ready layer — the real generated design. */}
            <div
              className={`absolute inset-0 transition-opacity duration-500 ${
                phase === 'ready' ? 'opacity-100' : 'pointer-events-none opacity-0'
              }`}
              aria-hidden={phase !== 'ready'}
            >
              {category.image ? (
                <img
                  src={category.image}
                  alt={`${category.label} website design preview`}
                  loading="lazy"
                  className="h-full w-full object-cover object-top"
                />
              ) : (
                <div className="h-full w-full bg-slate-100" />
              )}
              <div className="absolute inset-0 bg-gradient-to-t from-[#0B1226]/88 via-[#0B1226]/18 to-transparent" />
              <div className="absolute inset-x-0 bottom-0 flex items-end justify-between gap-3 p-4">
                <div className="min-w-0">
                  <p className="text-[10px] font-bold uppercase tracking-wider text-[#FBBF24]">
                    <span aria-hidden="true">{category.emoji}</span> {category.label}
                  </p>
                  <p className="truncate text-sm font-bold text-white">
                    {category.demoBrand || category.previewBrand}
                  </p>
                  {category.previewTitle ? (
                    <p className="mt-0.5 line-clamp-1 text-[11px] text-white/70">
                      {category.previewTitle}
                    </p>
                  ) : null}
                </div>
                {previewHref ? (
                  <a
                    href={previewHref}
                    target="_blank"
                    rel="noreferrer"
                    className="shrink-0 inline-flex items-center gap-1 rounded-full bg-white px-3 py-1.5 text-[11px] font-bold text-[#1D2B4F] transition hover:bg-[#FFF7ED]"
                  >
                    View <ArrowRight className="h-3 w-3" />
                  </a>
                ) : null}
              </div>
            </div>

            {/* Brief + drafting layer. */}
            <div
              className={`absolute inset-0 flex flex-col bg-white p-4 transition-opacity duration-300 ${
                phase === 'ready' ? 'pointer-events-none opacity-0' : 'opacity-100'
              }`}
              aria-hidden={phase === 'ready'}
            >
              <div className="flex items-center gap-1.5">
                <Sparkles className="h-3.5 w-3.5 text-[#EE6330]" />
                <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                  {phaseLabel}
                </span>
              </div>

              <div className="mt-3 space-y-2" aria-hidden="true">
                {rows.map(([label, value], idx) => {
                  const shown = idx < rowsShown;
                  return (
                    <div
                      key={label}
                      className={`flex items-center justify-between gap-3 rounded-lg border px-3 py-2 transition-all duration-300 ${
                        shown
                          ? 'border-slate-200 bg-white opacity-100'
                          : 'border-dashed border-slate-200 bg-slate-50/60 opacity-45'
                      }`}
                    >
                      <span className="shrink-0 text-[10px] font-bold uppercase tracking-wider text-slate-400">
                        {label}
                      </span>
                      <span className="min-w-0 truncate text-[11px] font-semibold text-[#1D2B4F]">
                        {shown ? value : ''}
                      </span>
                    </div>
                  );
                })}
              </div>

              <div className="mt-auto pt-3">
                {phase === 'brief' ? (
                  <button
                    type="button"
                    onClick={buildNow}
                    className="inline-flex w-full items-center justify-center gap-1.5 rounded-full bg-gradient-to-r from-[#F59E0B] to-[#EE6330] px-4 py-2.5 text-xs font-bold text-white shadow-sm transition hover:opacity-95"
                  >
                    <Sparkles className="h-3.5 w-3.5" />
                    {c.build_label || 'Build my website'}
                  </button>
                ) : (
                  <div>
                    <div className="flex items-center justify-between text-[9px] font-bold uppercase tracking-wider text-slate-400">
                      <span>{c.pages_label || 'AI writes 9 pages'}</span>
                      <span>
                        {pagesShown}/{PAGES.length}
                      </span>
                    </div>
                    <div className="mt-1.5 h-1 overflow-hidden rounded-full bg-slate-100">
                      <div
                        className="animate-draft-bar h-full rounded-full bg-gradient-to-r from-[#F59E0B] via-[#EE6330] to-[#F59E0B] transition-all duration-200"
                        style={{ width: `${progress}%` }}
                      />
                    </div>
                    <div className="mt-2.5 grid grid-cols-3 gap-1.5">
                      {PAGES.map((page, idx) => {
                        const done = idx < pagesShown;
                        return (
                          <span
                            key={page}
                            className={`inline-flex items-center gap-1 rounded-md border px-1.5 py-1 text-[9px] font-semibold transition-all duration-200 ${
                              done
                                ? 'animate-page-in border-emerald-200 bg-emerald-50 text-emerald-700'
                                : 'border-slate-200 bg-slate-50/60 text-slate-300'
                            }`}
                          >
                            <Check className={`h-2.5 w-2.5 shrink-0 ${done ? '' : 'opacity-30'}`} />
                            <span className="truncate">{page}</span>
                          </span>
                        );
                      })}
                    </div>
                  </div>
                )}
              </div>
            </div>
          </div>

          {/* Footer status */}
          <div className="flex items-center justify-between gap-2 border-t border-gray-100 bg-[#FCFCFD] px-3 py-2">
            <p className="min-w-0 truncate text-[10px] font-semibold text-slate-500" aria-live="polite">
              {phase === 'ready'
                ? `${c.ready_label || 'Your website is live'} · ${elapsed}`
                : phaseLabel}
            </p>
            <button
              type="button"
              onClick={replay}
              className="inline-flex shrink-0 items-center gap-1 rounded-full border border-slate-200 bg-white px-2.5 py-1 text-[10px] font-bold text-[#1D2B4F] transition hover:border-[#EE6330] hover:text-[#EE6330]"
            >
              <Play className="h-2.5 w-2.5" />
              {c.replay_label || 'See it again'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
