/**
 * Shared section header for the public SaaS landing page.
 *
 * Mobile first: every section headline is one column and left aligned by
 * default, because at 360–430 px a centred three-line headline reads worse than
 * a compact left-aligned block. `align="center"` is opt-in for the few sections
 * that need it on larger screens only.
 */
export default function SectionHead({
  eyebrow,
  heading,
  subtitle,
  align = 'left',
  tone = 'light',
  action = null,
  className = '',
  headingClass = '',
}) {
  if (!heading) return null;
  const centered = align === 'center';
  const dark = tone === 'dark';
  return (
    <div
      className={`${centered ? 'text-center' : ''} ${
        centered ? 'mx-auto max-w-2xl' : 'max-w-3xl'
      } ${className}`}
    >
      {eyebrow ? (
        <p
          className={`text-[10px] font-bold uppercase tracking-[0.18em] sm:text-[11px] ${
            dark ? 'text-[#FBBF24]' : 'text-[#EE6330]'
          }`}
        >
          {eyebrow}
        </p>
      ) : null}
      <h2
        className={`mt-2 text-[26px] font-bold leading-[1.15] tracking-tight sm:text-[32px] lg:text-[36px] ${
          dark ? 'text-white' : 'text-[#1D2B4F]'
        } ${headingClass}`}
      >
        {heading}
      </h2>
      {subtitle ? (
        <p
          className={`mt-2.5 text-[13px] leading-relaxed sm:text-sm ${
            dark ? 'text-white/55' : 'text-slate-600'
          }`}
        >
          {subtitle}
        </p>
      ) : null}
      {action ? <div className={`mt-4 ${centered ? 'flex justify-center' : ''}`}>{action}</div> : null}
    </div>
  );
}
