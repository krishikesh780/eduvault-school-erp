import React, { useMemo, useState } from 'react';
import {
  ArrowRight,
  CalendarCheck,
  Check,
  CheckCircle2,
  Inbox,
  LayoutTemplate,
  MessageSquare,
  PenLine,
  Phone,
  Sparkles,
  Wand2,
} from 'lucide-react';

/**
 * Platform band: the *system* behind the hero's one click.
 *
 * The hero proves a single build. This band explains the machinery as an
 * interactive four-step timeline — pick a step, and the right panel morphs into
 * that step's actual artefact (the brief, the drafted pages, the design
 * gallery, the enquiry inbox). No second browser mock competing with the hero.
 *
 * Layout is a two-column composition (not a full-width heading above a split):
 * eyebrow + heading + steps + action fill the left column, the panel fills the
 * right, so neither column leaves a dead gap under it.
 *
 * Copy comes from `features` (CMS-owned, see saasSiteDefaults.js). Design
 * swatches are pulled from the live category list so the panel shows real
 * product colours rather than invented ones.
 */

const STEP_ICONS = [PenLine, Wand2, LayoutTemplate, Inbox];

const PANEL_FALLBACK = [
  {
    detail: 'Answer a short brief once. Name, category, services, contact and the tone you want.',
    points: ['Category-aware questions', 'Nothing to install', 'Two minutes'],
  },
  {
    detail: 'Nine finished pages are drafted from your brief, written for your industry and ready to edit.',
    points: ['Nine pages drafted', 'Industry copy', 'Editable on mobile'],
  },
  {
    detail: 'Choose from 40+ designs, connect your own domain with free SSL and publish in one click.',
    points: ['40+ designs', 'Own domain + SSL', 'One-click publish'],
  },
  {
    detail: 'Every enquiry from the site lands in one inbox, so nothing is lost.',
    points: ['One enquiry inbox', 'Live notifications', 'Exportable records'],
  },
];

const DRAFTED_PAGES = ['Header', 'Hero', 'About', 'Services', 'Pricing', 'Gallery', 'FAQ', 'Contact', 'Footer'];

const INBOX_ROWS = [
  { icon: MessageSquare, title: 'Website enquiry', meta: 'Contact form · just now', tone: 'emerald' },
  { icon: Phone, title: 'Call-back request', meta: 'Phone field · 12 min ago', tone: 'amber' },
  { icon: CalendarCheck, title: 'Demo booking', meta: 'Services page · 1 hr ago', tone: 'sky' },
];

function BriefPanel({ category }) {
  const brand = category?.demoBrand || category?.previewBrand || 'Your business';
  const rows = [
    ['Business', brand],
    ['Category', category?.label || 'Any business'],
    ['Services', (category?.previewTitle || 'What you offer').slice(0, 44)],
    ['Design', category?.themeLabel || `${category?.themes || '40+'} designs`],
  ];
  return (
    <div className="space-y-2">
      {rows.map(([label, value]) => (
        <div
          key={label}
          className="flex items-center justify-between gap-3 rounded-lg border border-white/10 bg-white/[0.04] px-3 py-2.5"
        >
          <span className="shrink-0 text-[10px] font-bold uppercase tracking-wider text-white/40">
            {label}
          </span>
          <span className="min-w-0 truncate text-[11px] font-semibold text-white/80">{value}</span>
        </div>
      ))}
      <p className="pt-1 text-[10px] text-white/35">Nothing else to configure.</p>
    </div>
  );
}

function PagesPanel() {
  return (
    <div>
      <div className="grid grid-cols-3 gap-2">
        {DRAFTED_PAGES.map((page) => (
          <span
            key={page}
            className="inline-flex items-center gap-1.5 rounded-md border border-emerald-400/25 bg-emerald-400/10 px-2 py-1.5 text-[10px] font-semibold text-emerald-200"
          >
            <CheckCircle2 className="h-3 w-3 shrink-0" />
            <span className="truncate">{page}</span>
          </span>
        ))}
      </div>
      <p className="mt-3 text-[10px] text-white/35">
        Written for your industry, then editable from your dashboard.
      </p>
    </div>
  );
}

