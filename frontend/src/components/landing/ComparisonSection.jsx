import React from 'react';
import { Check, Minus } from 'lucide-react';
import SectionHead from './SectionHead';

/**
 * Comparison. Competitors are described generically (DIY builder, freelancer or
 * agency) on purpose: the section compares project shapes, not brands.
 *
 * Phones: one card per criterion with the three options stacked inside, because
 * a six-column table is unreadable at 360 px. `md` and up: a real table.
 */
export default function ComparisonSection({ copy = {} }) {
  const rows = (copy.rows || []).filter((row) => row?.label);
  const columns = copy.columns || {};
  if (!rows.length) return null;

  const options = [
    { key: 'smartweb', label: columns.smartweb || 'SmartWeb', own: true },
    { key: 'diy', label: columns.diy || 'DIY builder', own: false },
    { key: 'agency', label: columns.agency || 'Freelancer / agency', own: false },
  ];

  return (
    <section id="compare" className="scroll-mt-24 bg-white py-14 sm:py-20">
      <div className="mx-auto max-w-6xl px-4 sm:px-6">
        <SectionHead
          eyebrow={copy.eyebrow}
          heading={copy.heading}
          subtitle={copy.subtitle}
          align="center"
        />

        {/* Phones + small tablets */}
        <div className="mt-6 space-y-2.5 md:hidden">
          {rows.map((row) => (
            <div key={row.label} className="rounded-2xl border border-slate-200 bg-white p-3.5">
              <p className="text-[11px] font-bold uppercase tracking-wider text-slate-400">{row.label}</p>
              <dl className="mt-2 space-y-1.5">
                {options.map((opt) => (
                  <div
                    key={opt.key}
                    className={`flex items-start gap-2 rounded-lg px-2 py-1.5 ${
                      opt.own ? 'bg-[#FFF7ED]' : ''
                    }`}
                  >
                    {opt.own ? (
                      <Check className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-500" />
                    ) : (
                      <Minus className="mt-0.5 h-3.5 w-3.5 shrink-0 text-slate-300" />
                    )}
                    <dt
                      className={`w-[38%] shrink-0 text-[11px] font-semibold ${
                        opt.own ? 'text-[#1D2B4F]' : 'text-slate-500'
                      }`}
                    >
                      {opt.label}
                    </dt>
                    <dd
                      className={`min-w-0 flex-1 text-[11px] leading-snug ${
                        opt.own ? 'font-semibold text-[#1D2B4F]' : 'text-slate-500'
                      }`}
                    >
                      {row[opt.key]}
                    </dd>
                  </div>
                ))}
              </dl>
            </div>
          ))}
        </div>

        {/* Desktop table */}
        <div className="mt-8 hidden overflow-hidden rounded-2xl border border-slate-200 md:block">
          <table className="w-full border-collapse text-left text-[13px]">
            <thead>
              <tr className="bg-[#FCFCFD]">
                <th scope="col" className="w-[28%] px-4 py-3 text-[11px] font-bold uppercase tracking-wider text-slate-400">
                  What matters
                </th>
                {options.map((opt) => (
                  <th
                    key={opt.key}
                    scope="col"
                    className={`px-4 py-3 text-[11px] font-bold uppercase tracking-wider ${
                      opt.own ? 'bg-[#FFF7ED] text-[#D9480F]' : 'text-slate-400'
                    }`}
                  >
                    {opt.label}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <tr key={row.label} className="border-t border-slate-100">
                  <th scope="row" className="px-4 py-3 text-[12px] font-semibold text-[#1D2B4F]">
                    {row.label}
                  </th>
                  {options.map((opt) => (
                    <td
                      key={opt.key}
                      className={`px-4 py-3 text-[12px] ${
                        opt.own ? 'bg-[#FFFBF5] font-semibold text-[#1D2B4F]' : 'text-slate-500'
                      }`}
                    >
                      {row[opt.key]}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </section>
  );
}
