import React from 'react';
import { Quote, Star, Users } from 'lucide-react';
import { resolveMediaUrl } from '../../api/client';
import { onMediaError } from '../../lib/mediaFallback';

// "About + Leader message" block shared by every category theme.
// Category-neutral: principal, director, founder, head doctor, lead coach, partner.
export default function LeaderMessage({
  brand = 'Your Institution',
  heading,
  about,
  leader = {},
  team = [],
  image,
  primary = '#0f766e',
  accent = '#f59e0b',
  ink = '#0f172a',
  surface = '#ffffff',
  radius = '18px',
  quoteLabel = 'Message from our leader',
  nodes = {},
  photoProps = {},
}) {
  const name = String(leader.name || '').trim();
  const role = String(leader.designation || '').trim();
  const experience = String(leader.experience || '').trim();
  const message = String(leader.message || '').trim();
  const shortQuote = String(leader.quote || '').trim();
  const photo = leader.photo_url ? resolveMediaUrl(leader.photo_url) : image;
  const members = Array.isArray(team) ? team.filter((m) => m && m.name) : [];
  // Inline-editable variants (Visual Editor); plain strings on the open web.
  const nameView = nodes.name ?? name;
  const roleView = nodes.role ?? role;
  const experienceView = nodes.experience ?? experience;
  const messageView = nodes.message ?? (message ? `“${message}”` : '');
  const quoteView = nodes.quote ?? shortQuote;
  const photoUrlView = nodes.photoUrl ?? photo;

  return (
    <div className="grid lg:grid-cols-2 gap-8 items-center">
      <div>
        <h2 className="text-2xl sm:text-3xl font-black" style={{ color: ink }}>
          {heading || `About ${brand}`}
        </h2>
        <p className="mt-3 text-sm leading-relaxed opacity-70">{about}</p>

        {messageView && (
          <div className="mt-5 p-4 border-l-4" style={{ borderColor: accent, background: `${primary}08`, borderRadius: radius }}>
            <div className="flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-widest" style={{ color: primary }}>
              <Quote className="w-3.5 h-3.5" /> {quoteLabel}
            </div>
            <p className="mt-2 text-sm italic leading-relaxed opacity-80">{nodes.message !== undefined ? <>“{nodes.message}”</> : messageView}</p>
            {quoteView && <p className="mt-2 text-[11px] font-semibold" style={{ color: ink }}>{quoteView}</p>}
          </div>
        )}

        {(nameView || roleView || experienceView) && (
          <div className="mt-4 flex items-center gap-3">
            {photoUrlView ? (
              <img
                src={photoUrlView}
                {...photoProps}
                onError={onMediaError('leader')}
                alt={name || 'Leader'}
                loading="lazy"
                className="w-12 h-12 rounded-full object-cover ring-2"
                style={{ borderColor: accent, background: `${primary}10` }}
              />
            ) : (
              <span
                className="w-12 h-12 rounded-full flex items-center justify-center text-white text-sm font-black"
                style={{ background: primary }}
              >
                {(name || brand).slice(0, 1).toUpperCase()}
              </span>
            )}
            <div className="min-w-0">
              {nameView && <div className="text-sm font-black truncate" style={{ color: ink }}>{nameView}</div>}
              {roleView && <div className="text-[11px] font-semibold" style={{ color: primary }}>{roleView}</div>}
            </div>
          </div>
        )}
      </div>

      <div>
        <div className="relative overflow-hidden" style={{ borderRadius: radius }}>
          {photoUrlView ? (
            <img
              src={photoUrlView}
              {...photoProps}
              onError={onMediaError('leader_hero')}
              alt={name || `${brand} leadership`}
              loading="lazy"
              className="w-full h-[300px] sm:h-[360px] object-cover"
            />
          ) : (
            <div
              {...photoProps}
              className="w-full h-[300px] sm:h-[360px] flex items-center justify-center"
              style={{ background: `linear-gradient(135deg, ${primary}, ${accent})` }}
            >
              <Users className="w-16 h-16 text-white/60" />
            </div>
          )}
          {experienceView && (
            <span
              className="absolute bottom-3 left-3 inline-flex items-center gap-1.5 px-3 py-1.5 text-[11px] font-bold shadow-lg"
              style={{ background: '#fff', color: primary, borderRadius: radius }}
            >
              <Star className="w-3 h-3" style={{ color: accent, fill: accent }} /> {experienceView}
            </span>
          )}
        </div>

        {members.length > 0 && (
          <div className="mt-3 grid grid-cols-3 gap-2">
            {members.slice(0, 3).map((m, i) => (
              <div key={`${m.name}-${i}`} className="p-2.5 border text-center" style={{ borderRadius: radius, borderColor: `${primary}22` }}>
                {m.photo_url ? (
                  <img
                    src={resolveMediaUrl(m.photo_url)}
                    alt={m.name}
                    loading="lazy"
                    className="w-10 h-10 mx-auto rounded-full object-cover"
                  />
                ) : (
                  <span
                    className="w-10 h-10 mx-auto rounded-full flex items-center justify-center text-white text-xs font-black"
                    style={{ background: primary }}
                  >
                    {String(m.name).slice(0, 1).toUpperCase()}
                  </span>
                )}
                <div className="mt-1.5 text-[11px] font-bold truncate" style={{ color: ink }}>{m.name}</div>
                {m.role && <div className="text-[10px] opacity-60 truncate">{m.role}</div>}
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