function DesignsPanel({ categories }) {
  const swatches = (categories || []).filter((c) => c?.swatch).slice(0, 8);
  return (
    <div>
      <div className="grid grid-cols-4 gap-2">
        {swatches.map((cat) => (
          <div
            key={cat.key}
            className="overflow-hidden rounded-lg border border-white/10 bg-white/[0.04]"
          >
            <span className="block h-8 w-full" style={{ backgroundColor: cat.swatch }} />
            <span className="block truncate px-1.5 py-1 text-[9px] font-semibold text-white/60">
              {cat.label}
            </span>
          </div>
        ))}
      </div>
      <p className="mt-3 text-[10px] text-white/35">
        Every design is colour-matched per business category.
      </p>
    </div>
  );
}

function InboxPanel() {
  return (
    <div className="space-y-2">
      {INBOX_ROWS.map(({ icon: Icon, title, meta, tone }) => (
        <div
          key={title}
          className="flex items-start gap-2.5 rounded-lg border border-white/10 bg-white/[0.04] px-3 py-2.5"
        >
          <span
            className={`mt-0.5 inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-md ${
              tone === 'emerald'
                ? 'bg-emerald-400/15 text-emerald-300'
                : tone === 'amber'
                  ? 'bg-amber-400/15 text-amber-300'
                  : 'bg-sky-400/15 text-sky-300'
            }`}
          >
            <Icon className="h-3 w-3" />
          </span>
          <span className="min-w-0">
            <span className="block truncate text-[11px] font-semibold text-white/85">{title}</span>
            <span className="block truncate text-[10px] text-white/40">{meta}</span>
          </span>
          <span className="ml-auto mt-0.5 shrink-0 rounded-full bg-white/10 px-1.5 py-0.5 text-[8px] font-bold uppercase tracking-wider text-white/50">
            New
          </span>
        </div>
      ))}
    </div>
  );
}

