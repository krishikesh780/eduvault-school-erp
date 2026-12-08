import React from 'react';
import { CheckCircle2, Lock, Plug, ShieldCheck } from 'lucide-react';
import SectionHead from './SectionHead';

/**
 * Trust + integrations in one band: the two questions a buyer asks right after
 * "what does it do" — "is my data safe" and "does it fit my stack".
 */
export default function TrustSection({ trust = {}, integrations = {} }) {
  const trustItems = (trust.items || []).filter((item) => item?.title);
  // "Custom domain" duplicates the "Your own domain + SSL" guarantee beside it.
  const integrationItems = (integrations.items || []).filter(
    (item) => item?.name && !/domain|ssl/i.test(item.name)
  );
  if (!trustItems.length && !integrationItems.length) return null;

  return (
    <section id="trust" className="scroll-mt-24 border-y border-slate-100 bg-[#FCFCFD] py-14 sm:py-20">
      <div className="mx-auto max-w-7xl px-4 sm:px-6">
        <SectionHead eyebrow={trust.eyebrow} heading={trust.heading} subtitle={trust.subtitle} />

        <div className="mt-7 grid grid-cols-1 gap-4 sm:mt-9 lg:grid-cols-2">
          <div className="rounded-2xl border border-slate-200 bg-white p-4 sm:p-5">
            <div className="flex items-center gap-2">
              <span className="inline-flex h-8 w-8 items-center justify-center rounded-xl bg-[#ECFDF5] text-emerald-600">
                <ShieldCheck className="h-4 w-4" />
              </span>
              <p className="text-[13px] font-bold text-[#1D2B4F]">Platform guarantees</p>
            </div>
            <dl className="mt-3 grid grid-cols-1 gap-2.5 min-[420px]:grid-cols-2">
              {trustItems.map((item) => (
                <div key={item.title} className="rounded-xl border border-slate-100 bg-[#FCFCFD] p-3">
                  <dt className="flex items-center gap-1.5 text-[12px] font-bold text-[#1D2B4F]">
                    <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-emerald-500" />
                    {item.title}
                  </dt>
                  <dd className="mt-1 text-[11px] leading-relaxed text-slate-500">{item.desc}</dd>
                </div>
              ))}
            </dl>
          </div>

          <div className="rounded-2xl bg-[#1D2B4F] p-4 text-white sm:p-5">
            <div className="flex items-center gap-2">
              <span className="inline-flex h-8 w-8 items-center justify-center rounded-xl bg-white/10 text-[#FBBF24]">
                <Plug className="h-4 w-4" />
              </span>
              <div className="min-w-0">
                <p className="text-[13px] font-bold">{integrations.heading || 'No rip and replace.'}</p>
                <p className="truncate text-[10px] text-white/50">{integrations.eyebrow}</p>
              </div>
            </div>
            <ul className="mt-3 grid grid-cols-1 gap-1.5 min-[420px]:grid-cols-2">
              {integrationItems.map((item) => (
                <li key={item.name} className="rounded-lg border border-white/10 bg-white/[0.04] px-2.5 py-2">
                  <p className="text-[11px] font-bold text-white/85">{item.name}</p>
                  <p className="mt-0.5 text-[10px] leading-snug text-white/45">{item.desc}</p>
                </li>
              ))}
            </ul>
            {integrations.subtitle ? (
              <p className="mt-3 flex items-start gap-1.5 text-[10px] leading-snug text-white/40">
                <Lock className="mt-0.5 h-3 w-3 shrink-0" />
                {integrations.subtitle}
              </p>
            ) : null}
          </div>
        </div>
      </div>
    </section>
  );
}
