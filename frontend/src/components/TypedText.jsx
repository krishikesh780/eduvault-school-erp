import React, { useEffect, useRef, useState } from 'react';

// ChatGPT-style character typing with a blinking caret.
// Speed is per character; `startDelay` lets messages appear one after another.
export default function TypedText({
  text = '',
  speed = 12,
  startDelay = 0,
  onDone,
  className = '',
  caretClassName = '',
}) {
  const [count, setCount] = useState(0);
  const doneRef = useRef(onDone);
  doneRef.current = onDone;

  useEffect(() => {
    setCount(0);
    if (!text) return undefined;
    let i = 0;
    let interval = null;
    const start = setTimeout(() => {
      interval = setInterval(() => {
        i += 1;
        setCount(i);
        if (i >= text.length) {
          clearInterval(interval);
          interval = null;
          doneRef.current?.();
        }
      }, Math.max(4, speed));
    }, Math.max(0, startDelay));
    return () => {
      clearTimeout(start);
      if (interval) clearInterval(interval);
    };
  }, [text, speed, startDelay]);

  const typing = count < text.length;
  return (
    <span className={className}>
      {text.slice(0, count)}
      {typing && (
        <span
          className={`inline-block w-[2px] h-[13px] bg-slate-900 align-middle animate-pulse ${caretClassName}`}
        />
      )}
    </span>
  );
}