export default function PlatformSteps({ features = {}, categories = [], onStart, startLabel = 'Start free', id = 'features', blocks = {} }) {
  const on = (key) => blocks[key] !== false;
  const steps = Array.isArray(features?.steps) && features.steps.length ? features.steps : [];
  const [selected, setSelected] = useState(0);

  const safeIndex = steps.length ? Math.min(selected, steps.length - 1) : 0;
  const step = steps[safeIndex] || {};
  const fallback = PANEL_FALLBACK[safeIndex] || PANEL_FALLBACK[0];
  const detail = step.detail || fallback.detail;
  const points = Array.isArray(step.points) && step.points.length ? step.points : fallback.points;
  const activeCategory = useMemo(() => categories?.[safeIndex % (categories.length || 1)] || null, [
    categories,
    safeIndex,
  ]);

  function onKeyDown(e) {
    if (!steps.length) return;
    if (e.key === 'ArrowDown' || e.key === 'ArrowRight') {
      e.preventDefault();
      setSelected((safeIndex + 1) % steps.length);
    } else if (e.key === 'ArrowUp' || e.key === 'ArrowLeft') {
      e.preventDefault();
      setSelected((safeIndex - 1 + steps.length) % steps.length);
    } else if (e.key === 'Home') {
      e.preventDefault();
      setSelected(0);
    } else if (e.key === 'End') {
      e.preventDefault();
      setSelected(steps.length - 1);
    }
  }

  const total = steps.length || 4;

  return (
    <section
      id={id}
      className="relative scroll-mt-28 overflow-hidden bg-[#0B1226] text-white"
    >
      <div className="absolute -right-24 -top-24 h-96 w-96 rounded-full bg-[#EE6330]/20 blur-3xl" />
      <div className="absolute -bottom-28 -left-20 h-96 w-96 rounded-full bg-[#F59E0B]/15 blur-3xl" />

      <div className="relative mx-auto max-w-7xl px-4 py-14 sm:px-6 sm:py-16">
        <div className="grid grid-cols-1 gap-7 lg:grid-cols-12 lg:gap-x-12 lg:gap-y-8">
          {/* Heading + timeline share the left column: a full-width heading above a
              split left the left column half empty under the last step. */}
          <div className="lg:col-span-5 lg:col-start-1 lg:row-start-1">
            {on('features.header') ? (
              <>
                <span className="inline-flex w-fit items-center gap-1.5 rounded-full border border-white/20 bg-white/10 px-3 py-1 text-[11px] font-bold uppercase tracking-wider text-[#FBBF24]">
                  <Sparkles className="h-3.5 w-3.5" /> {features.eyebrow || 'The platform'}
                </span>
                <h2 className="mt-4 text-2xl font-bold leading-[1.15] sm:text-[32px]">
                  {features.heading || 'Live in 4 steps.'}
                </h2>
                <p className="mt-2 text-sm text-white/55">
                  {features.subtitle || 'No code · no developer · no separate host'}
                </p>
              </>
            ) : null}

            {on('features.steps') ? (
            <div
              className="relative mt-7"
              role="tablist"
              aria-orientation="vertical"
              aria-label="How the platform works"
              onKeyDown={onKeyDown}
            >
              <span
                aria-hidden="true"
                className="absolute bottom-3 left-[19px] top-3 w-px bg-white/10"
              />
              <span
                aria-hidden="true"
                className="absolute left-[19px] top-3 w-px bg-gradient-to-b from-[#F59E0B] to-[#EE6330] transition-all duration-500"
                style={{
                  height: `calc((100% - 24px) * ${safeIndex / Math.max(total - 1, 1)})`,
                }}
              />
              <div className="space-y-1">
                {steps.map((item, idx) => {
                  const Icon = STEP_ICONS[idx] || Sparkles;
                  const on = idx === safeIndex;
                  const done = idx < safeIndex;
                  return (
                    <button
                      key={`${item.title}-${idx}`}
                      type="button"
                      role="tab"
                      id={`platform-tab-${idx}`}
                      aria-selected={on}
                      aria-controls="platform-panel"
                      tabIndex={on ? 0 : -1}
                      onClick={() => setSelected(idx)}
                      className={`relative flex w-full items-start gap-3.5 rounded-xl px-2 py-3 text-left transition ${
                        on ? 'bg-white/[0.07]' : 'hover:bg-white/[0.03]'
                      }`}
                    >
                      <span
                        className={`relative z-10 inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full border transition ${
                          on || done
                            ? 'border-transparent bg-gradient-to-br from-[#F59E0B] to-[#EE6330] text-white shadow-lg'
                            : 'border-white/25 bg-[#0B1226] text-white/40'
                        }`}
                      >
                        <Icon className="h-4 w-4" />
                      </span>
                      <span className="min-w-0 flex-1 pt-0.5">
                        <span className="flex items-center gap-2">
                          <span className={`text-sm font-semibold ${on ? 'text-white' : 'text-white/70'}`}>
                            {item.title}
                          </span>
                          <span
                            className={`shrink-0 rounded-full px-1.5 py-0.5 text-[8px] font-bold uppercase tracking-wider ${
                              on ? 'bg-[#FBBF24]/20 text-[#FBBF24]' : 'bg-white/10 text-white/35'
                            }`}
                          >
                            {item.badge || `STEP ${idx + 1}`}
                          </span>
                        </span>
                        <span className={`mt-0.5 block text-[11px] ${on ? 'text-white/60' : 'text-white/40'}`}>
                          {item.desc}
                        </span>
                      </span>
                      <ArrowRight
                        className={`mt-2 h-3.5 w-3.5 shrink-0 transition ${
                          on ? 'text-[#FBBF24]' : 'text-transparent'
                        }`}
                      />
                    </button>
                  );
                })}
              </div>
            </div>
            ) : null}
          </div>

          {/* Panel: min-height keeps the column from resizing as tabs change. */}
          {on('features.panel') ? (
          <div className="lg:col-span-7 lg:col-start-6 lg:row-span-2 lg:row-start-1 lg:self-center">
            <div
              id="platform-panel"
              role="tabpanel"
              aria-labelledby={`platform-tab-${safeIndex}`}
              className="flex flex-col rounded-2xl border border-white/12 bg-white/[0.05] p-5 shadow-2xl backdrop-blur lg:min-h-[420px]"
            >
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-center gap-2">
                  <span className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-md bg-[#FBBF24]/15 text-[#FBBF24]">
                    <Check className="h-3.5 w-3.5" />
                  </span>
                  <p className="text-[10px] font-bold uppercase tracking-wider text-white/45">
                    {step.badge || `STEP ${safeIndex + 1}`} · {step.title}
                  </p>
                </div>
                <span className="shrink-0 rounded-full border border-white/12 px-2 py-0.5 text-[9px] font-bold tabular-nums tracking-wider text-white/35">
                  0{safeIndex + 1} / 0{total}
                </span>
              </div>

              <div key={safeIndex} className="animate-panel mt-3 flex flex-1 flex-col">
                <p className="text-sm leading-relaxed text-white/70">{detail}</p>

                <ul className="mt-3 flex flex-wrap gap-1.5">
                  {points.map((point) => (
                    <li
                      key={point}
                      className="inline-flex items-center gap-1 rounded-full border border-white/12 bg-white/[0.04] px-2.5 py-1 text-[10px] font-semibold text-white/60"
                    >
                      <Check className="h-2.5 w-2.5 text-emerald-300" />
                      {point}
                    </li>
                  ))}
                </ul>

                <div className="my-4 flex items-center gap-2">
                  <span className="h-px flex-1 bg-white/10" />
                  <span className="text-[9px] font-bold uppercase tracking-wider text-[#FBBF24]">
                    {safeIndex === 0
                      ? 'Your brief'
                      : safeIndex === 1
                        ? 'AI output'
                        : safeIndex === 2
                          ? 'Designs'
                          : 'Your inbox'}
                  </span>
                  <span className="h-px flex-1 bg-white/10" />
                </div>

                <div className="mt-auto">
                  {safeIndex === 0 && <BriefPanel category={activeCategory} />}
                  {safeIndex === 1 && <PagesPanel />}
                  {safeIndex === 2 && <DesignsPanel categories={categories} />}
                  {safeIndex === 3 && <InboxPanel />}
                </div>
              </div>
            </div>
          </div>
          ) : null}

          {/* Action sits under the steps on desktop, under the panel on phones. */}
          {on('features.actions') ? (
          <div className="flex flex-wrap items-center gap-x-5 gap-y-3 lg:col-span-5 lg:col-start-1 lg:row-start-2">
            {onStart ? (
              <button
                type="button"
                onClick={onStart}
                className="inline-flex items-center gap-1.5 rounded-full bg-gradient-to-r from-[#F59E0B] to-[#EE6330] px-5 py-2.5 text-xs font-bold text-white shadow-lg transition hover:opacity-95"
              >
                <Wand2 className="h-3.5 w-3.5" /> {startLabel}
              </button>
            ) : null}
            <a
              href="#designs"
              className="group inline-flex items-center gap-1.5 text-xs font-semibold text-white/55 transition hover:text-white"
            >
              See live websites
              <ArrowRight className="h-3.5 w-3.5 transition-transform group-hover:translate-x-0.5" />
            </a>
          </div>
          ) : null}
        </div>
      </div>
    </section>
  );
}
