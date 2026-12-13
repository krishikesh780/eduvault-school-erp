import React, { useMemo } from 'react';
import { Star } from 'lucide-react';
import { resolveMediaUrl } from '../../api/client';
import useSiteInlineEdit from './useSiteInlineEdit';

const NUM = [1, 2, 3, 4, 5];

function Stars({ value = 5, size = 'w-3.5 h-3.5', color = '#f59e0b' }) {
  return (
    <div className="flex gap-0.5">
      {NUM.map((n) => (
        <Star
          key={n}
          className={size}
          style={{ color, fill: n <= value ? color : 'transparent', stroke: color }}
        />
      ))}
    </div>
  );
}

// Public reviews section shared by every category theme. Read-only: reviews are
// added / approved from the client dashboard (Website → Customer reviews), so no
// write-a-review form is rendered on the public index page.
export default function ReviewsSection({
  slug,
  reviews = [],
  summary,
  reviewLabel = 'Customers',
  heading,
  subheading,
  primary = '#0f766e',
  accent = '#f59e0b',
  ink = '#0f172a',
  radius = '18px',
  isSample = false,
  max = 6,
  controls = {},
}) {
  const { ed, et, coll } = useSiteInlineEdit({ theme_controls: controls });
  const list = useMemo(
    () => (Array.isArray(reviews) ? reviews.filter((r) => r && (r.message || r.quote)).map((r) => ({ ...r, message: r.message || r.quote })) : []),
    [reviews]
  );
  // Theme templates own their sample reviews, so rows are add / remove / reorder
  // ready. On a live site reviews are approved in the dashboard and the API is
  // the only writer, so the section stays read-only there.
  const reviewsCol = isSample
    ? coll({ group: 'reviews', path: 'reviews', defaults: list })
    : { rows: list, attrs: {}, tools: () => null, addTile: () => null, canAdd: false };
  const avg = summary?.average || (list.length ? (list.reduce((s, r) => s + (Number(r.rating) || 5), 0) / list.length).toFixed(1) : 0);
  const count = summary?.count ?? list.length;
  const visible = isSample
    ? reviewsCol.rows.filter((_row, i) => !reviewsCol.isRowHidden?.(i)).slice(0, max)
    : list.slice(0, max);

  return (
    <section id="reviews" className="px-5 sm:px-10 py-14">
      <div className="max-w-6xl mx-auto">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <h2 className="text-2xl sm:text-3xl font-black" style={{ color: ink }}>
              {et(controls, 'reviews_title', heading || `What ${reviewLabel} say`)}
            </h2>
            <p className="mt-2 text-sm opacity-65">
              {et(controls, 'reviews_sub', subheading || `Genuine feedback from our ${String(reviewLabel).toLowerCase()}.`)}
            </p>
            {count > 0 && (
              <div className="mt-3 flex items-center gap-2">
                <Stars value={Math.round(Number(avg) || 5)} color={accent} />
                <span className="text-xs font-bold" style={{ color: ink }}>{et(controls, 'reviews_avg', `${avg} / 5`)}</span>
                <span className="text-xs opacity-60">· {et(controls, 'reviews_count', `${count} review${count === 1 ? '' : 's'}`)}</span>
              </div>
            )}
          </div>
        </div>

      {visible.length > 0 || reviewsCol.canAdd ? (
        <div {...reviewsCol.attrs} className="mt-6 grid md:grid-cols-3 gap-4">
            {visible.map((r, i) => (
              <article key={r.id || i} className="relative group p-5 border flex flex-col" style={{ borderRadius: radius, borderColor: `${primary}1f`, background: '#fff' }}>
                {reviewsCol.tools(i)}
                <Stars value={Number(r.rating) || 5} color={accent} />
                <p className="mt-3 text-[12px] leading-relaxed opacity-75 flex-1">“{ed(`reviews.${i}.message`, r.message, 'longtext')}”</p>
                <div className="mt-4 flex items-center gap-2">
                  {r.photo_url ? (
                    <img src={resolveMediaUrl(r.photo_url)} alt={r.name} className="w-8 h-8 rounded-full object-cover" />
                  ) : (
                    <span className="w-8 h-8 rounded-full flex items-center justify-center text-white text-[11px] font-black" style={{ background: primary }}>
                      {String(r.name || 'C').slice(0, 1).toUpperCase()}
                    </span>
                  )}
                  <div className="min-w-0">
                    <div className="text-[11px] font-bold truncate" style={{ color: ink }}>{ed(`reviews.${i}.name`, r.name)}</div>
                    {r.role && <div className="text-[10px] opacity-60 truncate">{ed(`reviews.${i}.role`, r.role)}</div>}
                  </div>
                </div>
              </article>
            ))}
            {reviewsCol.addTile()}
          </div>
      ) : (
          <p className="mt-6 text-sm opacity-60">{et(controls, 'reviews_empty', 'No reviews yet.')}</p>
      )}
      </div>
    </section>
  );
}
