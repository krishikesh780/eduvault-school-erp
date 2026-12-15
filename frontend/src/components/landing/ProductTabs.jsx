import React, { useState } from 'react';
import {
  BadgeCheck,
  CalendarCheck,
  Check,
  CheckCircle2,
  FileText,
  Inbox,
  LayoutTemplate,
  PenLine,
  Phone,
  Receipt,
  Users,
} from 'lucide-react';
import SectionHead from './SectionHead';

const TAB_ICONS = { inbox: Inbox, website: LayoutTemplate, billing: Receipt, team: Users };

const INBOX_ROWS = [
  { icon: Inbox, title: 'Website enquiry', meta: 'Contact form · just now', tone: 'emerald' },
  { icon: Phone, title: 'Call-back request', meta: 'Phone field · 12 min ago', tone: 'amber' },
  { icon: CalendarCheck, title: 'Demo booking', meta: 'Services page · 1 hr ago', tone: 'sky' },
];

const PAGE_ROWS = ['Home', 'About', 'Services', 'Pricing', 'Gallery', 'Contact'];

// Neutral labels only: the module shape, no invented invoice numbers or amounts.
const BILLING_ROWS = [
  { title: 'Invoice', meta: 'Generated from an enquiry' },
  { title: 'Receipt', meta: 'Numbered, downloadable' },
  { title: 'Dues', meta: 'Tracked per customer' },
];

const TEAM_ROWS = [
  { name: 'Account owner', role: 'Full access' },
  { name: 'Front desk', role: 'Enquiries' },
  { name: 'Accountant', role: 'Billing' },
];

