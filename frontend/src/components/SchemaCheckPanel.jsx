import React from 'react';
import { CheckCircle2, AlertTriangle, Loader2, RefreshCw, ShieldCheck, ArrowUpRight, Sparkles } from 'lucide-react';
import { SECTION_SCHEMA, KNOWN_SECTION_IDS, sectionLabel, highlightNonEditable, clearHighlight } from '../lib/themeSchema';

// Floating "Schema Coverage" panel rendered over the theme in edit mode.
// Shows the editable-coverage %, a per-section breakdown, and the Verify action
// that stamps a 100% theme as `verified` (the only state that can go Live).
export default function SchemaCheckPanel({
  report,
  score,
  verified,
  verifiedAt,
  onRescan,
  onVerify,
  verifying = false,
  onFixWithAi,
  fixing = false,
  onClose,
}) {
  if (!report) return null;
  const total = report.textTotal + report.imgTotal;
  const editable = report.textEditable + report.imgEditable;
  const complete = score >= 100;
  const sections = KNOWN_SECTION_IDS.map((id) => {
    const fam = report.sections[id];
    return { id, label: sectionLabel(id), bucket: fam };
  }).filter((s) => s.bucket && s.bucket.total > 0);

  const jumpTo = (m) => {
    clearHighlight();
    highlightNonEditable({ nonEditable: [m] });
    const el = m.el;
    if (el && typeof el.scrollIntoView === 'function') {
      el.scrollIntoView({ behavior: 'smooth', block: 'center' });
      const rect = el.getBoundingClientRect();
      window.scrollBy({ top: rect.top - window.innerHeight / 2, behavior: 'smooth' });
    }
  };

  return (
    <div
      className="fixed left-3 bottom-3 z-[10003] w-[300px] rounded-2xl border border-slate-200 bg-white shadow-2xl"
      style={{ fontFamily: 'Inter, system-ui, sans-serif' }}
    >
      <div className="flex items-center justify-between gap-2 px-3 py-2 border-b border-slate-100">
        <div className="flex items-center gap-1.5">
          <ShieldCheck className={`w-4 h-4 ${complete ? 'text-emerald-600' : 'text-amber-500'}`} />
          <span className="text-[11px] font-black uppercase tracking-wider text-slate-700">Schema check</span>
        </div>
        {onClose && (
          <button type="button" onClick={onClose} className="rounded p-0.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700">✕</button>
        )}
      </div>

      <div className="p-3 space-y-3">
        <div className="flex items-center gap-3">
          <div
            className="flex h-16 w-16 shrink-0 items-center justify-center rounded-full text-xl font-black"
            style={{
              background: complete ? '#059669' : '#f59e0b',
              color: '#fff',
              boxShadow: `0 0 0 5px ${complete ? '#05966922' : '#f59e0b22'}`,
            }}
          >
            {score}%
          </div>
          <div className="min-w-0">
            <div className={`flex items-center gap-1 text-[12px] font-black ${complete ? 'text-emerald-600' : 'text-amber-600'}`}>
              {complete ? <CheckCircle2 className="w-3.5 h-3.5" /> : <AlertTriangle className="w-3.5 h-3.5" />}
              {complete ? '100% editable' : `${total - editable} not editable`}
            </div>
            <div className="text-[10px] text-slate-500">
              {editable}/{total} text & image leaves editable
            </div>
            {verified && (
              <div className="mt-0.5 text-[10px] font-bold text-emerald-600">
                ✓ Verified{verifiedAt ? ` · ${verifiedAt}` : ''}
              </div>
            )}
          </div>
        </div>

        {sections.length > 0 && (
          <div className="space-y-1 max-h-40 overflow-y-auto pr-0.5">
            {sections.map((s) => {
              const ok = s.bucket.editable === s.bucket.total;
              return (
                <div key={s.id} className="flex items-center justify-between gap-2 rounded-md bg-slate-50 px-2 py-1">
                  <span className="truncate text-[10px] font-bold text-slate-600">{s.label}</span>
                  <span className={`shrink-0 text-[10px] font-black ${ok ? 'text-emerald-600' : 'text-amber-600'}`}>
                    {ok ? '✓' : '⚠'} {s.bucket.editable}/{s.bucket.total}
                  </span>
                </div>
              );
            })}
          </div>
        )}

        {report.nonEditable.length > 0 && (
          <div className="space-y-1 max-h-24 overflow-y-auto">
            {report.nonEditable.slice(0, 6).map((m, i) => (
              <button
                key={i}
                type="button"
                onClick={() => jumpTo(m)}
                className="flex w-full items-center gap-1 rounded-md border border-amber-200 bg-amber-50 px-2 py-1 text-left text-[10px] text-amber-700 hover:bg-amber-100"
              >
                <AlertTriangle className="w-3 h-3 shrink-0" />
                <span className="truncate">{m.label}</span>
                <ArrowUpRight className="w-3 h-3 shrink-0 ml-auto" />
              </button>
            ))}
          </div>
        )}

        {!complete && onFixWithAi && (
          <button
            type="button"
            onClick={onFixWithAi}
            disabled={fixing}
            className="flex w-full items-center justify-center gap-1.5 rounded-lg bg-gradient-to-r from-violet-600 to-indigo-600 px-2.5 py-1.5 text-[11px] font-black text-white hover:from-violet-700 hover:to-indigo-700 disabled:opacity-60"
          >
            {fixing ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Sparkles className="w-3.5 h-3.5" />}
            {fixing ? 'Fixing with AI…' : 'Fix with AI'}
          </button>
        )}

        <div className="flex items-center gap-1.5 pt-1">
          <button
            type="button"
            onClick={onRescan}
            className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1.5 text-[10px] font-bold text-slate-600 hover:bg-slate-50"
          >
            <RefreshCw className="w-3 h-3" /> Rescan
          </button>
          <button
            type="button"
            onClick={onVerify}
            disabled={verifying}
            className={`inline-flex flex-1 items-center justify-center gap-1.5 rounded-lg px-2.5 py-1.5 text-[11px] font-black text-white disabled:opacity-50 ${
              complete ? 'bg-emerald-600 hover:bg-emerald-700' : 'bg-slate-400'
            }`}
          >
            {verifying ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <ShieldCheck className="w-3.5 h-3.5" />}
            {complete ? 'Verify & Save' : 'Not editable'}
          </button>
        </div>
        {!complete && (
          <p className="text-[9px] leading-tight text-amber-600">
            Wrap every missing text/image in the visual editor (data-edit-key) to unlock publishing.
          </p>
        )}
      </div>
    </div>
  );
}
