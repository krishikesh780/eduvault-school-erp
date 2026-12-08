import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  CheckCircle2,
  ChevronLeft,
  ExternalLink,
  Globe,
  Loader2,
  Monitor,
  RefreshCw,
  Smartphone,
  Sparkles,
  Tablet,
} from 'lucide-react';
import { toast } from 'sonner';
import { PageSkeleton } from './ui/Loading';
import { apiFetch, apiStream } from '../api/client';
import AiWebsitePreviewFrame from './AiWebsitePreviewFrame';
import AiChatComposer from './AiChatComposer';
import { SITE_SAMPLE_THEMES, siteThemeById } from '../lib/siteThemes';
import { siteHref } from '../lib/siteRoutes';
import { categoryLabelFor, useCatalog } from '../lib/catalog';
import { sitePrompts } from '../lib/sitePrompts';
import { refineActions } from '../lib/siteActions';
import { siteCopy } from '../lib/siteCategoryCopy';

// Same 3-stage conversational build the client sees — theme + photos are AI-picked.
const STEPS = [
  { id: 'chat', label: 'Tell AI' },
  { id: 'content', label: 'AI writes content' },
  { id: 'review', label: 'Review & publish' },
];

const BUILD_STEPS = [
  { at: 15, label: 'Reading the client profile' },
  { at: 40, label: 'Choosing theme & photos' },
  { at: 78, label: 'Writing content for every page' },
  { at: 96, label: 'Checking pages before review' },
];

const DEVICES = [
  { id: 'mobile', icon: Smartphone },
  { id: 'tablet', icon: Tablet },
  { id: 'desktop', icon: Monitor },
];

// Compact editor field used on the review screen (edit AI copy before publish).
function Field({ label, value, onChange, rows, onAi, aiBusy }) {
  const cls =
    'w-full px-2 py-1 text-[11px] border border-gray-200 rounded-md focus:outline-none focus:border-[#EE6330] bg-white';
  return (
    <label className="block">
      <span className="flex items-center justify-between gap-1 mb-0.5">
        <span className="block text-[9px] font-semibold text-gray-500">{label}</span>
        {onAi && (
          <button
            type="button"
            onClick={(e) => {
              e.preventDefault();
              onAi();
            }}
            disabled={aiBusy}
            title="Rewrite with AI"
            className="shrink-0 inline-flex items-center gap-0.5 text-[8px] font-bold text-[#EE6330] hover:text-[#c94f22] disabled:opacity-40"
          >
            {aiBusy ? <Loader2 className="w-2.5 h-2.5 animate-spin" /> : <Sparkles className="w-2.5 h-2.5" />}
            AI
          </button>
        )}
      </span>
      {rows ? (
        <textarea rows={rows} value={value || ''} onChange={(e) => onChange(e.target.value)} className={cls} />
      ) : (
        <input value={value || ''} onChange={(e) => onChange(e.target.value)} className={cls} />
      )}
    </label>
  );
}

