import React from 'react';
import { ArrowRight, Mail, MapPin, Phone } from 'lucide-react';

// Nation-wise demo capture: dial codes + country names (add a row to support a market).
export const DIAL_OPTIONS = [
  { code: '+91', country: 'India' },
  { code: '+1', country: 'United States' },
  { code: '+1', country: 'Canada' },
  { code: '+44', country: 'United Kingdom' },
  { code: '+61', country: 'Australia' },
  { code: '+971', country: 'UAE' },
  { code: '+65', country: 'Singapore' },
  { code: '+27', country: 'South Africa' },
  { code: '+234', country: 'Nigeria' },
  { code: '+92', country: 'Pakistan' },
  { code: '+880', country: 'Bangladesh' },
  { code: '+94', country: 'Sri Lanka' },
  { code: '+977', country: 'Nepal' },
];

const fieldClass =
  'min-h-[44px] w-full rounded-xl border border-slate-300 px-3.5 text-sm text-[#1D2B4F] placeholder:text-slate-400 focus:border-[#F59E0B] focus:outline-none';

export default function ContactSection({
  copy = {},
  enquiry,
  setEnquiry,
  onSubmit,
  submitting = false,
  catalogItems = [],
  primaryEmail = '',
  telHref = '',
  blocks = {},
}) {
  const on = (key) => blocks[key] !== false;
  return (
    <section id="contact" className="scroll-mt-24 bg-white pb-14 pt-2 sm:pb-20 sm:pt-4">
      <div className="mx-auto max-w-6xl px-4 sm:px-6">
        <div className="overflow-hidden rounded-3xl border border-slate-200 bg-[#FCFCFD]">
          <div className="grid grid-cols-1 gap-0 lg:grid-cols-12">
            {on('contact.info') ? (
            <div className="bg-gradient-to-br from-[#1D2B4F] to-[#263B6B] p-5 text-white sm:p-7 lg:col-span-5">
              <p className="text-[10px] font-bold uppercase tracking-[0.18em] text-[#FBBF24] sm:text-[11px]">
                {copy.eyebrow || 'Talk to us'}
              </p>
              <h2 className="mt-2 text-[22px] font-bold leading-tight sm:text-[28px]">
                {copy.heading || 'Launch your website.'}
              </h2>
              <p className="mt-2 text-[12px] leading-relaxed text-white/55 sm:text-[13px]">
                {copy.modal_side_desc}
              </p>

              <div className="mt-5 space-y-2.5">
                {copy.phone ? (
                  <a
                    href={telHref || `tel:${String(copy.phone).replace(/[^+\d]/g, '')}`}
                    className="flex min-h-[44px] items-center gap-2.5 rounded-xl border border-white/15 bg-white/[0.06] px-3 text-sm font-semibold text-white transition hover:bg-white/10"
                  >
                    <Phone className="h-4 w-4 shrink-0 text-[#FBBF24]" />
                    {copy.phone}
                  </a>
                ) : null}
                {primaryEmail ? (
                  <a
                    href={`mailto:${primaryEmail}`}
                    className="flex min-h-[44px] items-center gap-2.5 rounded-xl border border-white/15 bg-white/[0.06] px-3 text-[12px] font-medium text-white/85 transition hover:bg-white/10"
                  >
                    <Mail className="h-4 w-4 shrink-0 text-[#FBBF24]" />
                    <span className="truncate">{primaryEmail}</span>
                  </a>
                ) : null}
                {copy.address ? (
                  <p className="flex items-start gap-2.5 px-1 text-[11px] leading-relaxed text-white/55">
                    <MapPin className="mt-0.5 h-4 w-4 shrink-0 text-[#FBBF24]" />
                    {copy.address}
                  </p>
                ) : null}
              </div>
            </div>
            ) : null}

            {on('contact.form') ? (
            <div className={`p-5 sm:p-7 ${on('contact.info') ? 'lg:col-span-7' : 'lg:col-span-12'}`}>
              <h3 className="text-[15px] font-bold text-[#1D2B4F] sm:text-base">
                {copy.form_title || 'Book a Free Demo'}
              </h3>
              <form onSubmit={onSubmit} className="mt-4 space-y-2.5">
                <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                  <input
                    type="text"
                    autoComplete="name"
                    placeholder="Your Name*"
                    aria-label="Your name"
                    value={enquiry.name}
                    onChange={(e) => setEnquiry({ ...enquiry, name: e.target.value })}
                    className={fieldClass}
                  />
                  <input
                    type="text"
                    autoComplete="organization"
                    placeholder="Business name*"
                    aria-label="Business name"
                    value={enquiry.school}
                    onChange={(e) => setEnquiry({ ...enquiry, school: e.target.value })}
                    className={fieldClass}
                  />
                </div>

                <select
                  value={enquiry.category}
                  onChange={(e) => setEnquiry({ ...enquiry, category: e.target.value })}
                  aria-label="Business category"
                  className={`${fieldClass} bg-white`}
                >
                  <option value="">Business category</option>
                  {catalogItems.map((c) => (
                    <option key={c.key} value={c.key}>
                      {c.label}
                    </option>
                  ))}
                </select>

                {enquiry.planLabel ? (
                  <div className="flex items-center justify-between gap-2 rounded-xl border border-[#F59E0B]/40 bg-[#FFF7ED] px-3 py-2">
                    <span className="min-w-0 truncate text-xs text-[#1D2B4F]">
                      Plan: <strong>{enquiry.planLabel}</strong>
                    </span>
                    <button
                      type="button"
                      onClick={() => setEnquiry({ ...enquiry, plan: '', planLabel: '' })}
                      className="shrink-0 text-[11px] font-semibold text-[#EE6330] hover:underline"
                    >
                      Change
                    </button>
                  </div>
                ) : null}

                <div className="grid grid-cols-[84px_1fr] gap-2.5">
                  <select
                    value={enquiry.dial}
                    onChange={(e) => {
                      const opt = DIAL_OPTIONS.find((d) => d.code === e.target.value);
                      setEnquiry({
                        ...enquiry,
                        dial: e.target.value,
                        country: opt?.country || enquiry.country,
                      });
                    }}
                    aria-label="Country dial code"
                    className={`${fieldClass} bg-white px-2`}
                  >
                    {DIAL_OPTIONS.map((d) => (
                      <option key={`${d.code}-${d.country}`} value={d.code}>
                        {d.code}
                      </option>
                    ))}
                  </select>
                  <input
                    type="tel"
                    inputMode="numeric"
                    autoComplete="tel"
                    placeholder="Contact number*"
                    aria-label="Contact number"
                    value={enquiry.phone}
                    onChange={(e) => setEnquiry({ ...enquiry, phone: e.target.value })}
                    className={fieldClass}
                  />
                </div>

                <input
                  type="email"
                  autoComplete="email"
                  placeholder="Email"
                  aria-label="Email"
                  value={enquiry.email}
                  onChange={(e) => setEnquiry({ ...enquiry, email: e.target.value })}
                  className={fieldClass}
                />

                <button
                  type="submit"
                  disabled={submitting}
                  className="inline-flex min-h-[46px] w-full items-center justify-center gap-2 rounded-full bg-gradient-to-r from-[#F59E0B] to-[#EE6330] px-5 text-sm font-semibold text-white shadow-sm transition hover:opacity-95 disabled:opacity-60"
                >
                  {submitting ? 'Submitting...' : 'Submit'}
                  <ArrowRight className="h-4 w-4" />
                </button>
                <p className="text-center text-[10px] leading-snug text-slate-400">
                  We use your details only to reply about your website.
                </p>
              </form>
            </div>
            ) : null}
          </div>
        </div>
      </div>
    </section>
  );
}
