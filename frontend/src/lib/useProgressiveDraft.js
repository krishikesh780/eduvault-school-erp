import { useCallback, useEffect, useRef, useState } from 'react';
import { apiFetch } from '../api/client';

// Live draft plumbing for the studio canvas.
//
// The public site already renders the AI draft when it is fetched with a preview
// token (`_overlay_preview` on the server), so the canvas is just that page in an
// iframe. To make it fill in WHILE the model writes, patch the draft a couple of
// times per build and reload the frame — no new renderer, no websocket.
//
// Writes are throttled and coalesced: the model emits a field event per partial
// string, which can be dozens per second, and every one is a full save.
const FLUSH_MS = 1800;

export default function useProgressiveDraft({ enabled = true, onFlush } = {}) {
  const [nonce, setNonce] = useState(0);
  // The merged patch bag (the same flat keys the generator produces).
  const bagRef = useRef({});
  const inFlightRef = useRef(false);
  const timerRef = useRef(null);
  const aliveRef = useRef(true);
  const flushRef = useRef(null);

  useEffect(() => {
    aliveRef.current = true;
    return () => {
      aliveRef.current = false;
      clearTimeout(timerRef.current);
    };
  }, []);

  const refreshCanvas = useCallback(() => setNonce((n) => n + 1), []);

  const flush = useCallback(async () => {
    if (!enabled || inFlightRef.current) return;
    const patch = { ...bagRef.current };
    if (!Object.keys(patch).length) return;
    bagRef.current = {};
    inFlightRef.current = true;
    try {
      await apiFetch('/website/ai/builder/draft', {
        method: 'POST',
        body: JSON.stringify({ patch }),
      });
      if (!aliveRef.current) return;
      refreshCanvas();
      onFlush?.(patch);
    } catch {
      // A failed preview patch must never break the build — the final `done`
      // payload is authoritative and is stored by the caller.
    } finally {
      inFlightRef.current = false;
      if (aliveRef.current && Object.keys(bagRef.current).length) {
        clearTimeout(timerRef.current);
        timerRef.current = setTimeout(() => flushRef.current?.(), FLUSH_MS);
      }
    }
  }, [enabled, refreshCanvas, onFlush]);

  flushRef.current = flush;

  const schedule = useCallback(() => {
    if (!enabled) return;
    clearTimeout(timerRef.current);
    timerRef.current = setTimeout(() => flushRef.current?.(), FLUSH_MS);
  }, [enabled]);

  /** Queue one or more draft fields. Text lands on the canvas after ~2s. */
  const apply = useCallback(
    (partial) => {
      if (!partial || typeof partial !== 'object') return;
      const clean = {};
      for (const [key, value] of Object.entries(partial)) {
        if (value == null) continue;
        if (typeof value === 'string') {
          if (!value.trim()) continue;
          clean[key] = value;
        } else if (Array.isArray(value) || typeof value === 'object') {
          clean[key] = value;
        }
      }
      if (!Object.keys(clean).length) return;
      bagRef.current = { ...bagRef.current, ...clean };
      schedule();
    },
    [schedule]
  );

  /** Flush everything now (called on `done`, on publish, and on unmount). */
  const flushNow = useCallback(async () => {
    clearTimeout(timerRef.current);
    if (!enabled) return;
    await flush();
  }, [enabled, flush]);

  const reset = useCallback(() => {
    bagRef.current = {};
    clearTimeout(timerRef.current);
  }, []);

  return { nonce, refreshCanvas, apply, flushNow, reset };
}
