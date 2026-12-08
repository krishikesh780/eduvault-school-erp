import React, { useEffect, useRef, useState } from 'react';

// ChatGPT-style typing: a few characters per tick, small timing jitter, and a
// real pause at punctuation. Long messages skip the effect (nobody wants to wait
// 20 s for a paragraph), and `prefers-reduced-motion` renders instantly.
const INSTANT_ABOVE = 260; // chars — beyond this, show immediately
const BASE_MS = 18; // centre of the 16–24 ms jitter window

function prefersReducedMotion() {
  if (typeof window === 'undefined' || !window.matchMedia) return false;
  try {
    return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  } catch {
    return false;
  }
}

function pauseFor(char) {
  if (char === '.' || char === '!' || char === '?') return 190;
  if (char === ',' || char === ';' || char === ':') return 120;
  if (char === '\n') return 140;
  return 0;
}

export default function TypedText({
  text = '',
  // Kept as a multiplier so existing call sites (`speed={9}` / `{12}`) still work:
  // 12 is the neutral rhythm, 9 types slightly slower, 24 twice as fast.
  speed = 12,
  startDelay = 0,
  onDone,
  className = '',
  caretClassName = '',
}) {
  const [shown, setShown] = useState('');
  const doneRef = useRef(onDone);
  doneRef.current = onDone;

  useEffect(() => {
    let timer = null;
    let cancelled = false;
    let notified = false;

    const notifyDone = () => {
      if (notified) return;
      notified = true;
      doneRef.current?.();
    };

    setShown('');
    if (!text) {
      notifyDone();
      return undefined;
    }

    // Instant paths still respect `startDelay`, so a queued greeting still reads
    // in order instead of all appearing at once.
    if (prefersReducedMotion() || text.length > INSTANT_ABOVE) {
      setShown(text);
      timer = setTimeout(() => {
        if (!cancelled) notifyDone();
      }, Math.max(0, startDelay));
      return () => {
        cancelled = true;
        clearTimeout(timer);
        // A cancelled typewriter must not leave the caller waiting forever.
        notifyDone();
      };
    }

    const mult = Math.max(0.25, (Number(speed) || BASE_MS) / 12);
    let pos = 0;
    let chunkEndsAtPause = false;

    const tick = () => {
      if (cancelled) return;
      // 2–4 characters per tick, like a person typing words rather than letters.
      const chunk = 2 + Math.floor(Math.random() * 3);
      pos = Math.min(text.length, pos + chunk);
      setShown(text.slice(0, pos));
      if (pos >= text.length) {
        notifyDone();
        return;
      }
      // Read the pause from the last character actually revealed.
      const pause = chunkEndsAtPause ? 90 : pauseFor(text[pos - 1]);
      chunkEndsAtPause = pause === 0 && Math.random() < 0.12;
      timer = setTimeout(tick, (BASE_MS + Math.random() * 8 + pause) * mult);
    };

    timer = setTimeout(tick, Math.max(0, startDelay));
    return () => {
      cancelled = true;
      clearTimeout(timer);
      // Unmounted mid-sentence (or the parent replaced the text): release the
      // queue so the next message can start.
      notifyDone();
    };
  }, [text, speed, startDelay]);

  const typing = shown.length < text.length;
  return (
    <span className={className}>
      {shown}
      {typing && (
        <span
          className={`inline-block w-[2px] h-[13px] bg-slate-900 align-middle animate-pulse ${caretClassName}`}
        />
      )}
    </span>
  );
}