export default function AdminAiWebsiteBuilder({ schoolId, website, themes = [], onWebsite, onPublished }) {
  const base = `/website/admin/clients/${schoolId}/ai-builder`;
  const [state, setState] = useState(null);
  const [site, setSite] = useState(website || null);
  const [loading, setLoading] = useState(true);
  const [step, setStep] = useState('chat');
  const [busy, setBusy] = useState(false);
  const [draft, setDraft] = useState(null);
  const [previewUrl, setPreviewUrl] = useState('');
  const [device, setDevice] = useState('desktop');
  const [progress, setProgress] = useState(0);
  const [liveNote, setLiveNote] = useState('');
  const [rewriting, setRewriting] = useState('');
  const [messages, setMessages] = useState([]);
  const [logo, setLogo] = useState({ url: '', theme: '' });
  const [logoBusy, setLogoBusy] = useState(false);
  const [logoSkipped, setLogoSkipped] = useState(false);

  const prefill = state?.prefill || {};
  const { items: catalogItems } = useCatalog();
  const category = String(
    website?.category ||
      website?.business_category ||
      state?.website?.category ||
      prefill.category ||
      'school'
  ).toLowerCase();
  const categoryLabel = categoryLabelFor(catalogItems, category) || category;
  const themeById = useMemo(() => {
    const map = new Map();
    (Array.isArray(themes) ? themes : []).forEach((t) => {
      if (t?.key) map.set(String(t.key).toLowerCase(), t);
    });
    return map;
  }, [themes]);
  const themeLabel = (key) => {
    const row = themeById.get(String(key || '').toLowerCase());
    return row?.label || String(key || '');
  };
  const themeSwatch = (key) => {
    const row = themeById.get(String(key || '').toLowerCase());
    return row?.swatch || row?.hex || '#cbd5e1';
  };
  // Offer this client's category designs only — no legacy skeletons, no other industry.
  const LEGACY_KEYS = ['royal', 'emerald', 'crimson', 'indigo'];
  const themeChoices = useMemo(() => {
    const allowed = new Set((state?.themes || []).map((k) => String(k).toLowerCase()));
    const pool = (Array.isArray(themes) ? themes : [])
      .filter((t) => t?.key && !LEGACY_KEYS.includes(String(t.key).toLowerCase()))
      .filter((t) => !allowed.size || allowed.has(String(t.key).toLowerCase()));
    const scoped = pool.filter((t) => String(t.category || 'school') === category);
    const list = (scoped.length ? scoped : pool).map((t) => ({
      key: t.key,
      label: t.label || t.key,
      swatch: t.swatch || t.hex || '#cbd5e1',
    }));
    const current = draft?.theme;
    if (current && !list.some((t) => t.key === current)) {
      list.unshift({ key: current, label: themeLabel(current), swatch: themeSwatch(current) });
    }
    return list.length ? list : (state?.themes || []).map((k) => ({ key: k, label: k, swatch: '#cbd5e1' }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state?.themes, themes, category, draft?.theme]);
  const copy = useMemo(() => siteCopy(category), [category]);
  const quickPrompts = useMemo(
    () =>
      sitePrompts(category, {
        brand: prefill.school_name || '',
        city: prefill.city || '',
        board: prefill.board || '',
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [category, prefill.school_name, prefill.city, prefill.board]
  );
  // Pre-build the chips start a build; once a draft exists they must refine it,
  // otherwise a click spends a whole generation and discards the operator's edits.
  const composerChips = draft
    ? refineActions(category, { themeKeys: themeChoices.map((t) => t.key), copy })
    : quickPrompts;
  // The logo comes first: its colour picks the theme, exactly like the client flow.
  const askLogo = !logoSkipped && !logo.theme && step === 'chat';

  async function handleUseExistingLogo() {
    const url = logo.url || prefill.logo_url;
    if (!url) return;
    setLogoBusy(true);
    try {
      const data = await apiFetch('/website/logo-theme', {
        method: 'POST',
        body: JSON.stringify({ url }),
      });
      setLogo({ url: data.logo_url || url, theme: data.theme || '' });
      toast.success(`Brand colour detected — ${data.theme} theme selected.`);
    } catch (err) {
      toast.error(err.message || 'Could not read the logo colours');
    } finally {
      setLogoBusy(false);
    }
  }

  async function handleLogoUpload(file) {
    if (!file) return;
    setLogoBusy(true);
    try {
      const fd = new FormData();
      fd.append('file', file);
      const data = await apiFetch('/media/school-logo', { method: 'POST', body: fd });
      setLogo({ url: data.url, theme: data.suggested_theme || '' });
      if (data.suggested_theme) {
        toast.success(`Logo added — ${data.suggested_theme} brand theme selected.`);
      } else {
        toast.success('Logo added');
      }
    } catch (err) {
      toast.error(err.message || 'Logo upload failed');
    } finally {
      setLogoBusy(false);
    }
  }

  const known = useMemo(
    () =>
      [
        { label: copy.entity, value: prefill.school_name },
        ...(copy.edu ? [{ label: 'Board', value: (prefill.board || '').replace(/\s*Affiliated$/i, '') }] : []),
        { label: copy.leader, value: prefill.principal_name },
        { label: 'City', value: prefill.city },
        { label: 'Phone', value: prefill.phone },
        { label: 'Email', value: prefill.email },
      ].filter((k) => k.value),
    [prefill.board, prefill.city, prefill.email, prefill.phone, prefill.principal_name, prefill.school_name, copy]
  );

  async function loadToken() {
    try {
      const res = await apiFetch(`${base}/preview-token`);
      if (res?.preview_url) setPreviewUrl(res.preview_url);
      return res?.preview_url || '';
    } catch {
      return '';
    }
  }

  async function load() {
    setLoading(true);
    try {
      const res = await apiFetch(base);
      setState(res?.state || null);
      setSite(res?.website || null);
      if (res?.state?.preview) setDraft(res.state.preview);
      setStep(res?.state?.status === 'draft' && res?.state?.preview ? 'review' : 'chat');
      if (res?.state?.status === 'draft' && res?.state?.preview) loadToken();
    } catch (err) {
      toast.error(err.message || 'Could not load the AI builder');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    if (!schoolId) return;
    setDraft(null);
    setPreviewUrl('');
    setMessages([]);
    setLogo({ url: '', theme: '' });
    setLogoSkipped(false);
    setStep('chat');
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [schoolId]);

  useEffect(() => {
    if (!busy) return undefined;
    setProgress(4);
    const timer = setInterval(() => {
      setProgress((p) => (p >= 94 ? 94 : Math.min(94, p + Math.max(1, Math.round((94 - p) / 8)))));
    }, 550);
    return () => clearInterval(timer);
  }, [busy]);

  function buildPayload(next) {
    return {
      one_liner: next.map((m) => m.text).join(' ').slice(0, 900),
      auto_theme: !logo.theme,
      theme: logo.theme || '',
      tone: 'warm',
      language: 'English',
      logo_url: logo.url || prefill.logo_url || '',
      school_name: prefill.school_name || '',
      principal_name: prefill.principal_name || '',
      board: prefill.board || '',
      city: prefill.city || '',
      phone: prefill.phone || '',
      email: prefill.email || '',
      address: prefill.address || '',
      classes: prefill.classes || '',
    };
  }

  function finishDraft(website, state, draft) {
    setState(state || null);
    setSite(website || null);
    onWebsite?.(website);
    setDraft(draft || null);
    setProgress(100);
    setMessages((prev) => [
      ...prev,
      { from: 'ai', text: 'Website is ready. Review it below and publish when it looks right.' },
    ]);
    setStep('review');
    toast.success('Draft ready — review and publish.');
  }

  async function handleSend(message, action = null) {
    if (busy) return;
    // Post-build a chip refines the existing draft instead of paying for a full
    // rebuild — the operator's own edits survive the click.
    if (draft && action?.kind === 'section') {
      const current = {
        tagline: draft.tagline,
        hero_title: draft.hero_title,
        about_description: draft.about?.description,
        principal_message: draft.about?.principal_message,
      }[action.section];
      setMessages((prev) => [...prev, { from: 'user', text: message }]);
      await rewriteField(action.section, current, (v) => {
        if (action.section === 'tagline') setHero('tagline', v);
        else if (action.section === 'hero_title') setHero('hero_title', v);
        else if (action.section === 'about_description') setNested('about', 'description', v);
        else if (action.section === 'principal_message') setNested('about', 'principal_message', v);
      }, action.tone);
      return;
    }
    if (draft && action?.kind === 'theme') {
      const pool = themeChoices.map((t) => t.key).filter(Boolean);
      const next = pool.find((k) => k !== String(draft.theme || '')) || pool[0];
      if (!next) {
        toast.error('No other design is available for this client.');
        return;
      }
      setMessages((prev) => [...prev, { from: 'user', text: message }, { from: 'ai', text: `Switched to the ${themeLabel(next) || next} design.` }]);
      setHero('theme', next);
      return;
    }
    const next = [...messages, { from: 'user', text: message }];
    setMessages(next);
    setBusy(true);
    setLiveNote('');
    setProgress(4);
    try {
      const payload = buildPayload(next);
      let finished = null;
      try {
        await apiStream(`${base}/stream-generate`, payload, (ev) => {
          if (ev.event === 'stage') {
            setProgress((p) => Math.max(p, Math.min(96, Number(ev.pct) || p)));
            if (ev.label) setLiveNote(ev.label);
          } else if (ev.event === 'field') {
            setProgress((p) => Math.min(96, p + 4));
            if (ev.value) setLiveNote(ev.value);
          } else if (ev.event === 'done') {
            finished = ev;
          }
        });
      } catch (streamErr) {
        // Older deployments / proxies without SSE: fall back to the batch call.
        const res = await apiFetch(`${base}/quick-generate`, {
          method: 'POST',
          body: JSON.stringify(payload),
        });
        finished = { data: res?.generated, state: res?.state };
      }
      if (!finished?.state) throw new Error('The AI stream returned nothing. Please retry.');
      await loadToken();
      finishDraft(finished.website || site, finished.state, finished.state?.preview || finished.data);
    } catch (err) {
      setStep('chat');
      const raw = err.message || '';
      const friendly =
        /401|api key/i.test(raw)
          ? 'The AI provider key is not valid right now.'
          : raw.length > 140
            ? `${raw.slice(0, 140)}…`
            : raw || 'Please try again.';
      setMessages((prev) => [...prev, { from: 'ai', text: `Build failed. ${friendly}` }]);
      toast.error('AI generation failed');
    } finally {
      setBusy(false);
      setLiveNote('');
    }
  }

  // Rewrite one section with AI, keeping every other edit intact.
  async function rewriteField(section, value, apply, tone = 'warm') {
    if (rewriting) return;
    const text = String(value || '').trim();
    if (!text) {
      toast.error('Nothing to rewrite yet — add a line first.');
      return;
    }
    setRewriting(section);
    try {
      const res = await apiFetch(`${base}/rewrite-section`, {
        method: 'POST',
        body: JSON.stringify({ section, text, tone: tone || 'warm' }),
      });
      if (res?.value) {
        apply(res.value);
        toast.success('Rewritten');
      }
      if (res?.state) setState(res.state);
    } catch (err) {
      toast.error(err.message || 'Rewrite failed');
    } finally {
      setRewriting('');
    }
  }

  async function handlePublish() {
    if (!draft) return;
    setBusy(true);
    try {
      const res = await apiFetch(`${base}/submit`, {
        method: 'POST',
        body: JSON.stringify({
          tagline: draft.tagline,
          hero_title: draft.hero_title,
          hero_subtitle: draft.hero_subtitle,
          about_description: draft.about?.description,
          principal_message: draft.about?.principal_message,
          admission_notice: draft.admissions?.admission_notice,
          classes_offered: draft.academics?.classes_offered,
          phone: draft.contact?.phone,
          email: draft.contact?.email,
          address: draft.contact?.address,
          city: draft.contact?.city,
          school_hours: draft.contact?.school_hours,
          board: copy.edu ? draft.board || prefill.board : '',
          theme: draft.theme,
          publish: true,
        }),
      });
      setState(res?.state || null);
      setSite(res?.website || null);
      setDraft(res?.state?.preview || draft);
      onWebsite?.(res?.website);
      onPublished?.(res?.website);
      toast.success('Website published for this client.');
    } catch (err) {
      toast.error(err.message || 'Publish failed');
    } finally {
      setBusy(false);
    }
  }

  const tone = useMemo(() => siteThemeById(draft?.theme) || SITE_SAMPLE_THEMES[0], [draft?.theme]);

  // Review preview must render the DRAFT: its theme + its generated copy.
  const previewSrc = useMemo(() => {
    if (!previewUrl) return '';
    const themeKey = draft?.theme || '';
    if (!themeKey) return previewUrl;
    return `${previewUrl}${previewUrl.includes('?') ? '&' : '?'}preview_theme=${encodeURIComponent(themeKey)}`;
  }, [previewUrl, draft?.theme]);

  // Inline edits on the generated draft (step 2 of every category's copy).
  function patchDraft(fn) {
    setDraft((d) => (d ? fn({ ...d }) : d));
  }
  function setHero(key, value) {
    patchDraft((d) => ({ ...d, [key]: value }));
  }
  function setNested(group, key, value) {
    patchDraft((d) => ({ ...d, [group]: { ...(d[group] || {}), [key]: value } }));
  }

  if (loading) {
    return <PageSkeleton variant="panel" />;
  }

  if (!state?.configured) {
    return (
      <div className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-[11px] text-amber-800">
        AI is not configured. Add the API key in AI Studio settings.
      </div>
    );
  }

  const stepIdx = busy ? 1 : STEPS.findIndex((s) => s.id === step);

  return (
    <div className="rounded-xl border border-orange-100 overflow-hidden bg-white">
      <div className="flex items-center gap-1 px-2.5 py-2 bg-[#FFFDF9] border-b border-orange-100">
        {STEPS.map((s, i) => {
          const active = s.id === (busy ? 'content' : step);
          const done = stepIdx > i;
          return (
            <React.Fragment key={s.id}>
              <button
                type="button"
                disabled={busy || (s.id === 'review' && !draft)}
                onClick={() => setStep(s.id)}
                className={`inline-flex items-center gap-1.5 px-2 py-1 rounded-md text-[10px] font-bold transition disabled:opacity-40 ${
                  active ? 'bg-[#1D2B4F] text-white' : done ? 'text-emerald-700' : 'text-gray-500 hover:bg-white'
                }`}
              >
                <span
                  className={`w-4 h-4 rounded-full flex items-center justify-center text-[8px] font-black ${
                    active ? 'bg-white/20' : done ? 'bg-emerald-100 text-emerald-700' : 'bg-gray-200 text-gray-600'
                  }`}
                >
                  {done ? <CheckCircle2 className="w-2.5 h-2.5" /> : i + 1}
                </span>
                {s.label}
              </button>
              {i < STEPS.length - 1 && <span className="text-gray-300 text-[10px]">›</span>}
            </React.Fragment>
          );
        })}
        <div className="ml-auto flex items-center gap-1">
          {site?.slug && (
            <a
              href={siteHref(site.category, site.slug)}
              target="_blank"
              rel="noreferrer"
              title="Open client website"
              className="p-1.5 rounded-md border border-orange-200 text-gray-500 hover:text-[#EE6330]"
            >
              <ExternalLink className="w-3 h-3" />
            </a>
          )}
          <button
            type="button"
            onClick={load}
            title="Reload builder"
            className="p-1.5 rounded-md border border-orange-200 text-gray-500 hover:text-[#EE6330]"
          >
            <RefreshCw className="w-3 h-3" />
          </button>
        </div>
      </div>

      {step === 'chat' && (
        <div className="p-2.5">
          <AiChatComposer
            schoolName={prefill.school_name}
            category={category}
            seed={String(schoolId || '')}
            known={known}
            messages={messages}
            busy={busy}
            disabled={askLogo}
            disabledNote={askLogo ? 'Upload the logo above (or tap Skip) to continue.' : ''}
            suggestions={askLogo ? [] : composerChips}
            progress={progress}
            liveNote={liveNote}
            buildSteps={BUILD_STEPS}
            askLogo={askLogo}
            entity={copy.entity.toLowerCase()}
            showLogoCard={!logoSkipped}
            logo={{ url: logo.url || prefill.logo_url || '', theme: logo.theme }}
            logoBusy={logoBusy}
            onLogoUpload={handleLogoUpload}
            onUseExistingLogo={handleUseExistingLogo}
            onSkipLogo={() => setLogoSkipped(true)}
            onSend={handleSend}
          />
        </div>
      )}

      {step === 'review' && (
        <div className="p-2.5 space-y-2">
          <div className="flex items-center gap-2 rounded-lg border border-emerald-200 bg-emerald-50 px-2.5 py-2">
            <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
            <div className="min-w-0 flex-1 text-[11px] font-bold text-emerald-900 truncate">
              Website is ready — review and publish
            </div>
            <button
              type="button"
              onClick={() => setStep('chat')}
              className="shrink-0 inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-emerald-300 bg-white text-[10px] font-bold text-emerald-800"
            >
              <ChevronLeft className="w-3 h-3" /> Back
            </button>
            <button
              type="button"
              onClick={handlePublish}
              disabled={busy}
              className="shrink-0 inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-600 text-white text-[10px] font-black disabled:opacity-60"
            >
              {busy ? <Loader2 className="w-3 h-3 animate-spin" /> : <Globe className="w-3 h-3" />}
              Publish
            </button>
          </div>

          {/* Theme picked by AI — switch it and the preview + publish follow. */}
          <div className="rounded-lg border border-orange-100 bg-[#FFFDF9] p-2 space-y-1">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[10px] font-bold uppercase tracking-wide text-gray-400">
                Theme · {themeLabel(draft?.theme) || '—'}
              </span>
              <span className="text-[9px] font-semibold text-gray-400">{categoryLabel} designs</span>
            </div>
            <div className="flex flex-wrap gap-1">
              {themeChoices.map((t) => {
                const on = (draft?.theme || '') === t.key;
                return (
                  <button
                    key={t.key}
                    type="button"
                    onClick={() => setHero('theme', t.key)}
                    title={t.label}
                    className={`inline-flex items-center gap-1 px-2 py-1 rounded-md border text-[10px] font-semibold ${
                      on
                        ? 'border-[#EE6330] bg-white text-[#1D2B4F]'
                        : 'border-gray-200 bg-white text-gray-500 hover:border-orange-200'
                    }`}
                  >
                    <span
                      className="w-2 h-2 rounded-full border border-white shadow"
                      style={{ backgroundColor: t.swatch }}
                    />
                    {t.label}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Edit the generated copy — labels come from this client's category. */}
          <div className="rounded-lg border border-gray-200 p-2 space-y-1.5">
            <div className="text-[10px] font-bold uppercase tracking-wide text-gray-400">
              Content · edit before publishing
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
              <Field
                label="Tagline"
                value={draft?.tagline}
                onChange={(v) => setHero('tagline', v)}
                onAi={() => rewriteField('tagline', draft?.tagline, (v) => setHero('tagline', v))}
                aiBusy={rewriting === 'tagline'}
              />
              <Field
                label="Hero title"
                value={draft?.hero_title}
                onChange={(v) => setHero('hero_title', v)}
                onAi={() => rewriteField('hero_title', draft?.hero_title, (v) => setHero('hero_title', v))}
                aiBusy={rewriting === 'hero_title'}
              />
              <Field
                label="Hero subtitle"
                value={draft?.hero_subtitle}
                onChange={(v) => setHero('hero_subtitle', v)}
                rows={2}
                onAi={() =>
                  rewriteField('hero_subtitle', draft?.hero_subtitle, (v) => setHero('hero_subtitle', v))
                }
                aiBusy={rewriting === 'hero_subtitle'}
              />
              <Field
                label={copy.aboutTitle}
                value={draft?.about?.description}
                onChange={(v) => setNested('about', 'description', v)}
                rows={2}
                onAi={() =>
                  rewriteField('about_description', draft?.about?.description, (v) =>
                    setNested('about', 'description', v)
                  )
                }
                aiBusy={rewriting === 'about_description'}
              />
              <Field
                label={copy.messageLabel}
                value={draft?.about?.principal_message}
                onChange={(v) => setNested('about', 'principal_message', v)}
                rows={2}
                onAi={() =>
                  rewriteField('principal_message', draft?.about?.principal_message, (v) =>
                    setNested('about', 'principal_message', v)
                  )
                }
                aiBusy={rewriting === 'principal_message'}
              />
              <Field
                label={copy.admissionsNotice}
                value={draft?.admissions?.admission_notice}
                onChange={(v) => setNested('admissions', 'admission_notice', v)}
                rows={2}
                onAi={() =>
                  rewriteField('admission_notice', draft?.admissions?.admission_notice, (v) =>
                    setNested('admissions', 'admission_notice', v)
                  )
                }
                aiBusy={rewriting === 'admission_notice'}
              />
              <Field
                label={copy.id === 'school' ? 'Classes offered' : `${copy.services} offered`}
                value={draft?.academics?.classes_offered}
                onChange={(v) => setNested('academics', 'classes_offered', v)}
              />
              <Field
                label={copy.hoursLabel}
                value={draft?.contact?.school_hours}
                onChange={(v) => setNested('contact', 'school_hours', v)}
              />
              <Field
                label="Phone"
                value={draft?.contact?.phone}
                onChange={(v) => setNested('contact', 'phone', v)}
              />
              <Field
                label="Email"
                value={draft?.contact?.email}
                onChange={(v) => setNested('contact', 'email', v)}
              />
              <Field
                label="Address"
                value={draft?.contact?.address}
                onChange={(v) => setNested('contact', 'address', v)}
              />
              <Field label="City" value={draft?.contact?.city} onChange={(v) => setNested('contact', 'city', v)} />
            </div>
          </div>

          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-1">
              {DEVICES.map((d) => (
                <button
                  key={d.id}
                  type="button"
                  onClick={() => setDevice(d.id)}
                  title={d.id}
                  className={`p-1 rounded border ${
                    device === d.id ? 'bg-[#1D2B4F] text-white border-[#1D2B4F]' : 'border-orange-200 text-gray-500'
                  }`}
                >
                  <d.icon className="w-3 h-3" />
                </button>
              ))}
              <button
                type="button"
                onClick={loadToken}
                title="Refresh preview"
                className="p-1 rounded border border-orange-200 text-gray-500"
              >
                <RefreshCw className="w-3 h-3" />
              </button>
            </div>
            {site?.slug && (
              <a
                href={`${siteHref(site.category || category, site.slug)}?preview_theme=${encodeURIComponent(
                  draft?.theme || ''
                )}`}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1 px-2 py-1 rounded border border-orange-200 text-[10px] font-bold text-[#1D2B4F]"
              >
                <ExternalLink className="w-3 h-3" /> Open
              </a>
            )}
          </div>

          <AiWebsitePreviewFrame src={previewSrc} device={device} height={460} title="Website review" />
        </div>
      )}
    </div>
  );
}
