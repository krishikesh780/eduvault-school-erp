import React, { useEffect, useRef, useState } from 'react';
import { Lock, RotateCw } from 'lucide-react';

const DEVICE_WIDTH = { mobile: 420, tablet: 820, desktop: 1280 };

// Mini-browser that renders the REAL public school website (draft overlay via preview token).
export default function AiWebsitePreviewFrame({
  src,
  device = 'desktop',
  title = 'School website preview',
  height = 720,
  interactive = false,
}) {
  const wrapRef = useRef(null);
  const [scale, setScale] = useState(1);
  const [nonce, setNonce] = useState(0);

  const baseWidth = DEVICE_WIDTH[device] || DEVICE_WIDTH.desktop;

  useEffect(() => {
    const el = wrapRef.current;
    if (!el) return undefined;
    const update = () => {
      const w = el.clientWidth || baseWidth;
      setScale(Math.min(1, w / baseWidth));
    };
    update();
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => ro.disconnect();
  }, [baseWidth]);

  const frameHeight = Math.round(height * scale);

  return (
    <div className="rounded-2xl border border-slate-200 bg-white overflow-hidden shadow-sm">
      <div className="flex items-center gap-2 px-3 py-2 border-b border-slate-100 bg-slate-50">
        <span className="flex gap-1.5">
          <span className="w-2.5 h-2.5 rounded-full bg-rose-400" />
          <span className="w-2.5 h-2.5 rounded-full bg-amber-400" />
          <span className="w-2.5 h-2.5 rounded-full bg-emerald-400" />
        </span>
        <div className="flex-1 min-w-0 flex items-center gap-1.5 rounded-md bg-white border border-slate-200 px-2 py-1">
          <Lock className="w-3 h-3 text-emerald-600 shrink-0" />
          <span className="text-[10px] text-slate-500 truncate">Draft preview · private link</span>
        </div>
        <button
          type="button"
          onClick={() => setNonce((n) => n + 1)}
          title="Refresh preview"
          className="p-1 rounded-md text-slate-500 hover:bg-slate-200"
        >
          <RotateCw className="w-3.5 h-3.5" />
        </button>
      </div>

      <div ref={wrapRef} className="relative w-full bg-white overflow-hidden" style={{ height: frameHeight }}>
        {src ? (
          <iframe
            key={`${src}-${nonce}`}
            src={src}
            title={title}
            loading="lazy"
            className="absolute top-0 left-0 border-0 bg-white"
            style={{
              width: baseWidth,
              height,
              transform: `scale(${scale})`,
              transformOrigin: 'top left',
              pointerEvents: interactive ? 'auto' : 'none',
            }}
          />
        ) : (
          <div className="absolute inset-0 flex items-center justify-center text-xs text-slate-400">
            Generate a draft to see the live preview.
          </div>
        )}
      </div>
    </div>
  );
}
