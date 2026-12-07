import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { ChevronLeft, ChevronRight, Play, X } from 'lucide-react';
import { resolveMediaUrl } from '../api/client';
import useSiteInlineEdit from './themes/useSiteInlineEdit';

// Shared photo + video gallery used by EVERY public theme.
// Photos: every uploaded campus photo. Videos: embedded YouTube / Facebook / Instagram.

function providerLabel(provider) {
  if (provider === 'youtube') return 'YouTube';
  if (provider === 'facebook') return 'Facebook';
  if (provider === 'instagram') return 'Instagram';
  return 'Video';
}

function providerTint(provider) {
  if (provider === 'youtube') return '#ef4444';
  if (provider === 'facebook') return '#1877f2';
  if (provider === 'instagram') return '#c13584';
  return '#475569';
}

// Autoplay only inside the play modal (never on the grid) so themes stay light.
function embedSrc(video, autoplay) {
  const base = String(video?.embed_url || '');
  if (!base) return '';
  if (!autoplay) return base;
  const sep = base.includes('?') ? '&' : '?';
  return `${base}${sep}autoplay=1`;
}

// Instagram/Reels are portrait; YouTube/Facebook are 16:9.
function isPortrait(video) {
  return video?.provider === 'instagram';
}

export default function GalleryShowcase({
  photos = [],
  videos = [],
  pal,
  accent,
  brand = 'Our School',
  heading = 'Photo Gallery',
  videoHeading = 'Video Gallery',
  className = '',
  radius = 0,
  dark = false,
  controls = {},
  photoLimit = 50,
}) {
  const { editMode, et, photoGallery, photoAdd } = useSiteInlineEdit({ theme_controls: controls });
  const photoAttrs = photoGallery(photos, { path: 'photos', label: 'Gallery photos', cap: photoLimit }).attrs;
  const primary = pal?.s600 || '#0f172a';
  const deep = pal?.s700 || primary;
  const soft = pal?.s50 || '#f8fafc';
  const gold = accent || pal?.s400 || '#f59e0b';

  const photoList = useMemo(
    () =>
      (Array.isArray(photos) ? photos : [])
        .map((p) => ({
          url: resolveMediaUrl(p.url || ''),
          caption: p.caption || '',
        }))
        .filter((p) => p.url),
    [photos]
  );

  const videoList = useMemo(
    () =>
      (Array.isArray(videos) ? videos : []).filter((v) => v && v.embed_url),
    [videos]
  );

  const [lightbox, setLightbox] = useState(-1);
  const [playing, setPlaying] = useState(-1);

  const closeLightbox = useCallback(() => setLightbox(-1), []);
  const closeVideo = useCallback(() => setPlaying(-1), []);

  useEffect(() => {
    if (lightbox < 0 && playing < 0) return undefined;
    const onKey = (e) => {
      if (e.key === 'Escape') {
        setLightbox(-1);
        setPlaying(-1);
      }
      if (lightbox >= 0 && photoList.length > 1) {
        if (e.key === 'ArrowRight') setLightbox((i) => (i + 1) % photoList.length);
        if (e.key === 'ArrowLeft') setLightbox((i) => (i - 1 + photoList.length) % photoList.length);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [lightbox, playing, photoList.length]);

  if (!photoList.length && !videoList.length) {
    // Empty gallery: keep the editable list in the DOM so the editor can still
    // add the first photo (WordPress-style "+" tile).
    return editMode ? <div {...photoAttrs} className="hidden" aria-hidden="true" /> : null;
  }

  return (
    <div className={`space-y-8 ${className}`} {...photoAttrs}>
      {photoList.length > 0 && (
        <section id="photo-gallery">
          <div className="flex items-end justify-between gap-3 mb-3">
            <div>
              <h2 className="text-xl sm:text-2xl font-black" style={{ color: dark ? '#fff' : primary }}>
                {et(controls, 'gallery_photos_title', heading)}
              </h2>
              <div className="mt-1 h-1 w-14" style={{ backgroundColor: gold }} />
            </div>
            <span className="text-[10px] font-bold uppercase tracking-widest opacity-60">
              {et(controls, 'gallery_photos_count', `${photoList.length} photo${photoList.length > 1 ? 's' : ''}`)}
            </span>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-2.5">
            {photoList.map((p, i) => (
              <button
                key={`${p.url}-${i}`}
                type="button"
                onClick={() => setLightbox(i)}
                className="group relative overflow-hidden block w-full aspect-[4/3] bg-neutral-100"
                style={{ borderRadius: radius }}
              >
                <img
                  src={p.url}
                  alt={p.caption || `${brand} photo ${i + 1}`}
                  loading="lazy"
                  className="w-full h-full object-cover transition duration-500 group-hover:scale-105"
                />
                {p.caption && (
                  <span className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/70 to-transparent px-2 py-1.5 text-[10px] font-semibold text-white text-left opacity-0 group-hover:opacity-100 transition">
                    {p.caption}
                  </span>
                )}
              </button>
            ))}
            {editMode && photoList.length < Math.max(1, Number(photoLimit) || 50) && (
              <label
                className="flex aspect-[4/3] w-full cursor-pointer flex-col items-center justify-center gap-1 border-2 border-dashed border-[#EE6330]/50 bg-orange-50/40 text-[#c2461c] hover:bg-orange-50"
                style={{ borderRadius: radius }}
                title={`Add photos (${photoList.length}/${photoLimit})`}
              >
                <span className="text-2xl font-light leading-none">+</span>
                <span className="text-[10px] font-bold">Add photo</span>
                <span className="text-[9px] opacity-70">{photoList.length}/{photoLimit}</span>
                <input
                  type="file"
                  accept="image/*"
                  multiple
                  className="hidden"
                  onChange={(e) => {
                    photoAdd('photos', e.target.files);
                    e.target.value = '';
                  }}
                />
              </label>
            )}
          </div>
        </section>
      )}

      {videoList.length > 0 && (
        <section id="video-gallery">
          <div className="flex items-end justify-between gap-3 mb-3">
            <div>
              <h2 className="text-xl sm:text-2xl font-black" style={{ color: dark ? '#fff' : primary }}>
                {et(controls, 'gallery_videos_title', videoHeading)}
              </h2>
              <div className="mt-1 h-1 w-14" style={{ backgroundColor: gold }} />
            </div>
            <span className="text-[10px] font-bold uppercase tracking-widest opacity-60">
              {et(controls, 'gallery_videos_count', `${videoList.length} video${videoList.length > 1 ? 's' : ''}`)}
            </span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
            {videoList.map((v, i) => (
              <button
                key={`${v.url}-${i}`}
                type="button"
                onClick={() => setPlaying(i)}
                className="group relative overflow-hidden text-left bg-neutral-900"
                style={{ borderRadius: radius }}
              >
                <div className="relative aspect-video w-full flex items-center justify-center overflow-hidden">
                  <div
                    className="absolute inset-0"
                    style={{ background: `linear-gradient(135deg, ${providerTint(v.provider)}, #111827)` }}
                  />
                  {(v.thumb_url || photoList[0]?.url) && (
                    <img
                      src={v.thumb_url || photoList[0]?.url}
                      alt={v.title || 'Video'}
                      loading="lazy"
                      onError={(e) => {
                        e.currentTarget.style.display = 'none';
                      }}
                      className="relative w-full h-full object-cover opacity-90 transition duration-500 group-hover:scale-105 group-hover:opacity-100"
                    />
                  )}
                </div>

                <span className="absolute top-2 left-2 px-2 py-0.5 rounded text-[9px] font-black uppercase tracking-wide text-white" style={{ backgroundColor: providerTint(v.provider) }}>
                  {providerLabel(v.provider)}
                </span>

                <span className="absolute inset-0 flex items-center justify-center">
                  <span className="w-12 h-12 rounded-full bg-white/90 text-neutral-900 flex items-center justify-center shadow-lg transition group-hover:scale-110">
                    <Play className="w-5 h-5 ml-0.5" fill="currentColor" />
                  </span>
                </span>

                {v.title && (
                  <span className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/80 to-transparent px-2.5 py-2 text-[11px] font-bold text-white line-clamp-2">
                    {v.title}
                  </span>
                )}
              </button>
            ))}
          </div>
          <p className="mt-2 text-[10px] opacity-60" style={{ color: dark ? '#cbd5e1' : undefined }}>
            {et(controls, 'gallery_videos_hint', 'Tap any card to play it here, or open it on YouTube, Facebook or Instagram.')}
          </p>
        </section>
      )}

      {/* ── Photo lightbox ── */}
      {lightbox >= 0 && photoList[lightbox] && (
        <div className="fixed inset-0 z-[95] bg-black/90 flex items-center justify-center p-3" onClick={closeLightbox}>
          <button
            type="button"
            onClick={closeLightbox}
            className="absolute top-4 right-4 p-2 rounded-full bg-white/15 text-white hover:bg-white/30"
            aria-label="Close"
          >
            <X className="w-5 h-5" />
          </button>

          {photoList.length > 1 && (
            <>
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  setLightbox((i) => (i - 1 + photoList.length) % photoList.length);
                }}
                className="absolute left-3 p-2 rounded-full bg-white/15 text-white hover:bg-white/30"
                aria-label="Previous"
              >
                <ChevronLeft className="w-6 h-6" />
              </button>
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  setLightbox((i) => (i + 1) % photoList.length);
                }}
                className="absolute right-3 p-2 rounded-full bg-white/15 text-white hover:bg-white/30"
                aria-label="Next"
              >
                <ChevronRight className="w-6 h-6" />
              </button>
            </>
          )}

          <figure className="max-w-5xl w-full" onClick={(e) => e.stopPropagation()}>
            <img
              src={photoList[lightbox].url}
              alt={photoList[lightbox].caption || 'Gallery photo'}
              className="max-h-[78vh] w-full object-contain"
            />
            <figcaption className="mt-3 text-center text-xs font-semibold text-white/80">
              {photoList[lightbox].caption || `${brand} · ${lightbox + 1} / ${photoList.length}`}
            </figcaption>
          </figure>
        </div>
      )}

      {/* ── Video modal ── */}
      {playing >= 0 && videoList[playing] && (
        <div className="fixed inset-0 z-[95] bg-black/90 flex items-center justify-center p-3" onClick={closeVideo}>
          <button
            type="button"
            onClick={closeVideo}
            className="absolute top-4 right-4 p-2 rounded-full bg-white/15 text-white hover:bg-white/30"
            aria-label="Close"
          >
            <X className="w-5 h-5" />
          </button>
          <div className="w-full max-w-4xl" onClick={(e) => e.stopPropagation()}>
            <div
              className={`relative w-full bg-black overflow-hidden ${isPortrait(videoList[playing]) ? 'mx-auto max-w-sm pt-[177%]' : 'pt-[56.25%]'}`}
              style={{ borderRadius: radius }}
            >
              <iframe
                title={videoList[playing].title || 'School video'}
                src={embedSrc(videoList[playing], true)}
                className="absolute inset-0 w-full h-full"
                allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share"
                allowFullScreen
                scrolling="no"
                frameBorder="0"
                referrerPolicy="strict-origin-when-cross-origin"
              />
            </div>
            <div className="mt-3 flex items-center justify-between gap-3 text-white/85">
              <span className="text-xs font-bold truncate">{videoList[playing].title || providerLabel(videoList[playing].provider)}</span>
              <a
                href={videoList[playing].url}
                target="_blank"
                rel="noreferrer"
                className="text-[10px] font-bold uppercase tracking-wide underline shrink-0"
              >
                Open on {providerLabel(videoList[playing].provider)}
              </a>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
