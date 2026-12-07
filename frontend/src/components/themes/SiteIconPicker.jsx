import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Check, Search, Sparkles, X } from 'lucide-react';
import { ICON_GROUPS, getIcon } from '../../lib/siteIcons';

/**
 * Inline icon choices for a dynamic item (card, carousel slide, programme).
 * The client picks an icon by name — no SVG, no upload, no developer needed —
 * and the same name keeps working on every theme.
 */
export function IconGlyph({ name, fallback: Fallback = Sparkles, className = 'w-4 h-4' }) {
  const C = getIcon(name) || Fallback;
  return <C className={className} />;
}

export default function SiteIconPicker({ value = '', onPick, title = 'Choose an icon' }) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [pos, setPos] = useState({ top: 0, left: 0 });
  const btnRef = useRef(null);
  const boxRef = useRef(null);

  const place = () => {
    const r = btnRef.current?.getBoundingClientRect();
    if (!r) return;
    const width = 268;
    const height = 292;
    const left = Math.max(8, Math.min(r.left + window.scrollX, window.innerWidth - width - 12));
    let top = r.bottom + window.scrollY + 6;
    if (r.bottom + height > window.innerHeight) top = Math.max(8, r.top + window.scrollY - height - 6);
    setPos({ top, left });
  };

  useEffect(() => {
    if (!open) return undefined;
    const onDown = (e) => {
      if (boxRef.current?.contains(e.target) || btnRef.current?.contains(e.target)) return;
      setOpen(false);
    };
    const onKey = (e) => e.key === 'Escape' && setOpen(false);
    document.addEventListener('mousedown', onDown, true);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown, true);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  const q = query.trim().toLowerCase();
  const groups = ICON_GROUPS.map((g) => ({
    name: g.name,
    icons: g.icons.filter((i) => !q || i.id.includes(q) || i.label.toLowerCase().includes(q)),
  })).filter((g) => g.icons.length);

  return (
    <>
      <button
        ref={btnRef}
        type="button"
        title={title}
        onClick={(e) => {
          e.stopPropagation();
          place();
          setOpen((v) => !v);
        }}
        className={`inline-flex items-center gap-1 rounded-md border px-1.5 py-1 text-[10px] font-bold transition ${
          open ? 'border-[#EE6330] bg-orange-50 text-[#c2461c]' : 'border-slate-200 bg-white/90 text-slate-500 hover:border-[#EE6330] hover:text-[#c2461c]'
        }`}
      >
        <IconGlyph name={value} className="h-3.5 w-3.5" />
        <span className="hidden sm:inline">Icon</span>
      </button>

      {open
        ? createPortal(
            <div
              ref={boxRef}
              className="absolute z-[9998] w-[268px] overflow-hidden rounded-xl border border-slate-200 bg-white shadow-2xl"
              style={{ top: pos.top, left: pos.left }}
            >
              <div className="flex items-center gap-1.5 border-b border-slate-100 px-2 py-1.5">
                <Search className="h-3 w-3 text-slate-400" />
                <input
                  autoFocus
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="Search icons…"
                  className="min-w-0 flex-1 bg-transparent text-[11px] text-slate-700 placeholder:text-slate-400 focus:outline-none"
                />
                <button type="button" onClick={() => setOpen(false)} className="text-slate-400 hover:text-slate-700">
                  <X className="h-3 w-3" />
                </button>
              </div>
              <div className="max-h-[236px] overflow-y-auto px-2 py-1.5">
                {groups.length ? (
                  groups.map((g) => (
                    <div key={g.name} className="mb-1.5">
                      <p className="px-0.5 py-1 text-[8px] font-black uppercase tracking-widest text-slate-400">{g.name}</p>
                      <div className="grid grid-cols-7 gap-1">
                        {g.icons.map((icon) => {
                          const C = icon.C;
                          const active = icon.id === value;
                          return (
                            <button
                              key={icon.id}
                              type="button"
                              title={icon.label}
                              onClick={() => {
                                onPick?.(icon.id);
                                setOpen(false);
                                setQuery('');
                              }}
                              className={`relative flex h-7 items-center justify-center rounded-md border transition ${
                                active
                                  ? 'border-[#EE6330] bg-orange-50 text-[#c2461c]'
                                  : 'border-transparent text-slate-600 hover:border-slate-200 hover:bg-slate-50'
                              }`}
                            >
                              <C className="h-3.5 w-3.5" />
                              {active ? <Check className="absolute -right-0.5 -top-0.5 h-2.5 w-2.5 text-[#EE6330]" /> : null}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  ))
                ) : (
                  <p className="px-1 py-4 text-center text-[10px] text-slate-400">No icon matches “{query}”.</p>
                )}
              </div>
            </div>,
            document.body
          )
        : null}
    </>
  );
}
