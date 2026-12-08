import React, { useEffect, useMemo, useState } from 'react';
import {
  Check,
  ChevronDown,
  Clock,
  Globe,
  History,
  Loader2,
  Lock,
  RotateCcw,
  Sparkles,
  Wand2,
} from 'lucide-react';
import AiChatComposer from '../AiChatComposer';
import AiLiveCanvas from './AiLiveCanvas';

// The studio: prompt on the left, the client's real website on the right.
//
// This replaces the old "chat -> review -> publish" step flow. Nothing here is
// generated UI: the canvas is the actual public page (preview token + edit mode),
// so what the client sees while typing is what they will publish.
export default function AiStudioShell({
  draft,
  hasDraft: hasDraftProp = null,
  previewSrc,
  nonce,
  device,
  onDeviceChange,
  onRefreshCanvas,
  onToggleEdit,
  onPublish,
  publishing = false,
  publishLabel = 'Publish website',
  cannotPublishNote = '',
  themes = [],
  activeTheme = '',
  onThemePick,
  versions = [],
  onRestoreVersion,
  rewritesLeft = null,
  composerProps = {},
  statusNote = '',
  emptyState = null,
  emptyStateFull = false,
  onNewStart = null,
  frameRef = null,
  locked = false,
}) {
  const [historyOpen, setHistoryOpen] = useState(false);
  const hasDraft = hasDraftProp == null ? Boolean(draft) : Boolean(hasDraftProp);
  const canvasEmpty = !hasDraft && Boolean(emptyState) && !previewSrc;

  // Close the version popover when the draft changes underneath it.
  useEffect(() => {
    if (!hasDraft) setHistoryOpen(false);
  }, [hasDraft]);

  const themeChips = useMemo(
    () =>
      (themes || []).slice(0, 6).map((t) => ({
        ...t,
        active: String(t.id) === String(activeTheme),
      })),
    [themes, activeTheme]
  );

  return (
    <div className="flex flex-col gap-2 lg:h-[calc(100dvh-172px)] lg:min-h-[560px] lg:flex-row">
      {/* ── Left: the conversation. Sticky on desktop, bottom sheet on mobile. ── */}
      <aside
        className={`order-2 w-full shrink-0 flex-col lg:order-1 lg:w-[360px] xl:w-[400px] ${emptyStateFull ? 'hidden' : 'flex'}`}
      >
        <div className="flex items-center gap-1.5 px-1 pb-1">
          <span className="inline-flex items-center gap-1 text-[10px] font-black uppercase tracking-widest text-slate-400">
            <Sparkles className="h-3 w-3" /> AI builder
          </span>
          <span className="truncate text-[10px] font-semibold text-slate-400">
            One line in. Full website out.
          </span>
          {statusNote && (
            <span className="ml-auto truncate text-[10px] font-semibold text-slate-400">{statusNote}</span>
          )}
        </div>
        <AiChatComposer {...composerProps} heightClass="h-[58vh] min-h-[380px] lg:h-auto lg:min-h-0 lg:flex-1" />
      </aside>

      {/* ── Right: the live site, or the one-box start state. ── */}
      <main className="order-1 flex min-h-0 min-w-0 flex-1 flex-col gap-2 lg:order-2">
        {emptyStateFull && emptyState ? (
          <div className="min-h-0 flex-1">{emptyState}</div>
        ) : (
          <>
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="inline-flex items-center gap-1 rounded-full bg-slate-900 px-2 py-1 text-[10px] font-bold text-white">
            <Globe className="h-3 w-3" /> Preview
          </span>

          {/* A design swap is free (it lives in the draft), so it is one click. */}
          {themeChips.length > 0 && (
            <div className="flex min-w-0 flex-1 items-center gap-1 overflow-x-auto pb-0.5">
              {themeChips.map((t) => (
                <button
                  key={t.id}
                  type="button"
                  disabled={!hasDraft || t.locked}
                  onClick={() => onThemePick?.(t.id)}
                  title={t.locked ? `${t.label} is on a higher plan` : `Switch to ${t.label}`}
                  className={`inline-flex shrink-0 items-center gap-1 rounded-full border px-1.5 py-1 text-[10px] font-bold transition disabled:opacity-40 ${
                    t.active
                      ? 'border-slate-900 bg-slate-900 text-white'
                      : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                  }`}
                >
                  <span
                    className="h-2.5 w-2.5 rounded-full ring-1 ring-black/10"
                    style={{ backgroundColor: t.hex || '#1e3a8a' }}
                  />
                  <span className="max-w-[80px] truncate">{t.label}</span>
                  {t.locked && <Lock className="h-2.5 w-2.5" />}
                  {t.active && !t.locked && <Check className="h-2.5 w-2.5" />}
                </button>
              ))}
            </div>
          )}

          {onNewStart && !emptyStateFull && (
            <button
              type="button"
              onClick={onNewStart}
              title="Answer three quick questions and let AI build a fresh website (the current draft is kept as a version)"
              className="ml-auto inline-flex shrink-0 items-center gap-1 rounded-full border border-slate-200 bg-white px-2 py-1 text-[10px] font-bold text-slate-600 hover:bg-slate-50"
            >
              <Wand2 className="h-3 w-3" /> New website
            </button>
          )}

          {hasDraft && (
            <div className={`relative shrink-0 ${onNewStart ? '' : 'ml-auto'}`}>
              <button
                type="button"
                onClick={() => setHistoryOpen((v) => !v)}
                className={`inline-flex items-center gap-1 rounded-full border border-slate-200 bg-white px-2 py-1 text-[10px] font-bold text-slate-600 hover:bg-slate-50`}
              >
                <History className="h-3 w-3" />
                {versions.length ? `Versions (${versions.length})` : 'Versions'}
                <ChevronDown className="h-2.5 w-2.5" />
              </button>
              {historyOpen && (
                <div className="absolute right-0 top-full z-40 mt-1 w-64 rounded-xl border border-slate-200 bg-white p-1 shadow-xl">
                  <p className="px-2 py-1 text-[9px] font-bold uppercase tracking-wide text-slate-400">
                    Restore an earlier version
                  </p>
                  {versions.length === 0 ? (
                    <p className="px-2 py-2 text-[10px] text-slate-400">
                      Nothing yet — versions appear after each AI change.
                    </p>
                  ) : (
                    <div className="max-h-52 space-y-0.5 overflow-y-auto">
                      {versions.map((v) => (
                        <button
                          key={v.id}
                          type="button"
                          onClick={() => {
                            setHistoryOpen(false);
                            onRestoreVersion?.(v);
                          }}
                          className="flex w-full items-center gap-1.5 rounded-lg px-2 py-1.5 text-left hover:bg-slate-50"
                        >
                          <Clock className="h-3 w-3 shrink-0 text-slate-400" />
                          <span className="min-w-0 flex-1">
                            <span className="block truncate text-[10px] font-semibold text-slate-700">{v.label}</span>
                            <span className="block text-[9px] text-slate-400">{v.at}</span>
                          </span>
                          <RotateCcw className="h-3 w-3 shrink-0 text-slate-400" />
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </div>
          )}
        </div>

        <div className="min-h-0 flex-1">
          <AiLiveCanvas
            src={previewSrc}
            device={device}
            onDeviceChange={onDeviceChange}
            nonce={nonce}
            onRefresh={onRefreshCanvas}
            onToggleEdit={onToggleEdit}
            editable={hasDraft && !locked}
            empty={canvasEmpty ? emptyState : null}
            frameRef={frameRef}
            height={emptyStateFull ? 620 : 760}
          />
        </div>

        {/* Publish bar: always visible, states its own reason when disabled. */}
        <div className="flex flex-wrap items-center gap-2 rounded-xl border border-slate-200 bg-white px-2.5 py-2">
          <p className="min-w-0 flex-1 text-[10px] leading-snug text-slate-500">
            {cannotPublishNote || 'Review it on the canvas, then publish when it looks right.'}
          </p>
          {rewritesLeft != null && hasDraft && (
            <span className="hidden shrink-0 items-center gap-1 rounded-full bg-slate-100 px-2 py-1 text-[9px] font-bold text-slate-500 sm:inline-flex">
              <Wand2 className="h-2.5 w-2.5" /> {rewritesLeft} AI edits left
            </span>
          )}
          <button
            type="button"
            disabled={!hasDraft || publishing || locked || Boolean(cannotPublishNote)}
            onClick={onPublish}
            className="inline-flex shrink-0 items-center gap-1 rounded-lg bg-emerald-600 px-3 py-1.5 text-[11px] font-bold text-white hover:bg-emerald-700 disabled:opacity-40"
          >
            {publishing ? <Loader2 className="h-3 w-3 animate-spin" /> : <Check className="h-3 w-3" />}
            {publishLabel}
          </button>
        </div>
          </>
        )}
      </main>
    </div>
  );
}
