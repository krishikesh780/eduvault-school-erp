import React from 'react';

// "Edit my website" refines the site you already have; "Describe it (AI)" writes
// a fresh one. Both live inside the single "My Website" door, so the chips use
// client words (Design · Photos · Pages) and never platform jargon.
export const AI_BUILDER_STEPS = [
  { id: 'chat', label: 'Describe it' },
  { id: 'theme', label: 'Pick a design' },
  { id: 'content', label: 'AI writes your pages' },
  { id: 'review', label: 'Go live' },
];

export const MANAGE_STEPS = [
  { id: 'theme', label: 'Design' },
  { id: 'images', label: 'Photos' },
  { id: 'content', label: 'Pages' },
  { id: 'reviews', label: 'Reviews' },
  { id: 'notices', label: 'Updates' },
  { id: 'review', label: 'Go live' },
];

export const BUILDER_STEPS = MANAGE_STEPS;
export default function BuilderStepBar({ step, onNavigate, steps = BUILDER_STEPS, lockReview = false, allDone = false }) {
  const ids = steps.map((s) => s.id);
  const activeIdx = allDone ? ids.length : Math.max(0, ids.indexOf(step));
  return (
    <div className="mt-2.5 flex items-center gap-1.5 overflow-x-auto no-scrollbar">
      {steps.map((s, i) => {
        const isActive = i === activeIdx;
        const isDone = i < activeIdx;
        const clickable = !(lockReview && s.id === 'review');
        return (
          <React.Fragment key={s.id}>
            <button
              type="button"
              onClick={() => clickable && onNavigate?.(s.id)}
              disabled={!clickable}
              className={`shrink-0 inline-flex items-center gap-1 sm:gap-1.5 px-2 sm:px-2.5 py-1 rounded-full border transition ${
                isActive
                  ? 'bg-white text-[#1E3A8A] border-white'
                  : isDone
                    ? 'bg-white/15 text-white border-white/20 hover:bg-white/25'
                    : 'bg-white/5 text-white/55 border-white/15'
              } ${clickable ? 'cursor-pointer' : 'cursor-default'}`}
            >
              <span
                className={`w-4 h-4 rounded-full text-[9px] font-black flex items-center justify-center shrink-0 ${
                  isActive ? 'bg-[#1E3A8A] text-white' : isDone ? 'bg-emerald-400 text-[#111C3A]' : 'bg-white/20 text-white'
                }`}
              >
                {isDone ? '✓' : i + 1}
              </span>
              <span className="text-[10px] font-bold whitespace-nowrap">{s.label}</span>
            </button>
            {i < steps.length - 1 && <span className="hidden sm:block flex-1 h-px bg-white/20 min-w-3" />}
          </React.Fragment>
        );
      })}
    </div>
  );
}