function PanelVisual({ tabKey }) {
  if (tabKey === 'inbox') {
    return (
      <div className="space-y-2">
        {INBOX_ROWS.map(({ icon: Icon, title, meta, tone }) => (
          <div
            key={title}
            className="flex items-center gap-2.5 rounded-lg border border-white/10 bg-white/[0.04] px-3 py-2.5"
          >
            <span
              className={`inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md ${
                tone === 'emerald'
                  ? 'bg-emerald-400/15 text-emerald-300'
                  : tone === 'amber'
                    ? 'bg-amber-400/15 text-amber-300'
                    : 'bg-sky-400/15 text-sky-300'
              }`}
            >
              <Icon className="h-3.5 w-3.5" />
            </span>
            <span className="min-w-0 flex-1">
              <span className="block truncate text-[11px] font-semibold text-white/85">{title}</span>
              <span className="block truncate text-[10px] text-white/40">{meta}</span>
            </span>
            <span className="shrink-0 rounded-full bg-white/10 px-1.5 py-0.5 text-[8px] font-bold uppercase tracking-wider text-white/50">
              New
            </span>
          </div>
        ))}
      </div>
    );
  }

  if (tabKey === 'website') {
    return (
      <div className="grid grid-cols-2 gap-2">
        {PAGE_ROWS.map((page, idx) => (
          <div
            key={page}
            className={`flex items-center gap-2 rounded-lg border px-2.5 py-2 ${
              idx === 0
                ? 'border-[#FBBF24]/40 bg-[#FBBF24]/10'
                : 'border-white/10 bg-white/[0.04]'
            }`}
          >
            <PenLine className={`h-3 w-3 shrink-0 ${idx === 0 ? 'text-[#FBBF24]' : 'text-white/35'}`} />
            <span className="min-w-0 flex-1 truncate text-[11px] font-semibold text-white/75">{page}</span>
            {idx === 0 ? <span className="h-1.5 w-1.5 rounded-full bg-[#FBBF24]" /> : null}
          </div>
        ))}
        <p className="col-span-2 mt-1 text-[10px] text-white/35">
          Edits publish to the live site immediately.
        </p>
      </div>
    );
  }

  if (tabKey === 'billing') {
    return (
      <div className="space-y-2">
        {BILLING_ROWS.map((row) => (
          <div
            key={row.title}
            className="flex items-center gap-2.5 rounded-lg border border-white/10 bg-white/[0.04] px-3 py-2.5"
          >
            <FileText className="h-3.5 w-3.5 shrink-0 text-white/35" />
            <span className="min-w-0 flex-1">
              <span className="block truncate text-[11px] font-semibold text-white/85">{row.title}</span>
              <span className="block truncate text-[10px] text-white/40">{row.meta}</span>
            </span>
            <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-emerald-400/70" />
          </div>
        ))}
        <p className="pt-1 text-[10px] text-white/35">
          Payments, invoices and receipts live behind the same login.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-2">
      {TEAM_ROWS.map((row) => (
        <div
          key={row.name}
          className="flex items-center gap-2.5 rounded-lg border border-white/10 bg-white/[0.04] px-3 py-2.5"
        >
          <span className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-white/10 text-[9px] font-bold text-white/70">
            {row.name.split(' ').map((w) => w[0]).join('').slice(0, 2).toUpperCase()}
          </span>
          <span className="min-w-0 flex-1 truncate text-[11px] font-semibold text-white/85">{row.name}</span>
          <span className="shrink-0 rounded-full border border-white/15 px-2 py-0.5 text-[9px] font-semibold text-white/55">
            {row.role}
          </span>
        </div>
      ))}
      <p className="pt-1 text-[10px] text-white/35">
        Permissions are checked on the server for every request.
      </p>
    </div>
  );
}

export default function ProductTabs({ copy = {}, blocks = {} }) {
  const on = (key) => blocks[key] !== false;
  const tabs = (copy.tabs || []).filter((tab) => tab?.label);
  const [active, setActive] = useState(0);
  if (!tabs.length) return null;
  const safe = Math.min(active, tabs.length - 1);
  const tab = tabs[safe];

  return (
    <section id="product" className="scroll-mt-24 bg-white py-14 sm:py-20">
      <div className="mx-auto max-w-7xl px-4 sm:px-6">
        {on('product.heading') ? (
          <SectionHead eyebrow={copy.eyebrow} heading={copy.heading} subtitle={copy.subtitle} />
        ) : null}

        {on('product.tabs') ? (
        <div className="no-scrollbar -mx-4 mt-5 flex gap-2 overflow-x-auto px-4 pb-1 sm:mx-0 sm:mt-7 sm:px-0">
          {tabs.map((item, idx) => {
            const Icon = TAB_ICONS[item.key] || LayoutTemplate;
            const on = idx === safe;
            return (
              <button
                key={`${item.label}-${idx}`}
                type="button"
                onClick={() => setActive(idx)}
                aria-pressed={on}
                className={`inline-flex min-h-[42px] shrink-0 items-center gap-1.5 rounded-full border px-3.5 text-[12px] font-bold transition ${
                  on
                    ? 'border-transparent bg-[#1D2B4F] text-white shadow-sm'
                    : 'border-slate-200 bg-white text-slate-600 hover:border-[#EE6330] hover:text-[#EE6330]'
                }`}
              >
                <Icon className="h-3.5 w-3.5" />
                {item.label}
              </button>
            );
          })}
        </div>
        ) : null}

        <div className="mt-3 overflow-hidden rounded-3xl bg-[#0B1226] text-white sm:mt-4">
          <div className="grid grid-cols-1 gap-5 p-4 sm:p-6 lg:grid-cols-2 lg:items-center lg:gap-8 lg:p-8">
            {on('product.detail') ? (
            <div key={safe} className="animate-panel">
              <div className="flex items-center gap-1.5">
                <BadgeCheck className="h-3.5 w-3.5 text-[#FBBF24]" />
                <span className="text-[9px] font-bold uppercase tracking-[0.16em] text-[#FBBF24]">
                  {tab.label}
                </span>
              </div>
              <h3 className="mt-2 text-[19px] font-bold leading-tight sm:text-[24px]">{tab.title}</h3>
              <p className="mt-2 text-[12px] leading-relaxed text-white/55 sm:text-[13px]">{tab.desc}</p>
              <ul className="mt-4 space-y-1.5">
                {(tab.points || []).map((point) => (
                  <li key={point} className="flex items-start gap-2 text-[12px] font-medium text-white/70">
                    <Check className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-300" />
                    {point}
                  </li>
                ))}
              </ul>
            </div>
            ) : null}

            {on('product.visual') ? (
            <div className="rounded-2xl border border-white/10 bg-white/[0.03] p-3 sm:p-4">
              <div className="mb-2.5 flex items-center gap-1.5">
                <span className="h-1.5 w-1.5 rounded-full bg-[#EE6330]" />
                <span className="h-1.5 w-1.5 rounded-full bg-[#FBBF24]" />
                <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" />
                <span className="ml-1.5 text-[9px] font-semibold uppercase tracking-wider text-white/35">
                  SmartWeb dashboard
                </span>
              </div>
              <PanelVisual tabKey={tab.key} />
            </div>
            ) : null}
          </div>

          {on('product.footer') ? (
          <div className="flex items-center gap-2 border-t border-white/10 px-4 py-2.5 sm:px-6">
            <CheckCircle2 className="h-3 w-3 text-emerald-400" />
            <p className="truncate text-[10px] font-semibold text-white/40">
              Same login as the website — no second tool to learn.
            </p>
          </div>
          ) : null}
        </div>
      </div>
    </section>
  );
}
