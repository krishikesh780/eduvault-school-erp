import React, { useEffect, useRef, useState } from 'react';

// Live mini-browser preview: renders the REAL public theme inside a scaled iframe
// (instead of a static dummy screenshot) so the school sees exactly what opens.
// The iframe only mounts once the card scrolls near the viewport — a page of 48
// themes would otherwise boot 48 full websites at once (that is what made the
// previews render half-loaded).
const PREVIEW_WIDTH = 1280;
const PREVIEW_HEIGHT = 1320;

/**
 * @param {string} src          public site URL to render
 * @param {number} [height]     virtual page height inside the iframe
 * @param {number} [viewport]   virtual page width — a narrower viewport renders
 *                              the same responsive page at a larger on-screen
 *                              scale (a single "Design" card can afford it)
 * @param {boolean} [defer]     wait for the card to near the viewport
 */
export default function ThemeLivePreview({
  src,
  title,
  height = PREVIEW_HEIGHT,
  viewport = PREVIEW_WIDTH,
  defer = true,
}) {
  const wrapRef = useRef(null);
  const [scale, setScale] = useState(0.36);
  const [visible, setVisible] = useState(!defer);
  const width = Math.max(320, Math.round(Number(viewport) || PREVIEW_WIDTH));

  useEffect(() => {
    if (visible) return undefined;
    const el = wrapRef.current;
    if (!el || typeof IntersectionObserver === 'undefined') {
      setVisible(true);
      return undefined;
    }
    const io = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          setVisible(true);
          io.disconnect();
        }
      },
      { rootMargin: '400px 0px', threshold: 0.01 }
    );
    io.observe(el);
    return () => io.disconnect();
  }, [visible]);

  useEffect(() => {
    const el = wrapRef.current;
    if (!el) return undefined;
    const update = () => {
      const w = el.clientWidth || width;
      setScale(w / width);
    };
    update();
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => ro.disconnect();
  }, [width]);

  const frameH = Math.round(height * scale);

  // No resolvable URL yet (site still publishing, or a draft without a token).
  if (!src) {
    return (
      <div className="relative w-full overflow-hidden bg-white" style={{ height: Math.min(frameH, 320) }}>
        <div className="absolute inset-0 grid place-items-center bg-gradient-to-br from-slate-50 to-slate-100 text-center px-6">
          <div>
            <div className="mx-auto mb-2 h-8 w-8 rounded-xl bg-slate-200 animate-pulse" />
            <div className="text-[11px] font-bold text-slate-500">Publishing your site…</div>
            <div className="text-[10px] text-slate-400 mt-0.5">The live preview appears here once it is ready.</div>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div ref={wrapRef} className="relative w-full overflow-hidden bg-white" style={{ height: frameH }}>
      {visible ? (
        <iframe
          src={src}
          title={title}
          loading="lazy"
          scrolling="no"
          tabIndex={-1}
          className="absolute top-0 left-0 border-0"
          style={{
            width,
            height,
            transform: `scale(${scale})`,
            transformOrigin: 'top left',
            pointerEvents: 'none',
          }}
        />
      ) : (
        <div className="absolute inset-0 animate-pulse bg-gradient-to-br from-gray-100 to-gray-50" />
      )}
    </div>
  );
}
