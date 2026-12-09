import React from 'react';
import { CheckCircle2, Minus } from 'lucide-react';
import SectionHead from './SectionHead';

function priceLabel(plan) {
  if (plan.custom_price) return { value: 'Custom', unit: '' };
  const price = Number(plan.price || 0);
  if (price === 0) return { value: 'Free', unit: 'forever' };
  return { value: price.toLocaleString('en-IN'), unit: `/${plan.billing_cycle_label?.toLowerCase() || 'month'}`, rupee: true };
}

/**
 * Plans come from `/public/plans` (the same rows the product enforces), so the
 * page can never advertise a limit the backend does not apply.
 *
 * Phones: a snap carousel — four stacked plans would be 2000 px of scrolling
 * before the FAQ. `sm` and up: a grid.
 */
export default function PricingSection({ copy = {}, plans = [], onFree, onChoose }) {
  if (!plans.length) return null;

  return (
    <section id="pricing" className="scroll-mt-24 bg-white py-14 sm:py-20">
      <div className="mx-auto max-w-6xl px-4 sm:px-6">
        <SectionHead
          eyebrow={copy.eyebrow}
          heading={copy.heading}
          subtitle={copy.subtitle}
          align="center"
        />

        <div
          className={`no-scrollbar -mx-4 mt-6 flex snap-x snap-mandatory items-stretch gap-3 overflow-x-auto px-4 pb-2 sm:mx-0 sm:grid sm:snap-none sm:grid-cols-2 sm:gap-4 sm:overflow-visible sm:px-0 ${
            plans.length > 3 ? 'xl:grid-cols-4' : 'md:grid-cols-3'
          }`}
        >
          {plans.map((plan) => {
            const featured = Boolean(plan.is_featured);
            const isFreePlan = plan.code === 'free';
            const norm = (line) =>
              String(line || '')
                .toLowerCase()
                .replace(/[^a-z0-9]+/g, ' ')
                .trim();
            const excluded = Array.isArray(plan.not_included) ? plan.not_included : [];
            const excludedKeys = new Set(excluded.map(norm));
            // Manual bullets are optional marketing highlights; the checklist the
            // backend actually enforces is `enforced_lines` (from the same limits
            // that return 402). Never print a highlight twice or a line that is
            // also listed as not included.
            const highlights = [];
            const highlightKeys = new Set();
            for (const line of Array.isArray(plan.features) ? plan.features : []) {
              const key = norm(line);
              if (!key || highlightKeys.has(key) || excludedKeys.has(key)) continue;
              highlightKeys.add(key);
              highlights.push(line);
            }
            const enforced = (Array.isArray(plan.enforced_lines) ? plan.enforced_lines : []).filter(
              (line) => {
                const key = norm(line);
                if (!key || highlightKeys.has(key) || excludedKeys.has(key)) return false;
                highlightKeys.add(key);
                return true;
              },
            );
            const price = priceLabel(plan);
            return (
              <div
                key={plan.id}
                className={`relative flex w-[86%] shrink-0 snap-start flex-col rounded-2xl border p-5 sm:w-auto ${
                  featured
                    ? 'border-[#EE6330]/70 bg-gradient-to-b from-[#FFF7ED] to-white shadow-[0_16px_40px_-24px_rgba(238,99,48,0.55)]'
                    : 'border-slate-200 bg-white shadow-sm'
                }`}
              >
                {featured ? (
                  <span className="absolute -top-2.5 left-4 rounded-full bg-[#EE6330] px-2.5 py-0.5 text-[9px] font-bold uppercase tracking-wide text-white">
                    Most popular
                  </span>
                ) : null}

                <div className="flex items-center justify-between gap-2">
                  <p className="text-[13px] font-bold text-[#1D2B4F]">{plan.name}</p>
                  {isFreePlan ? (
                    <span className="rounded-full border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-[9px] font-bold uppercase tracking-wider text-emerald-600">
                      No card
                    </span>
                  ) : null}
                </div>

                <div className="mt-2 flex items-end gap-1">
                  {price.rupee ? (
                    <span className="mb-0.5 text-base font-bold text-[#1D2B4F]">₹</span>
                  ) : null}
                  <span className="text-[30px] font-extrabold leading-none tracking-tight text-[#1D2B4F]">
                    {price.value}
                  </span>
                  {price.unit ? (
                    <span className="mb-1 text-[10px] font-semibold text-slate-400">{price.unit}</span>
                  ) : null}
                </div>

                <p className="mt-2 line-clamp-2 min-h-[28px] text-[11px] leading-snug text-slate-500">
                  {plan.description}
                </p>

                <div className="mt-3 h-px bg-slate-100" />

                <ul className="mt-3 flex-1 space-y-2">
                  {highlights.map((line) => (
                    <li
                      key={`in-${plan.id}-${line}`}
                      className="flex items-start gap-2 text-[11.5px] font-medium leading-snug text-slate-700"
                    >
                      <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-500" />
                      {line}
                    </li>
                  ))}
                  {enforced.map((line) => (
                    <li
                      key={`en-${plan.id}-${line}`}
                      className="flex items-start gap-2 text-[11.5px] leading-snug text-slate-500"
                    >
                      <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-400" />
                      {line}
                    </li>
                  ))}
                  {excluded.map((line) => (
                    <li key={`out-${plan.id}-${line}`} className="flex items-start gap-2 text-[11.5px] leading-snug text-slate-400">
                      <Minus className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-400" />
                      <span className="line-through decoration-amber-300">{line}</span>
                    </li>
                  ))}
                </ul>

                <button
                  type="button"
                  onClick={() => (isFreePlan ? onFree?.() : onChoose?.(plan))}
                  className={`mt-4 inline-flex min-h-[44px] w-full items-center justify-center rounded-xl px-4 text-xs font-bold transition ${
                    featured
                      ? 'bg-[#EE6330] text-white hover:bg-[#d9582a]'
                      : 'border border-slate-300 text-[#1D2B4F] hover:border-[#EE6330] hover:text-[#EE6330]'
                  }`}
                >
                  {isFreePlan
                    ? 'Start free'
                    : plan.custom_price
                      ? copy.cta_custom_label || 'Talk to us'
                      : copy.cta_label || 'Book a demo'}
                </button>
              </div>
            );
          })}
        </div>

        {copy.note ? (
          <p className="mt-4 text-center text-[10px] font-medium text-slate-400 sm:text-[11px]">{copy.note}</p>
        ) : null}
      </div>
    </section>
  );
}
