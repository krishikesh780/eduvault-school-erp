import React, { useEffect, useRef, useState } from 'react';

// Live mini-browser preview: renders the REAL public theme inside a scaled iframe
// (instead of a static dummy screenshot) so the school sees exactly what opens.
const PREVIEW_WIDTH = 1280;
const PREVIEW_HEIGHT = 1320;

export default function ThemeLivePreview({ src, title, height = PREVIEW_HEIGHT }) {
  const wrapRef = useRef(null);
  const [scale, setScale] = useState(0.36);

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
    </div>
  );
}
