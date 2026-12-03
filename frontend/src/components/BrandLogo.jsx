import { useId } from 'react';

/**
 * SmartWeb platform logomark — single source of truth for the brand icon.
 *
 * Geometry: an amber → orange rounded tile (brand #FBBF24 → #EE6330) holding a
 * white geometric "S" drawn with round caps. The "S" is a monogram, not an
 * industry icon, so the exact same logo signs in schools, coaching centres,
 * universities, agencies, real estate, pharmacies, labs, tax firms, gyms and
 * clinics — no graduation-cap or stethoscope baggage.
 *
 * Variants
 *   gradient (default) — full-colour tile, use on white / light UI
 *   navy               — deep navy tile with amber S, use on photo / light-tint UI
 *   mono               — flat currentColor, use inside badges or single-colour print
 *
 * Static production assets live in `public/brand/` and `public/favicon.svg`.
 */
export function BrandMark({ className = 'w-9 h-9', variant = 'gradient' }) {
  const uid = useId().replace(/[:]/g, '');
  const tileId = `swTile-${uid}`;
  const glossId = `swGloss-${uid}`;
  const radius = variant === 'mono' ? 14 : 16;

  return (
    <span className={`inline-flex shrink-0 ${className}`} aria-hidden="true">
      <svg viewBox="0 0 56 56" className="w-full h-full" role="presentation">
        {variant === 'gradient' && (
          <>
            <defs>
              <linearGradient id={tileId} x1="0" y1="0" x2="1" y2="1">
                <stop offset="0%" stopColor="#F59E0B" />
                <stop offset="50%" stopColor="#EE6330" />
                <stop offset="100%" stopColor="#D9480F" />
              </linearGradient>
              <linearGradient id={glossId} x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="#FFFFFF" stopOpacity="0.26" />
                <stop offset="100%" stopColor="#FFFFFF" stopOpacity="0" />
              </linearGradient>
            </defs>
            <rect width="56" height="56" rx={radius} fill={`url(#${tileId})`} />
            <path d="M0 0h56v28H0z" fill={`url(#${glossId})`} />
          </>
        )}
        {variant === 'navy' && <rect width="56" height="56" rx={radius} fill="#1D2B4F" />}
        <path
          d="M38 18.6C38 14.2 33.6 11.6 28 11.6C22.4 11.6 18 14.2 18 18.6C18 22.3 21.4 24.1 28 25.2C34.6 26.3 38 28.1 38 32.4C38 36.8 33.6 39.4 28 39.4C22.4 39.4 18 36.8 18 32.4"
          fill="none"
          stroke={variant === 'navy' ? '#FBBF24' : variant === 'mono' ? 'currentColor' : '#FFFFFF'}
          strokeWidth="5.2"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
    </span>
  );
}

const SIZES = {
  xs: { box: 'w-7 h-7', title: 'text-[15px]', tag: 'text-[9px]' },
  sm: { box: 'w-8 h-8', title: 'text-[16px]', tag: 'text-[9px]' },
  md: { box: 'w-9 h-9 sm:w-10 sm:h-10', title: 'text-[17px] sm:text-[19px]', tag: 'text-[10px]' },
  lg: { box: 'w-12 h-12', title: 'text-2xl', tag: 'text-[11px]' },
};

/**
 * Full lockup: mark + wordmark (+ optional tagline). The wordmark stays live
 * text so Super Admin brand renames flow through automatically.
 */
export default function BrandLogo({
  name,
  tagline,
  size = 'md',
  tone = 'dark',
  variant = 'gradient',
  onClick,
  as = 'a',
  href = '#top',
  className = '',
}) {
  const s = SIZES[size] || SIZES.md;
  const Tag = as;
  const titleColor = tone === 'light' ? 'text-white' : 'text-[#1D2B4F]';
  const tagColor = tone === 'light' ? 'text-[#FBBF24]' : 'text-[#EE6330]';

  return (
    <Tag
      {...(as === 'a' ? { href } : {})}
      onClick={onClick}
      className={`flex items-center gap-2 sm:gap-2.5 shrink-0 ${className}`}
    >
      <BrandMark className={s.box} variant={variant} />
      <span className="whitespace-nowrap">
        <span className={`font-bold ${s.title} tracking-tight ${titleColor} block leading-none`}>
          {name}
        </span>
        {tagline && (
          <span className={`${s.tag} font-semibold ${tagColor} block mt-0.5`}>{tagline}</span>
        )}
      </span>
    </Tag>
  );
}
