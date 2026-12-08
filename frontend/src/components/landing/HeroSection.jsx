import React from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, Globe, Inbox, Sparkles, Wand2 } from 'lucide-react';
import HeroOneClickDemo from '../HeroOneClickDemo';

// Fills the middle band of the hero's left column on desktop. Each row is a
// promise the product actually keeps — no invented numbers.
const HIGHLIGHTS = [
  {
    icon: Wand2,
    title: 'Nine pages written for you',
    desc: 'Drafted from one brief.',
  },
  {
    icon: Globe,
    title: 'Your own domain with SSL',
    desc: 'Your domain, or a free subdomain.',
  },
  {
    icon: Inbox,
    title: 'Every enquiry in one inbox',
    desc: 'Source and status included.',
  },
];

/**
 * Hero: the promise on the left, the one-click build console on the right.
 * On phones the console comes second and keeps its own height, so the first
 * screen still lands on the headline and the primary action.
 */
export default function HeroSection({
  home = {},
  categories = [],
  activeIndex = 0,
  onSelectCategory,
  previewHref = '',
  trustStats = [],
}) {
  return (
    <section id="top" className="relative overflow-hidden bg-white">
      <div className="pointer-events-none absolute -right-24 -top-24 h-72 w-72 rounded-full bg-[#FFF7ED] blur-3xl sm:h-96 sm:w-96" />
      <div className="relative mx-auto max-w-7xl px-4 pb-8 pt-7 sm:px-6 sm:pb-12 sm:pt-10 lg:pt-12">
        <div className="grid grid-cols-1 items-stretch gap-9 lg:grid-cols-12 lg:gap-10">
          {/* Height-matched to the console: the eyebrow starts exactly on the
              console's top edge and the stats card closes on its bottom edge,
              so neither column shows a dead band at the top or bottom. */}
          <div className="relative z-10 flex flex-col gap-6 lg:col-span-5 lg:max-w-lg lg:self-stretch">
            <div className="space-y-4 sm:space-y-5">
              <span className="inline-flex w-fit items-center gap-1.5 rounded-full border border-[#FED7AA] bg-[#FFF7ED] px-3 py-1 text-[10px] font-bold uppercase tracking-wider text-[#D9480F] sm:text-[11px]">
                <Sparkles className="h-3.5 w-3.5" />
                {home.eyebrow || 'AI website builder for every business'}
              </span>

              <h1 className="text-[32px] font-bold leading-[1.08] tracking-tight text-[#1D2B4F] min-[380px]:text-[34px] sm:text-[44px] sm:leading-[1.06] xl:text-[48px]">
                <span className="block">{home.headline_prefix}</span>
                {home.headline_highlight ? (
                  <span className="block bg-gradient-to-r from-[#F59E0B] via-[#EE6330] to-[#D9480F] bg-clip-text text-transparent">
                    {home.headline_highlight}
                  </span>
                ) : null}
                {home.headline_suffix ? <span className="block">{home.headline_suffix}</span> : null}
              </h1>

              <p className="max-w-[26rem] text-[13px] leading-relaxed text-slate-600 sm:text-[15px]">
                {home.subtitle}
              </p>

              <div className="flex flex-col gap-2.5 pt-1 sm:flex-row sm:items-center sm:gap-4">
                <Link
                  to="/login?mode=register&plan=free"
                  className="inline-flex min-h-[46px] items-center justify-center gap-2 rounded-full bg-gradient-to-r from-[#F59E0B] to-[#EE6330] px-6 text-sm font-semibold text-white shadow-sm transition hover:opacity-95"
                >
                  {home.primary_cta || 'Start free'}
                  <ArrowRight className="h-4 w-4" />
                </Link>
                <a
                  href="#designs"
                  className="group inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-full border border-slate-200 px-5 text-sm font-semibold text-[#1D2B4F] transition hover:border-[#EE6330] hover:text-[#EE6330] sm:border-0 sm:px-0"
                  title="Browse website designs"
                >
                  {home.secondary_cta || 'See designs'}
                  <ArrowRight className="h-4 w-4 transition-transform group-hover:translate-x-0.5" />
                </a>
              </div>
            </div>

            {/* Desktop filler: the column is height-matched to the console, so
                this panel occupies the middle band instead of leaving a dead
                gap between the CTAs and the numbers. Each row is a claim the
                product actually delivers (no invented metrics). */}
            <div className="hidden lg:flex lg:flex-1 lg:items-center">
              <ul className="w-full space-y-2.5 rounded-2xl border border-slate-200 bg-white/70 p-3.5">
                {HIGHLIGHTS.map(({ icon: Icon, title, desc }) => (
                  <li key={title} className="flex items-start gap-2.5">
                    <span className="mt-px inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-[#FFF7ED] text-[#EE6330]">
                      <Icon className="h-3.5 w-3.5" />
                    </span>
                    <span className="min-w-0">
                      <span className="block text-[12px] font-semibold leading-tight text-[#1D2B4F]">
                        {title}
                      </span>
                      <span className="mt-0.5 block text-[11px] leading-snug text-slate-500">{desc}</span>
                    </span>
                  </li>
                ))}
              </ul>
            </div>

            {/* Desktop only: the numbers close the left column on the console's
                bottom edge instead of floating as a second strip below. */}
            {trustStats.length ? (
              <div className="hidden divide-x divide-slate-200 rounded-xl border border-slate-200 bg-[#FCFCFD] py-3.5 lg:mt-auto lg:grid lg:grid-cols-3">
                {trustStats.map((stat) => (
                  <div key={`${stat.value}-${stat.label}`} className="px-3 text-center">
                    <p className="text-xl font-bold tracking-tight text-[#1D2B4F]">{stat.value}</p>
                    <p className="mt-0.5 text-[10px] font-semibold uppercase leading-tight tracking-wider text-slate-500">
                      {stat.label}
                    </p>
                  </div>
                ))}
              </div>
            ) : null}
          </div>

          <div className="lg:col-span-7">
            <HeroOneClickDemo
              categories={categories}
              copy={home.one_click}
              activeIndex={activeIndex}
              onSelectCategory={onSelectCategory}
              previewHref={previewHref}
            />
          </div>
        </div>

        {trustStats.length ? (
          <div className="mt-9 grid grid-cols-3 divide-x divide-slate-200 rounded-2xl border border-slate-200 bg-[#FCFCFD] py-3.5 sm:mt-12 sm:py-4 lg:hidden">
            {trustStats.map((stat) => (
              <div key={`${stat.value}-${stat.label}`} className="px-2 text-center sm:px-5">
                <p className="text-base font-bold tracking-tight text-[#1D2B4F] sm:text-2xl">{stat.value}</p>
                <p className="mt-0.5 text-[9px] font-semibold uppercase leading-tight tracking-wider text-slate-500 sm:text-[11px]">
                  {stat.label}
                </p>
              </div>
            ))}
          </div>
        ) : null}
      </div>
    </section>
  );
}
