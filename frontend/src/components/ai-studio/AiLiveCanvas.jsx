import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ExternalLink, Monitor, MousePointerClick, Pencil, RefreshCw, Smartphone, Tablet } from 'lucide-react';

// The right-hand canvas: the client's REAL website, in a browser frame.
//
// This is not a mock-up renderer. The public page is loaded with a preview token
// (which makes the server overlay the current AI draft) plus `edit=1`, so the
// same click-to-edit layer the visual editor uses is live inside the frame. The
// studio therefore edits the draft through the site's own postMessage bridge.
const DEVICE_WIDTH = { mobile: 420, tablet: 820, desktop: 1280 };
const DEVICES = [
  { id: 'desktop', icon: Monitor, label: 'Desktop' },
  { id: 'tablet', icon: Tablet, label: 'Tablet' },
  { id: 'mobile', icon: Smartphone, label: 'Mobile' },
];

export default function AiLiveCanvas({
  src,
  device = 'desktop',
  onDeviceChange,
  nonce = 0,
  onRefresh,
  onToggleEdit,
  editable = false,
  empty = null,
  frameRef = null,
  height = 760,
}) {
  const wrapRef = useRef(null);
  const [scale, setScale] = useState(1);
  const [loaded, setLoaded] = useState(false);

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

  useEffect(() => {
    // A new src starts a fresh load; the iframe's own `onLoad` clears the spinner.
    // The timer is only a guard so a blocked/failed load cannot spin forever.
    setLoaded(false);
    const t = setTimeout(() => setLoaded(true), 8000);
    return () => clearTimeout(t);
  }, [src, nonce]);

  const frameHeight = Math.round(height * scale);
  const openHref = useMemo(() => (src ? src.replace(/([?&])edit=1&?/, '$1') : ''), [src]);

  if (empty) return empty;

  return (
    <div className="flex h-full min-h-0 flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
      <div className="flex flex-wrap items-center gap-1.5 border-b border-slate-100 bg-slate-50 px-2 py-1.5">
        <span className="flex gap-1.5 pl-1">
          <span className="h-2.5 w-2.5 rounded-full bg-rose-400" />
          <span className="h-2.5 w-2.5 rounded-full bg-amber-400" />
          <span className="h-2.5 w-2.5 rounded-full bg-emerald-400" />
        </span>

        <div className="ml-1 flex min-w-0 flex-1 items-center gap-1.5 rounded-md border border-slate-200 bg-white px-2 py-1">
          <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-emerald-500" />
          <span className="truncate text-[10px] text-slate-500">Live draft preview</span>
        </div>

        <div className="flex items-center rounded-md border border-slate-200 bg-white p-0.5">
          {DEVICES.map(({ id, icon: Icon, label }) => (
            <button
              key={id}
              type="button"
              onClick={() => onDeviceChange?.(id)}
              title={label}
              aria-label={label}
              className={`rounded p-1 transition ${
                device === id ? 'bg-slate-900 text-white' : 'text-slate-500 hover:bg-slate-100'
              }`}
            >
              <Icon className="h-3 w-3" />
            </button>
          ))}
        </div>

        {editable && (
          <button
            type="button"
            onClick={onToggleEdit}
            title="Click any text on the canvas to edit it"
            className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-1.5 py-1 text-[10px] font-bold text-slate-600 hover:bg-slate-100"
          >
            <Pencil className="h-3 w-3" /> Edit text
          </button>
        )}
        <button
          type="button"
          onClick={onRefresh}
          title="Refresh preview"
          aria-label="Refresh preview"
          className="rounded-md border border-slate-200 bg-white p-1 text-slate-500 hover:bg-slate-100"
        >
          <RefreshCw className={`h-3 w-3 ${loaded ? '' : 'animate-spin'}`} />
        </button>
        {openHref && (
          <a
            href={openHref}
            target="_blank"
            rel="noreferrer"
            title="Open in a new tab"
            className="rounded-md border border-slate-200 bg-white p-1 text-slate-500 hover:bg-slate-100"
          >
            <ExternalLink className="h-3 w-3" />
          </a>
        )}
      </div>

      <div ref={wrapRef} className="relative min-h-0 flex-1 overflow-hidden bg-white" style={{ height: frameHeight }}>
        {src ? (
          <iframe
            key={`${src}-${nonce}`}
            ref={frameRef}
            src={src}
            title="Website draft preview"
            onLoad={() => setLoaded(true)}
            className="absolute left-0 top-0 border-0 bg-white"
            style={{
              width: baseWidth,
              height,
              transform: `scale(${scale})`,
              transformOrigin: 'top left',
            }}
          />
        ) : (
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-1 text-xs text-slate-400">
            <MousePointerClick className="h-5 w-5" />
            Your website appears here as soon as AI starts writing.
          </div>
        )}
      </div>
    </div>
  );
}
