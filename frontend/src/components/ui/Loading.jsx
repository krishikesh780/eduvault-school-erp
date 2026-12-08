// Shared loading kit: skeletons for page/panel/table shapes, spinner for
// micro-states (buttons, chips, inline labels).
//
// Every component here is intentionally HOOK-FREE. Pages such as
// `PublicSchoolWebsitePage` return their loading branch *before* their later
// hooks run, so a loading component that used `useState`/`useEffect`/`useMemo`
// would change the hook count between renders and crash React. Keep these pure.
//
// Shapes are sized to match the real content they stand in for (row height,
// tile height, card ratio) so the swap from skeleton to data causes no layout
// jump — a jump is what makes a loader feel slow.

const PULSE = 'animate-pulse motion-reduce:animate-none';

/** Base skeleton block. `tone="dark"` is for dark surfaces; `as="span"` when it
 * has to live inside a `<p>` or other phrasing-only parent. */
export function Skeleton({ className = '', tone = 'light', style, as: Tag = 'div' }) {
  const bg = tone === 'dark' ? 'bg-white/15' : 'bg-slate-200/80';
  return (
    <Tag aria-hidden="true" style={style} className={`${PULSE} ${bg} rounded-md ${className}`} />
  );
}

/** One text line. Keep `h` close to the real line height. */
export function SkeletonLine({ w = 'w-full', h = 'h-3', tone = 'light', className = '', as = 'div' }) {
  return <Skeleton as={as} tone={tone} className={`${h} ${w} ${className}`} />;
}

/** A paragraph. Last line is short so it reads like wrapped copy. */
export function SkeletonText({ lines = 3, tone = 'light', className = '' }) {
  return (
    <div aria-hidden="true" className={`space-y-2 ${className}`}>
      {Array.from({ length: lines }).map((_, i) => (
        <SkeletonLine
          key={i}
          tone={tone}
          h="h-3"
          w={i === lines - 1 ? 'w-2/3' : i % 3 === 2 ? 'w-11/12' : 'w-full'}
        />
      ))}
    </div>
  );
}

const SPINNER_SIZE = {
  xs: 'h-2.5 w-2.5 border',
  sm: 'h-3 w-3 border',
  md: 'h-4 w-4 border-2',
  lg: 'h-6 w-6 border-2',
};

/** Compact spinner for buttons, chips and inline labels. */
export function Spinner({ size = 'sm', className = '', label }) {
  return (
    <span role="status" className="inline-flex items-center">
      <span
        className={`inline-block rounded-full border-current border-r-transparent animate-spin motion-reduce:animate-none ${SPINNER_SIZE[size] || SPINNER_SIZE.sm} ${className}`}
      />
      {label ? <span className="ml-1.5">{label}</span> : <span className="sr-only">Loading</span>}
    </span>
  );
}

/** Visible loading label for the few places a skeleton makes no sense. */
export function LoadingNote({ children = 'Loading…', className = '' }) {
  return (
    <span role="status" className={`inline-flex items-center gap-1.5 ${className}`}>
      <Spinner />
      <span>{children}</span>
    </span>
  );
}

/**
 * Rows for an EXISTING `<tbody>`. Renders a visually hidden status row first so
 * screen readers announce the wait, then plain skeleton rows.
 */
export function SkeletonTableRows({ rows = 5, cols = 6, height = 'h-4' }) {
  return (
    <>
      <tr>
        <td colSpan={cols} className="sr-only">
          Loading
        </td>
      </tr>
      {Array.from({ length: rows }).map((_, r) => (
        <tr key={r} aria-hidden="true" className="border-b border-slate-100 last:border-0">
          {Array.from({ length: cols }).map((__, c) => (
            <td key={c} className="px-4 py-3.5">
              <Skeleton
                className={`${height} rounded`}
                // First cell reads as a name, the last as an action: vary widths
                // so the placeholder looks like a table, not a barcode.
                style={{ width: c === 0 ? '62%' : c === cols - 1 ? '48%' : `${78 - c * 8}%` }}
              />
            </td>
          ))}
        </tr>
      ))}
    </>
  );
}

