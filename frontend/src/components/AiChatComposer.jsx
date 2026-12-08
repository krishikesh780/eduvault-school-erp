import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowUp, CheckCircle2, Loader2, Sparkles, Square, Upload } from 'lucide-react';
import { resolveMediaUrl } from '../api/client';
import TypedText from './TypedText';
import { aiIntro } from '../lib/siteIntro';

// ChatGPT-style conversational composer for "Build with AI".
// AI messages are plain text (no bubble); the user's messages are grey pills.
export default function AiChatComposer({
  schoolName = '',
  entity = 'school',
  category = 'school',
  seed = '',
  known = [],
  messages = [],
  busy = false,
  disabled = false,
  disabledNote = '',
  // Chips under the input. A string is treated as a plain message; an object
  // carries the intent it should perform ({label, text, action}) so the studio
  // never has to re-guess what the click meant.
  suggestions = [],
  quickPrompts = [],
  onSend,
  progress = null,
  liveNote = '',
  buildSteps = [],
  // Logo is asked first: its colour decides the website theme.
  askLogo = false,
  showLogoCard = false,
  logo = { url: '', theme: '' },
  logoBusy = false,
  onLogoUpload,
  onUseExistingLogo,
  onSkipLogo,
  onStop,
  // The studio packs the composer into a fixed-width column instead of a page,
  // so the shell owns the height and the frame becomes a flex child.
  heightClass = 'h-[74vh] min-h-[440px]',
}) {
  const [text, setText] = useState('');
  const [doneKeys, setDoneKeys] = useState({});
  const fileRef = useRef(null);
  const endRef = useRef(null);
  const boxRef = useRef(null);

  // Each client gets its own opening line (10 variants, stable per tenant).
  const greeting = useMemo(
    () => aiIntro({ category, name: schoolName, seed }),
    [category, schoolName, seed]
  );

  const intro = useMemo(() => {
    const out = [{ key: 'greet', text: greeting }];
    if (known.length) {
      out.push({
        key: 'details',
        text: 'I auto-filled your registration details — nothing to type twice.',
      });
    }
    if (showLogoCard) {
      out.push({
        key: 'logo',
        text: logo.theme
          ? `Brand colour detected — your website will use the ${logo.theme} theme.`
          : `First, share your ${entity} logo. I will pick the website theme from your logo's brand colour.`,
      });
    }
    if (logo.theme || !showLogoCard) {
      out.push({
        key: 'ask',
        text: `Now tell me what makes your ${entity} special. I will pick the photos and write every page for you.`,
      });
    }
    return out;
  }, [greeting, known, showLogoCard, logo.theme, entity]);

  const mark = (key) => setDoneKeys((s) => (s[key] ? s : { ...s, [key]: true }));

  useEffect(() => {
    setDoneKeys({});
  }, [greeting]);

  useEffect(() => {
    endRef.current?.scrollIntoView({ block: 'end', behavior: 'smooth' });
  }, [messages.length, busy]);

  useEffect(() => {
    const el = boxRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, 160)}px`;
  }, [text]);

  function submit(value, action) {
    const message = String(value ?? text).trim();
    if (!message || busy || disabled) return;
    onSend?.(message, action || null);
    setText('');
  }

  const hasThread = messages.length > 0;
  // `suggestions` wins when given; `quickPrompts` stays supported for the
  // operator builder's pre-build brief chips.
  const chips = useMemo(() => {
    const source = suggestions?.length ? suggestions : quickPrompts;
    return (source || []).map((s) =>
      typeof s === 'string' ? { key: s, label: s, text: s, action: null } : { key: s.key || s.label, ...s }
    );
  }, [suggestions, quickPrompts]);

  return (
    <div className={`rounded-2xl border border-slate-200 bg-white overflow-hidden flex flex-col ${heightClass}`}>
      <div className="flex-1 overflow-y-auto">
        {!hasThread ? (
          <div className="mx-auto w-full max-w-2xl px-4 sm:px-5 py-6 space-y-5">
            {intro.map((line, i) => {
              const prev = i === 0 ? true : Boolean(doneKeys[intro[i - 1].key]);
              if (!prev) return null;
              return (
                <React.Fragment key={line.key}>
                  <Message from="ai">
                    <TypedText text={line.text} speed={12} onDone={() => mark(line.key)} />
                  </Message>

                  {line.key === 'details' && doneKeys.details && known.length > 0 && (
                    <div className="pl-10 flex flex-wrap gap-1.5">
                      {known.map((k, idx) => (
                        <span
                          key={k.label}
                          className="text-[10px] font-medium text-slate-600 bg-slate-100 rounded-full px-2.5 py-1"
                          style={{ animation: `fadeIn 260ms ease-out ${idx * 70}ms both` }}
                        >
                          {k.label}: {k.value}
                        </span>
                      ))}
                    </div>
                  )}

                  {line.key === 'logo' && doneKeys.logo && (
                    <div className="flex gap-3">
                      <Avatar />
                      <div className="min-w-0 flex-1">
                        <LogoRequestCard
                          entity={entity}
                          logo={logo}
                          logoBusy={logoBusy}
                          existing={Boolean(logo.url)}
                          onPick={() => fileRef.current?.click()}
                          onUseExisting={onUseExistingLogo}
                          onSkip={onSkipLogo}
                        />
                        <input
                          ref={fileRef}
                          type="file"
                          accept="image/png,image/jpeg,image/webp,image/svg+xml"
                          className="hidden"
                          onChange={(e) => {
                            onLogoUpload?.(e.target.files?.[0]);
                            e.target.value = '';
                          }}
                        />
                      </div>
                    </div>
                  )}
                </React.Fragment>
              );
            })}
          </div>
        ) : (
          <div className="mx-auto w-full max-w-2xl px-4 sm:px-5 py-5 space-y-6">
            {messages.map((m, i) => (
              <Message key={`${m.from}-${i}`} from={m.from}>
                {m.from === 'ai' ? <TypedText text={m.text} speed={9} /> : m.text}
              </Message>
            ))}
            {busy && (
              <div className="flex gap-3">
                <Avatar />
                <div className="min-w-0 flex-1 pt-0.5">
                  {buildSteps.length > 0 ? (
                    <div className="rounded-2xl border border-slate-200 bg-slate-50/70 px-3.5 py-3 max-w-md">
                      <div className="flex items-center justify-between text-[11px] font-semibold text-slate-700">
                        <span>Building your website…</span>
                        <span className="tabular-nums">{progress ?? 0}%</span>
                      </div>
                      <div className="mt-1.5 h-1.5 w-full rounded-full bg-slate-200 overflow-hidden">
                        <div
                          className="h-full rounded-full bg-slate-900 transition-all duration-500"
                          style={{ width: `${Math.min(100, progress ?? 0)}%` }}
                        />
                      </div>
                      {liveNote ? (
                        <p className="mt-1.5 text-[11px] leading-snug text-slate-600 line-clamp-2">
                          <span className="font-semibold text-slate-500">Writing: </span>
                          {liveNote}
                          <span className="inline-block w-[2px] h-[11px] bg-slate-600 align-middle ml-0.5 animate-pulse" />
                        </p>
                      ) : null}
                      <div className="mt-2 space-y-1">
                        {buildSteps.map((s, i) => {
                          const pct = progress ?? 0;
                          const done = pct >= s.at;
                          const active = !done && pct >= (buildSteps[i - 1]?.at ?? 0);
                          return (
                            <div
                              key={s.label}
                              className={`flex items-center gap-1.5 text-[11px] ${
                                done ? 'text-slate-800' : active ? 'text-slate-600' : 'text-slate-400'
                              }`}
                            >
                              <span
                                className={`w-3 h-3 rounded-full flex items-center justify-center text-[7px] font-black ${
                                  done ? 'bg-emerald-500 text-white' : active ? 'border border-slate-400' : 'border border-slate-300'
                                }`}
                              >
                                {done ? '✓' : ''}
                              </span>
                              {s.label}
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  ) : (
                    <div className="pt-1.5 flex items-center gap-1">
                      <Dot delay="0s" />
                      <Dot delay="0.15s" />
                      <Dot delay="0.3s" />
                      <span className="ml-2 text-[11px] text-slate-400">
                        {progress != null ? `Building website ${progress}%` : 'Working…'}
                      </span>
                    </div>
                  )}
                </div>
              </div>
            )}
            <div ref={endRef} />
          </div>
        )}
      </div>

      <div className="bg-gradient-to-t from-white via-white to-white/0 pt-1">
        <div className="mx-auto w-full max-w-2xl px-4 sm:px-5 pb-3">
          {!busy && chips.length > 0 && (
            <div className="mb-2 flex flex-wrap gap-1.5 justify-center">
              {chips.map((q) => (
                <button
                  key={q.key}
                  type="button"
                  onClick={() => submit(q.text, q.action)}
                  disabled={disabled}
                  title={q.action ? 'Runs on your draft — free' : q.text}
                  className="text-[11px] text-slate-600 border border-slate-200 rounded-full px-3 py-1.5 hover:bg-slate-50 hover:text-slate-900 transition disabled:opacity-50"
                >
                  {q.label}
                </button>
              ))}
            </div>
          )}

          {disabled && disabledNote ? (
            <div className="rounded-[26px] border border-amber-200 bg-amber-50 px-4 py-3 text-[11px] font-medium text-amber-800">
              {disabledNote}
            </div>
          ) : (
            <div className="rounded-[26px] border border-slate-300 bg-white shadow-[0_2px_12px_rgba(15,23,42,0.06)] focus-within:border-slate-400 transition">
              <div className="flex items-end gap-2 px-3 py-2">
                <textarea
                  ref={boxRef}
                  rows={1}
                  value={text}
                  onChange={(e) => setText(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && !e.shiftKey) {
                      e.preventDefault();
                      submit();
                    }
                  }}
                  disabled={busy}
                  placeholder="Describe your business or ask for a change"
                  className="flex-1 resize-none bg-transparent px-2 py-1.5 text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none max-h-40"
                />
                {busy ? (
                  <button
                    type="button"
                    onClick={onStop}
                    aria-label="Stop"
                    className="w-8 h-8 shrink-0 rounded-full bg-slate-900 text-white flex items-center justify-center"
                  >
                    <Square className="w-3 h-3 fill-current" />
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => submit()}
                    disabled={!text.trim()}
                    aria-label="Send message"
                    className="w-8 h-8 shrink-0 rounded-full bg-slate-900 text-white flex items-center justify-center transition disabled:bg-slate-200 disabled:text-slate-400"
                  >
                    <ArrowUp className="w-4 h-4" />
                  </button>
                )}
              </div>
            </div>
          )}

          <p className="mt-2 text-center text-[10px] text-slate-400">
            AI matches the theme to your logo colour, then writes every page.
          </p>
        </div>
      </div>
    </div>
  );
}

function Message({ from, children }) {
  if (from === 'ai') {
    return (
      <div className="flex gap-3">
        <Avatar />
        <div className="min-w-0 pt-0.5 text-sm leading-relaxed text-slate-800 whitespace-pre-wrap">
          {children}
        </div>
      </div>
    );
  }
  return (
    <div className="flex justify-end">
      <div className="max-w-[85%] rounded-3xl bg-[#f4f4f4] px-4 py-2.5 text-sm leading-relaxed text-slate-800 whitespace-pre-wrap">
        {children}
      </div>
    </div>
  );
}

function Avatar() {
  return (
    <span className="w-7 h-7 shrink-0 rounded-full bg-slate-900 text-white flex items-center justify-center">
      <Sparkles className="w-3.5 h-3.5" />
    </span>
  );
}

// Inline "upload your logo" card shown inside the AI message.
function LogoRequestCard({ logo, entity = 'school', logoBusy, existing = false, onPick, onUseExisting, onSkip }) {
  const done = Boolean(logo?.theme);
  return (
    <div className="rounded-2xl border border-slate-200 bg-slate-50/70 p-3 max-w-md">
      <div className="flex items-center gap-2.5">
        {logo?.url ? (
          <img
            src={resolveMediaUrl(logo.url)}
            alt={`${entity} logo`}
            className="w-11 h-11 rounded-lg object-contain bg-white border border-slate-200 shrink-0"
          />
        ) : (
          <span className="w-11 h-11 rounded-lg bg-white border border-dashed border-slate-300 text-slate-400 flex items-center justify-center shrink-0">
            <Upload className="w-4 h-4" />
          </span>
        )}
        <div className="min-w-0 flex-1">
          <p className="text-[11px] font-bold text-slate-900 truncate">
            {done
              ? `Brand theme: ${logo.theme}`
              : existing
                ? 'Logo already on file'
                : `${entity.charAt(0).toUpperCase()}${entity.slice(1)} logo (PNG, JPG or SVG)`}
          </p>
          <p className="text-[10px] text-slate-500 truncate">
            {done
              ? 'Your website colours will match this logo.'
              : existing
                ? 'Use it and I will read its brand colour.'
                : 'Max 5 MB · colour is read automatically'}
          </p>
        </div>
      </div>

      <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
        {logo?.url && !done ? (
          <button
            type="button"
            onClick={onUseExisting}
            disabled={logoBusy}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-900 text-white text-[11px] font-bold hover:bg-slate-800 disabled:opacity-60"
          >
            {logoBusy ? <Loader2 className="w-3 h-3 animate-spin" /> : <CheckCircle2 className="w-3 h-3" />}
            Use this logo
          </button>
        ) : (
          <button
            type="button"
            onClick={onPick}
            disabled={logoBusy}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-900 text-white text-[11px] font-bold hover:bg-slate-800 disabled:opacity-60"
          >
            {logoBusy ? <Loader2 className="w-3 h-3 animate-spin" /> : <Upload className="w-3 h-3" />}
            {logo?.url ? 'Change logo' : 'Upload logo'}
          </button>
        )}
        {logo?.url && (
          <button
            type="button"
            onClick={onPick}
            disabled={logoBusy}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white text-[11px] font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-60"
          >
            <Upload className="w-3 h-3" /> Change
          </button>
        )}
        {done ? (
          <span className="inline-flex items-center gap-1 text-[10px] font-bold text-emerald-700">
            <CheckCircle2 className="w-3 h-3" /> Theme matched
          </span>
        ) : (
          <button
            type="button"
            onClick={onSkip}
            className="text-[11px] font-semibold text-slate-500 hover:text-slate-800 px-2 py-1.5"
          >
            Skip
          </button>
        )}
      </div>
    </div>
  );
}

function Dot({ delay }) {
  return (
    <span
      className="w-1.5 h-1.5 rounded-full bg-slate-400 animate-bounce"
      style={{ animationDelay: delay }}
    />
  );
}
