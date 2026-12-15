import React from 'react';
import SectionHead from './SectionHead';
import PlanCard from '../billing/PlanCard';
import { priceView } from '../../lib/planCard';

/**
 * Plans come from `/public/plans` (the same rows the product enforces), so the
 * page can never advertise a limit the backend does not apply.
 *
 * Phones: a snap carousel — four stacked plans would be 2000 px of scrolling
 * before the FAQ. `sm` and up: a grid.
 */
export default function PricingSection({ copy = {}, plans = [], onFree, onChoose, blocks = {} }) {
  const on = (key) => blocks[key] !== false;
  if (!plans.length) return null;

  return (
    <section id="pricing" className="scroll-mt-24 bg-white py-14 sm:py-20">
      <div className="mx-auto max-w-6xl px-4 sm:px-6">
        {on('pricing.heading') ? (
          <SectionHead
            eyebrow={copy.eyebrow}
            heading={copy.heading}
            subtitle={copy.subtitle}
            align="center"
          />
        ) : null}

        {on('pricing.plans') ? (
        <div
          className={`no-scrollbar -mx-4 mt-6 flex snap-x snap-mandatory items-stretch gap-3 overflow-x-auto px-4 pb-2 sm:mx-0 sm:grid sm:snap-none sm:grid-cols-2 sm:gap-4 sm:overflow-visible sm:px-0 ${
            plans.length > 3 ? 'xl:grid-cols-4' : 'md:grid-cols-3'
          }`}
        >
          {plans.map((plan) => {
            const featured = Boolean(plan.is_featured);
            const isFreePlan = plan.code === 'free' || priceView(plan).isFree;
            return (
              <div key={plan.id} className="w-[86%] shrink-0 snap-start sm:w-auto">
                <PlanCard
                  plan={plan}
                  variant="public"
                  cta={
                    <button
                      type="button"
                      onClick={() => (isFreePlan ? onFree?.() : onChoose?.(plan))}
                      className={`inline-flex min-h-[44px] w-full items-center justify-center rounded-xl px-4 text-xs font-bold transition ${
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
                  }
                />
              </div>
            );
          })}
        </div>
        ) : null}

        {on('pricing.note') && copy.note ? (
          <p className="mt-4 text-center text-[10px] font-medium text-slate-400 sm:text-[11px]">{copy.note}</p>
        ) : null}
      </div>
    </section>
  );
}