/** Whole-table placeholder for pages whose loader sits beside the table. */
export function SkeletonTable({ rows = 6, cols = 5, className = '' }) {
  return (
    <div
      role="status"
      aria-busy="true"
      className={`overflow-hidden rounded-xl border border-slate-200 bg-white ${className}`}
    >
      <span className="sr-only">Loading</span>
      <div aria-hidden="true" className="flex items-center gap-3 border-b border-slate-100 bg-slate-50/70 px-4 py-3">
        {Array.from({ length: Math.min(cols, 5) }).map((_, c) => (
          <Skeleton key={c} className="h-2.5 flex-1 rounded" />
        ))}
      </div>
      <div aria-hidden="true" className="divide-y divide-slate-100">
        {Array.from({ length: rows }).map((_, r) => (
          <div key={r} className="flex items-center gap-3 px-4 py-3.5">
            {Array.from({ length: Math.min(cols, 5) }).map((__, c) => (
              <Skeleton key={c} className="h-3.5 flex-1 rounded" />
            ))}
          </div>
        ))}
      </div>
    </div>
  );
}

/** Row list placeholder: avatar + two lines + a trailing chip. */
export function SkeletonList({ rows = 6, className = '' }) {
  return (
    <div role="status" aria-busy="true" className={className}>
      <span className="sr-only">Loading</span>
      <div aria-hidden="true" className="divide-y divide-slate-100">
        {Array.from({ length: rows }).map((_, i) => (
          <div key={i} className="flex items-center gap-3 px-4 py-3">
            <Skeleton className="h-9 w-9 shrink-0 rounded-full" />
            <div className="min-w-0 flex-1 space-y-2">
              <SkeletonLine w="w-2/5" h="h-3" />
              <SkeletonLine w="w-3/5" h="h-2.5" />
            </div>
            <Skeleton className="h-5 w-14 shrink-0 rounded-full" />
          </div>
        ))}
      </div>
    </div>
  );
}

