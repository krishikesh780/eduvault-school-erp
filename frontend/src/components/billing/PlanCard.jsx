import React from 'react';
import { CheckCircle2, Minus } from 'lucide-react';
import { cardLines, planBadges, priceView, visibleLines } from '../../lib/planCard';

const TONE = {
  active: 'border-emerald-200 bg-emerald-50 text-emerald-600',
  draft: 'border-slate-200 bg-slate-50 text-slate-500',
  featured: 'bg-[#EE6330] text-white border-[#EE6330]',
  free: 'border-emerald-200 bg-emerald-50 text-emerald-600',
};

function Badge({ children, tone = 'draft', className = '' }) {
  return (
    <span
      className={`rounded-full border px-2 py-0.5 text-[9px] font-bold uppercase tracking-wider ${TONE[tone] || TONE.draft} ${className}`}
    >
      {children}
    </span>
  );
}

/**
 * The one plan card. Every surface passes the plan row from the API and a
 * variant; nothing here decides what a plan includes.
 *
 * `variant`:
 * - `public`  landing pricing (CTA slot via children/`cta`)
 * - `admin`   console Plans tab (actions slot, state badge)
 * - `preview` Edit Plan modal (draft + server card lines)
 * - `compact` upgrade dialog / client panel / /site row (truncates, never re-derives)
 */
export default function PlanCard({
  plan,
  variant = 'public',
  cta = null,
  actions = null,
  footer = null,
  maxLines = 0,
  className = '',
}) {
  const preview = variant === 'preview';
  const compact = variant === 'compact';
  const admin = variant === 'admin';
  const price = priceView(plan);
  const badges = planBadges(plan, variant === 'preview' ? 'admin' : variant);
  const { included, excluded } = cardLines(plan);
  const includedView = visibleLines(included, maxLines);
  const excludedView = visibleLines(excluded, maxLines ? Math.max(1, maxLines - includedView.lines.length) : 0);
  const hidden = includedView.hidden + excludedView.hidden;

  const shell =
    variant === 'public'
      ? `relative flex h-full w-full flex-col rounded-2xl border p-5 ${
          plan?.is_featured
            ? 'border-[#EE6330]/70 bg-gradient-to-b from-[#FFF7ED] to-white shadow-[0_16px_40px_-24px_rgba(238,99,48,0.55)]'
            : 'border-slate-200 bg-white shadow-sm'
        }`
      : variant === 'admin'
        ? 'flex h-full flex-col rounded-2xl border border-orange-100 bg-white p-5 shadow-sm'
        : preview
          ? 'rounded-xl border border-slate-200 bg-white p-3'
          : 'rounded-xl bg-white';

  const titleSize = compact ? 'text-[12px]' : preview ? 'text-[13px]' : 'text-sm';
  const priceSize = compact ? 'text-sm' : preview ? 'text-lg' : 'text-[30px]';
  const lineSize = compact ? 'text-[11px]' : preview ? 'text-[11px]' : 'text-[11.5px]';

  return (
    <div className={`${shell} ${className}`}>
      {variant === 'public' && plan?.is_featured ? (
        <span className="absolute -top-2.5 left-4 rounded-full bg-[#EE6330] px-2.5 py-0.5 text-[9px] font-bold uppercase tracking-wide text-white">
          Most popular
        </span>
      ) : null}

      <div className="flex items-start justify-between gap-2">
        <p className={`${titleSize} font-bold text-[#1D2B4F]`}>{plan?.name || 'Plan name'}</p>
        {compact ? (
          <span className="text-xs font-bold text-slate-700">{price.value}{price.unit}</span>
        ) : (
          <div className="flex flex-wrap items-center justify-end gap-1">
            {badges
              .filter((badge) => badge.id !== 'featured' || variant !== 'public')
              .map((badge) => (
                <Badge key={badge.id} tone={badge.tone}>
                  {badge.label}
                </Badge>
              ))}
          </div>
        )}
      </div>

      {!compact && (
        <>
          <div className={admin ? 'mt-3' : 'mt-2'} />
          <div className="mt-2 flex items-end gap-1">
            {price.prefix ? <span className="mb-0.5 text-base font-bold text-[#1D2B4F]">{price.prefix}</span> : null}
            <span className={`${priceSize} font-extrabold leading-none tracking-tight text-[#1D2B4F]`}>{price.value}</span>
            {price.unit ? <span className="mb-1 text-[10px] font-semibold text-slate-400">{price.unit}</span> : null}
            {admin && price.isCustom ? <span className="mb-1 text-[10px] font-medium text-slate-400">· quote</span> : null}
          </div>

          {plan?.description ? (
            <p className={`mt-2 text-[11px] leading-snug text-slate-500 ${variant === 'public' ? 'line-clamp-2 min-h-[28px]' : ''}`}>
              {plan.description}
            </p>
          ) : null}

          <div className="mt-3 h-px bg-slate-100" />
        </>
      )}

      <ul className={`${compact ? 'mt-1' : 'mt-3'} space-y-1.5 ${variant === 'public' ? 'flex-1' : ''}`}>
        {includedView.lines.map((line) => (
          <li key={`in-${line}`} className={`flex items-start gap-1.5 ${lineSize} ${variant === 'public' ? 'font-medium' : ''} leading-snug text-slate-700`}>
            <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-500" />
            <span>{line}</span>
          </li>
        ))}
        {excludedView.lines.map((line) => (
          <li key={`out-${line}`} className={`flex items-start gap-1.5 ${lineSize} leading-snug text-slate-400`}>
            <Minus className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-400" />
            <span className="line-through decoration-amber-300">{line}</span>
          </li>
        ))}
        {hidden > 0 ? (
          <li className={`pt-0.5 text-[10px] font-medium text-slate-400 ${compact ? '' : 'pl-5'}`}>
            +{hidden} more on the public card
          </li>
        ) : null}
      </ul>

      {footer}
      {actions ? <div className="mt-4 flex flex-wrap items-center gap-2">{actions}</div> : null}
      {cta ? <div className="mt-4">{cta}</div> : null}
    </div>
  );
}
