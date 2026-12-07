import React, { useEffect, useRef, useState } from 'react';

// Live mini-browser preview: renders the REAL public theme inside a scaled iframe
// (instead of a static dummy screenshot) so the school sees exactly what opens.
// The iframe only mounts once the card scrolls near the viewport — a page of 48
// themes would otherwise boot 48 full websites at once (that is what made the
// previews render half-loaded).
const PREVIEW_WIDTH = 1280;
const PREVIEW_HEIGHT = 1320;

export default function ThemeLivePreview({ src, title, height = PREVIEW_HEIGHT, defer = true }) {
  const wrapRef = useRef(null);
  const [scale, setScale] = useState(0.36);
  const [visible, setVisible] = useState(!defer);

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
      const w = el.clientWidth || PREVIEW_WIDTH;
      setScale(w / PREVIEW_WIDTH);
    };
    update();
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const frameH = Math.round(height * scale);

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
            width: PREVIEW_WIDTH,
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
