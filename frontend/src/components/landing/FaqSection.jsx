import React from 'react';
import { Mail, Plus } from 'lucide-react';
import SectionHead from './SectionHead';

export default function FaqSection({ copy = {}, openIndex = 0, onToggle, email = '', blocks = {} }) {
  const on = (key) => blocks[key] !== false;
  const items = (copy.items || []).filter((item) => item?.question);
  if (!items.length) return null;

  return (
    <section id="faq" className="scroll-mt-24 border-y border-orange-100/70 bg-[#FFFDF9] py-14 sm:py-20">
      <div className="mx-auto max-w-3xl px-4 sm:px-6">
        {on('faq.heading') ? (
          <SectionHead
            eyebrow={copy.eyebrow}
            heading={copy.heading}
            subtitle={copy.subtitle}
            align="center"
          />
        ) : null}

        {on('faq.items') ? (
        <div className="mt-6 space-y-2.5 sm:mt-8">
          {items.map((faq, idx) => {
            const open = openIndex === idx;
            return (
              <div
                key={`${faq.question}-${idx}`}
                className={`overflow-hidden rounded-2xl border bg-white transition ${
                  open ? 'border-[#EE6330] shadow-sm' : 'border-slate-200 hover:border-orange-200'
                }`}
              >
                <button
                  type="button"
                  onClick={() => onToggle?.(open ? -1 : idx)}
                  aria-expanded={open}
                  className="flex w-full items-start justify-between gap-3 px-4 py-3.5 text-left sm:px-5 sm:py-4"
                >
                  <span className="text-[13px] font-bold leading-snug text-[#1D2B4F] sm:text-sm">
                    {faq.question}
                  </span>
                  <span
                    className={`mt-0.5 inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full transition ${
                      open ? 'rotate-45 bg-[#EE6330] text-white' : 'bg-[#FFF7ED] text-[#EE6330]'
                    }`}
                  >
                    <Plus className="h-3.5 w-3.5" />
                  </span>
                </button>
                {open ? (
                  <p className="px-4 pb-4 text-[12px] leading-relaxed text-slate-600 sm:px-5 sm:text-[13px]">
                    {faq.answer}
                  </p>
                ) : null}
              </div>
            );
          })}
        </div>
        ) : null}

        {on('faq.cta') ? (
        <div className="mt-6 flex flex-col gap-3 rounded-2xl border border-orange-200/70 bg-gradient-to-r from-[#FFF7ED] to-[#FFEDD5] p-4 sm:flex-row sm:items-center sm:justify-between sm:p-5">
          <div>
            <p className="text-[13px] font-bold text-[#1D2B4F]">Still have a question?</p>
            <p className="mt-0.5 text-[11px] text-slate-600">We reply within one working day.</p>
          </div>
          {email ? (
            <a
              href={`mailto:${email}`}
              className="inline-flex min-h-[42px] items-center justify-center gap-1.5 rounded-xl border border-orange-200 bg-white px-4 text-xs font-semibold text-[#EE6330] transition hover:bg-[#FFF7ED]"
            >
              <Mail className="h-3.5 w-3.5" /> Email us
            </a>
          ) : null}
        </div>
        ) : null}
      </div>
    </section>
  );
}