/** Media cards for theme/design galleries (3:2 image + two lines). */
export function SkeletonCards({ count = 6, className = '' }) {
  return (
    <div role="status" aria-busy="true" className={className}>
      <span className="sr-only">Loading</span>
      <div aria-hidden="true" className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
        {Array.from({ length: count }).map((_, i) => (
          <div key={i} className="overflow-hidden rounded-2xl border border-slate-200 bg-white">
            <Skeleton className="aspect-[3/2] w-full rounded-none" />
            <div className="space-y-2 p-3">
              <SkeletonLine w="w-2/3" h="h-3.5" />
              <SkeletonLine w="w-1/3" h="h-2.5" />
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

/** Dashboard metric tiles. */
export function SkeletonKpi({ count = 4 }) {
  return (
    <div aria-hidden="true" className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
      {Array.from({ length: count }).map((_, i) => (
        <div key={i} className="rounded-2xl border border-slate-200 bg-white p-4">
          <div className="flex items-center justify-between">
            <SkeletonLine w="w-24" h="h-2.5" />
            <Skeleton className="h-7 w-7 rounded-lg" />
          </div>
          <SkeletonLine w="w-20" h="h-6" className="mt-3" />
          <SkeletonLine w="w-32" h="h-2.5" className="mt-2" />
        </div>
      ))}
    </div>
  );
}

/** Settings / side-panel block: title, a few rows, an action. */
export function SkeletonPanel({ lines = 4, className = '' }) {
  return (
    <div role="status" aria-busy="true" className={`rounded-2xl border border-slate-200 bg-white p-4 ${className}`}>
      <span className="sr-only">Loading</span>
      <div aria-hidden="true" className="space-y-3">
        <SkeletonLine w="w-40" h="h-3.5" />
        <SkeletonText lines={lines} />
        <SkeletonLine w="w-24" h="h-8" className="rounded-lg" />
      </div>
    </div>
  );
}

/** Brand splash for the app shell while the session resolves. */
function SplashSkeleton({ label }) {
  return (
    <div role="status" aria-busy="true" className="min-h-screen flex flex-col items-center justify-center gap-4 bg-white px-6">
      <span className="sr-only">Loading</span>
      <div aria-hidden="true" className="flex flex-col items-center gap-4">
        <Skeleton className="h-11 w-11 rounded-xl" />
        <SkeletonLine w="w-40" h="h-4" />
        {label ? (
          <span className="text-xs font-semibold tracking-wide text-slate-400">{label}</span>
        ) : (
          <SkeletonLine w="w-24" h="h-2.5" />
        )}
      </div>
    </div>
  );
}

function DashboardSkeleton() {
  return (
    <div role="status" aria-busy="true" className="p-4 sm:p-6 space-y-4">
      <span className="sr-only">Loading</span>
      <div aria-hidden="true" className="space-y-4">
        <Skeleton className="h-24 w-full rounded-2xl" />
        <SkeletonKpi count={4} />
        <div className="grid gap-3 lg:grid-cols-2">
          <SkeletonPanel lines={5} />
          <SkeletonPanel lines={5} />
        </div>
      </div>
    </div>
  );
}

function SiteSkeleton() {
  return (
    <div role="status" aria-busy="true" className="min-h-screen bg-white">
      <span className="sr-only">Loading</span>
      <div aria-hidden="true">
        <div className="flex items-center justify-between border-b border-slate-100 px-4 py-4 sm:px-8">
          <SkeletonLine w="w-32" h="h-4" />
          <div className="hidden gap-3 sm:flex">
            {Array.from({ length: 5 }).map((_, i) => (
              <SkeletonLine key={i} w="w-14" h="h-2.5" />
            ))}
          </div>
        </div>
        <div className="px-4 py-10 sm:px-8 sm:py-16">
          <div className="mx-auto max-w-3xl space-y-4 text-center">
            <SkeletonLine w="w-24" h="h-3" className="mx-auto" />
            <SkeletonLine w="w-4/5" h="h-8" className="mx-auto" />
            <SkeletonLine w="w-3/5" h="h-8" className="mx-auto" />
            <SkeletonLine w="w-2/3" h="h-3" className="mx-auto" />
            <div className="flex justify-center gap-2 pt-2">
              <Skeleton className="h-9 w-32 rounded-full" />
              <Skeleton className="h-9 w-28 rounded-full" />
            </div>
          </div>
        </div>
        <div className="mx-auto grid max-w-5xl gap-4 px-4 pb-12 sm:grid-cols-3 sm:px-8">
          {Array.from({ length: 3 }).map((_, i) => (
            <div key={i} className="rounded-2xl border border-slate-100 p-4">
              <Skeleton className="h-9 w-9 rounded-lg" />
              <SkeletonText lines={3} className="mt-3" />
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

function CardsSkeleton({ count = 6 }) {
  return (
    <div role="status" aria-busy="true" className="py-2">
      <span className="sr-only">Loading</span>
      <SkeletonCards count={count} />
    </div>
  );
}

/**
 * Full-page placeholder.
 * `variant`: dashboard | table | cards | panel | site | splash
 */
export function PageSkeleton({ variant = 'panel', className = '', label }) {
  if (variant === 'splash') return <SplashSkeleton label={label} />;
  if (variant === 'site') return <SiteSkeleton />;
  if (variant === 'dashboard') return <DashboardSkeleton />;
  if (variant === 'table') {
    return (
      <div role="status" aria-busy="true" className={`p-4 sm:p-6 ${className}`}>
        <span className="sr-only">Loading</span>
        <div aria-hidden="true" className="space-y-3">
          <SkeletonLine w="w-56" h="h-5" />
          <SkeletonTable rows={6} cols={5} />
        </div>
      </div>
    );
  }
  if (variant === 'cards') return <CardsSkeleton />;
  return (
    <div role="status" aria-busy="true" className={`p-4 sm:p-6 ${className}`}>
      <span className="sr-only">Loading</span>
      <div aria-hidden="true" className="space-y-3">
        <SkeletonLine w="w-48" h="h-5" />
        <SkeletonPanel lines={4} />
        <SkeletonPanel lines={3} />
      </div>
    </div>
  );
}
