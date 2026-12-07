import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import {
  ArrowRight,
  CheckCircle2,
  ChevronLeft,
  ExternalLink,
  Globe,
  Info,
  Loader2,
  Lock,
  Monitor,
  Pencil,
  RefreshCw,
  Smartphone,
  Sparkles,
  Tablet,
  X,
  Zap,
} from 'lucide-react';
import { toast } from 'sonner';
import { apiFetch, apiStream } from '../api/client';
import { useAuth } from '../context/AuthContext';
import AiWebsitePreviewFrame from '../components/AiWebsitePreviewFrame';
import BuilderStepBar, { AI_BUILDER_STEPS, MANAGE_STEPS } from '../components/BuilderStepBar';
import ManageWebsitePanel from '../components/ManageWebsitePanel';
import AiChatComposer from '../components/AiChatComposer';
import { SITE_SAMPLE_THEMES, siteThemeById } from '../lib/siteThemes';
import { categoryLabelFor, isEduCategory, useCatalog } from '../lib/catalog';
import { sitePrompts } from '../lib/sitePrompts';
import { siteCopy } from '../lib/siteCategoryCopy';
import { getBrandName, useBrandName } from '../lib/brandName';

const DEVICES = [
  { id: 'mobile', icon: Smartphone, label: 'Mobile' },
  { id: 'tablet', icon: Tablet, label: 'Tablet' },
  { id: 'desktop', icon: Monitor, label: 'Desktop' },
];

const QUICK_PROMPTS = sitePrompts('school');

const EDU_CATEGORIES = ['school', 'coaching', 'university'];

const BUILD_STEPS = [
  { at: 15, label: 'Reading your business details' },
  { at: 40, label: 'Choosing theme & photos' },
  { at: 78, label: 'Writing content for every page' },
  { at: 96, label: 'Checking pages before review' },
];

const STORAGE_KEY = 'eduvault-ai-builder-v4';

function useIsMobile() {
  const [isMobile, setIsMobile] = useState(
    () => typeof window !== 'undefined' && window.matchMedia('(max-width: 640px)').matches
  );
  useEffect(() => {
    const mq = window.matchMedia('(max-width: 640px)');
    const onChange = (e) => setIsMobile(e.matches);
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);
  return isMobile;
}

export default function AiWebsiteBuilderPage({ defaultTab = 'ai' }) {
  const { school } = useAuth();
  const brandName = useBrandName();
  const [searchParams, setSearchParams] = useSearchParams();
  const requestedTab = searchParams.get('tab');
  const tab = requestedTab === 'manage' || requestedTab === 'ai' ? requestedTab : defaultTab;

  const [state, setState] = useState(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [step, setStep] = useState('chat'); // chat | building | review | done
  const [manageStep, setManageStep] = useState('theme');
  const [progress, setProgress] = useState(0);
  const [liveNote, setLiveNote] = useState('');
  const [draft, setDraft] = useState(null);
  const [previewUrl, setPreviewUrl] = useState('');
  const [device, setDevice] = useState('desktop');
  const [messages, setMessages] = useState([]);
  const [notifOpen, setNotifOpen] = useState(false);
  const [requesting, setRequesting] = useState(false);
  // Logo drives the brand colour: uploaded logo → suggested theme is used for the build.
  const [logo, setLogo] = useState({ url: '', theme: '' });
  const [logoBusy, setLogoBusy] = useState(false);
  const [logoSkipped, setLogoSkipped] = useState(false);
  const restoredRef = useRef(false);

  const setTab = (next) => setSearchParams({ tab: next }, { replace: true });
  const { items: catalogItems } = useCatalog();
  const prefill = state?.prefill || {};
  const siteCategory = prefill.category || school?.business_category || 'school';
  const isEduCategory = isEduCategory(catalogItems, siteCategory) || EDU_CATEGORIES.includes(siteCategory);
  const categoryLabel = categoryLabelFor(catalogItems, siteCategory) || 'Business';
  const quickPrompts = sitePrompts(siteCategory);

  const knownDetails = useMemo(
    () =>
      [
        { label: categoryLabel, value: prefill.school_name },
        { label: isEduCategory ? 'Board' : 'Certification', value: isEduCategory ? (prefill.board || '').replace(/\s*Affiliated$/i, '') : '' },
        { label: 'City', value: prefill.city },
        { label: isEduCategory ? 'Principal' : 'Owner', value: prefill.principal_name },
        { label: 'Phone', value: prefill.phone },
        { label: 'Email', value: prefill.email },
      ].filter((k) => k.value),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [prefill.board, prefill.city, prefill.email, prefill.phone, prefill.principal_name, prefill.school_name, categoryLabel, isEduCategory]
  );

  function readSession() {
    if (restoredRef.current) return null;
    restoredRef.current = true;
    try {
      const raw = sessionStorage.getItem(STORAGE_KEY);
      if (!raw) return null;
      const parsed = JSON.parse(raw);
      return parsed && typeof parsed === 'object' ? parsed : null;
    } catch {
      return null;
    }
  }

  async function loadPreviewToken() {
    try {
      const res = await apiFetch('/website/ai/builder/preview-token');
      if (res?.preview_url) setPreviewUrl(res.preview_url);
      return res?.preview_url || '';
    } catch {
      return '';
    }
  }

  async function load() {
    try {
      const res = await apiFetch('/website/ai/builder');
      setState(res);
      const saved = readSession();
      if (saved?.messages?.length) setMessages(saved.messages);
      const preview = res?.preview || null;
      if (preview) setDraft(preview);
      // Build with AI always opens the chat first — a draft just offers "review".
      setStep(res?.is_locked ? 'done' : 'chat');
      if ((res?.status === 'draft' || res?.is_locked) && res?.site_path) loadPreviewToken();
    } catch (err) {
      toast.error(err.message || 'Could not load AI builder');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    if (school?.role === 'super_admin') return undefined;
    load();
  }, [school?.id, school?.role]);

  useEffect(() => {
    if (!busy) return undefined;
    setProgress(4);
    const timer = setInterval(() => {
      setProgress((p) => (p >= 94 ? 94 : Math.min(94, p + Math.max(1, Math.round((94 - p) / 8)))));
    }, 550);
    return () => clearInterval(timer);
  }, [busy]);

  useEffect(() => {
    try {
      sessionStorage.setItem(STORAGE_KEY, JSON.stringify({ messages }));
    } catch {
      /* ignore */
    }
  }, [messages]);

  const remaining = state?.remaining ?? 0;
  const limit = state?.daily_limit ?? 3;
  const blocked = !state?.enabled || state?.is_locked || remaining <= 0;
  // AI always asks for the logo first; its colour decides the website theme.
  const askLogo = !logoSkipped && !logo.theme;
  const showLogoCard = !logoSkipped;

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
        toast.success(`Logo added — your website will use the ${data.suggested_theme} brand theme.`);
        // Keep the live site colour in sync too (also used by the Manage tab).
        apiFetch('/website/me/content', {
          method: 'PUT',
          body: JSON.stringify({ theme_color: data.suggested_theme, logo_url: data.url }),
        }).catch(() => {});
      } else {
        toast.success('Logo added');
      }
    } catch (err) {
      toast.error(err.message || 'Logo upload failed');
    } finally {
      setLogoBusy(false);
    }
  }

  async function handleSend(message) {
    if (busy || blocked) return;
    const nextMessages = [...messages, { from: 'user', text: message }];
    setMessages(nextMessages);
    setBusy(true);
    try {
      const payload = {
        one_liner: nextMessages.map((m) => m.text).join(' ').slice(0, 900),
        // A logo-derived theme is authoritative; otherwise AI picks the theme.
        auto_theme: !logo.theme,
        theme: logo.theme || '',
        tone: state?.tone || 'warm',
        language: state?.language || 'English',
        logo_url: logo.url || prefill.logo_url || '',
        school_name: prefill.school_name || school?.school_name || '',
        principal_name: prefill.principal_name || '',
        board: prefill.board || '',
        city: prefill.city || '',
        phone: prefill.phone || '',
        email: prefill.email || '',
        address: prefill.address || '',
        classes: prefill.classes || '',
      };
      let res = null;
      try {
        await apiStream('/website/ai/builder/stream-generate', payload, (ev) => {
          if (ev.event === 'stage') {
            setProgress((p) => Math.max(p, Math.min(96, Number(ev.pct) || p)));
            if (ev.label) setLiveNote(ev.label);
          } else if (ev.event === 'field') {
            setProgress((p) => Math.min(96, p + 4));
            if (ev.value) setLiveNote(ev.value);
          } else if (ev.event === 'done') {
            res = ev;
          }
        });
      } catch {
        res = await apiFetch('/website/ai/builder/quick-generate', {
          method: 'POST',
          body: JSON.stringify(payload),
        });
      }
      if (!res?.state) throw new Error('The AI returned nothing. Please retry.');
      setState(res.state);
      setDraft(res.state?.preview || res.data || null);
      setProgress(100);
      setLiveNote('');
      await loadPreviewToken();
      setMessages((prev) => [
        ...prev,
        { from: 'ai', text: 'Your website is ready. You can review it and finally publish your site.' },
      ]);
      await new Promise((r) => setTimeout(r, 500));
      setStep('review');
      toast.success('Website ready — review and publish.');
    } catch (err) {
      setStep('chat');
      const raw = err.message || '';
      const friendly =
        /401|api key/i.test(raw)
          ? `The AI provider key is not valid right now. Please contact ${getBrandName()} support.`
          : raw.length > 140
            ? `${raw.slice(0, 140)}…`
            : raw || 'Please try again.';
      setMessages((prev) => [...prev, { from: 'ai', text: `I could not finish that build. ${friendly}` }]);
      toast.error('AI generation failed');
    } finally {
      setBusy(false);
    }
  }

  async function handlePublish() {
    if (!draft) return;
    setBusy(true);
    try {
      const res = await apiFetch('/website/ai/builder/submit', {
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
          theme: draft.theme,
          publish: true,
        }),
      });
      setState(res.state);
      setDraft(res.state?.preview || draft);
      setStep('done');
      toast.success('Website published.');
    } catch (err) {
      toast.error(err.message || 'Publish failed');
    } finally {
      setBusy(false);
    }
  }

  async function handleRequestUnlock() {
    setRequesting(true);
    try {
      const res = await apiFetch('/website/ai/builder/request-unlock', {
        method: 'POST',
        body: JSON.stringify({}),
      });
      if (res?.state) setState((prev) => ({ ...(prev || {}), ...res.state }));
      setNotifOpen(false);
      toast.success(res?.message || 'Unlock requested');
    } catch (err) {
      toast.error(err.message || 'Could not send the request');
    } finally {
      setRequesting(false);
    }
  }

  const isMobile = useIsMobile();
  const themeId = draft?.theme;
  const tone = useMemo(() => siteThemeById(themeId) || SITE_SAMPLE_THEMES[0], [themeId]);

  const stepBarStep =
    tab === 'manage'
      ? manageStep
      : step === 'review' || step === 'done'
        ? 'review'
        : busy
          ? 'content'
          : 'chat';

  if (school?.role === 'super_admin') {
    return (
      <div className="p-6 max-w-lg text-sm text-slate-600 space-y-2">
        <p className="font-semibold text-slate-900">Same AI builder, per client</p>
        <p>
          Open a client in{' '}
          <Link className="text-brand-700 font-semibold" to="/admin/clients">
            Clients
          </Link>{' '}
          and use <span className="font-semibold">Build with AI</span> — it runs the exact same chat flow and API the
          client sees.
        </p>
      </div>
    );
  }

  if (loading) return <div className="p-8 text-sm text-slate-500">Loading your website...</div>;

  return (
    <div className="p-3 sm:p-5 max-w-6xl mx-auto space-y-3 pb-10">
      <div className="rounded-2xl bg-gradient-to-r from-[#111C3A] via-[#1E3A8A] to-[#7C2D12] text-white p-3 sm:p-4 shadow-lg">
        <div className="flex items-center gap-2">
          <h1 className="min-w-0 flex items-center gap-1.5 text-sm sm:text-lg font-black tracking-tight">
            <Sparkles className="w-4 h-4 sm:w-5 sm:h-5 text-amber-300 shrink-0" />
            <span className="truncate">AI Website Builder</span>
          </h1>

          <div className="ml-auto flex items-center gap-1 sm:gap-1.5 shrink-0">
            <div className="flex items-center rounded-full bg-white/10 border border-white/20 p-0.5">
              {[
                { id: 'ai', label: 'Build with AI', short: 'Build', icon: Sparkles },
                { id: 'manage', label: 'My Website', short: 'Edit', icon: Pencil },
              ].map(({ id, label, short, icon: Icon }) => (
                <button
                  key={id}
                  type="button"
                  onClick={() => setTab(id)}
                  title={id === 'ai' ? 'Chat with AI and build a new website' : 'Edit your live website yourself'}
                  className={`inline-flex items-center gap-1 text-[10px] sm:text-[11px] font-bold px-2 sm:px-3 py-1.5 rounded-full transition ${
                    tab === id ? 'bg-white text-[#1E3A8A]' : 'text-white/70 hover:text-white'
                  }`}
                >
                  <Icon className="w-3 h-3 sm:w-3.5 sm:h-3.5" />
                  <span className="sm:hidden">{short}</span>
                  <span className="hidden sm:inline">{label}</span>
                </button>
              ))}
            </div>

            {tab === 'ai' && !state?.is_locked && (
              <span className="hidden sm:inline-flex items-center gap-1 rounded-full bg-white/10 border border-white/20 px-2 py-1 text-[10px] font-bold">
                <Zap className="w-3 h-3 text-amber-300" /> {remaining} left
              </span>
            )}

            {tab === 'ai' && state?.is_locked && (
              <div className="relative">
                <button
                  type="button"
                  onClick={() => setNotifOpen((v) => !v)}
                  aria-label="Website locked"
                  className="inline-flex items-center gap-1 rounded-full bg-amber-400/15 border border-amber-300/40 px-2 py-1.5 text-[10px] font-bold text-amber-200 hover:bg-amber-400/25"
                >
                  <Lock className="w-3 h-3" />
                  <span className="hidden sm:inline">{state?.unlock_requested_at ? 'Requested' : 'Locked'}</span>
                </button>

                {notifOpen && (
                  <>
                    <button
                      type="button"
                      aria-label="Close notification"
                      onClick={() => setNotifOpen(false)}
                      className="fixed inset-0 z-40 cursor-default"
                    />
                    <div className="fixed left-3 right-3 top-16 sm:left-auto sm:right-4 sm:w-72 z-50 rounded-xl bg-white text-slate-800 shadow-2xl border border-slate-200 p-3">
                      <div className="flex items-start gap-2">
                        <Lock className="w-3.5 h-3.5 text-amber-600 mt-0.5 shrink-0" />
                        <p className="text-[11px] leading-snug font-semibold">
                          {state?.unlock_requested_at
                            ? `Unlock requested. ${brandName} support will reopen the builder shortly.`
                            : `Website locked after publishing. Ask ${brandName} to reopen it for a new AI build.`}
                        </p>
                        <button
                          type="button"
                          aria-label="Close"
                          onClick={() => setNotifOpen(false)}
                          className="ml-auto p-0.5 rounded text-slate-400 hover:text-slate-700 shrink-0"
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                      </div>
                      {state?.unlock_requested_at ? (
                        <div className="mt-2 text-[10px] font-bold text-emerald-600">Request pending</div>
                      ) : (
                        <button
                          type="button"
                          onClick={handleRequestUnlock}
                          disabled={requesting}
                          className="mt-2 w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg bg-[#1E3A8A] text-white text-[11px] font-bold hover:bg-[#172f6d] disabled:opacity-60"
                        >
                          {requesting ? <Loader2 className="w-3 h-3 animate-spin" /> : <Sparkles className="w-3 h-3" />}
                          Request unlock
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => {
                          setNotifOpen(false);
                          setTab('manage');
                        }}
                        className="mt-1.5 w-full text-[10px] font-bold text-slate-500 hover:text-slate-800"
                      >
                        Edit details in My Website
                      </button>
                    </div>
                  </>
                )}
              </div>
            )}

            {state?.site_path && state?.is_published && (
              <a
                href={state.site_path}
                target="_blank"
                rel="noreferrer"
                aria-label="View website"
                className="inline-flex items-center gap-1 rounded-full bg-white/10 border border-white/20 px-2 py-1.5 text-[10px] font-bold hover:bg-white/20"
              >
                <ExternalLink className="w-3 h-3" />
                <span className="hidden sm:inline">View</span>
              </a>
            )}
          </div>
        </div>

        <BuilderStepBar
          step={stepBarStep}
          steps={tab === 'ai' ? AI_BUILDER_STEPS : MANAGE_STEPS}
          lockReview={tab === 'ai' && !draft}
          allDone={tab === 'ai' && step === 'done'}
          onNavigate={(id) => {
            if (tab === 'manage') return setManageStep(id);
            if (id === 'chat' && !state?.is_locked) return setStep('chat');
            if (id === 'review' && draft) return setStep('review');
          }}
        />
      </div>

      {!state?.configured && tab === 'ai' && (
        <div className="rounded-xl border border-amber-200 bg-amber-50 text-amber-900 text-xs p-3 flex items-start gap-2">
          <Info className="w-4 h-4 mt-0.5 shrink-0" />
          AI is not configured yet. Ask your {brandName} account manager to add the API key.
        </div>
      )}

      {tab === 'manage' ? (
        <ManageWebsitePanel step={manageStep} onStepChange={setManageStep} onBuildWithAi={() => setTab('ai')} />
      ) : step === 'done' ? (
        <div className="rounded-2xl border border-emerald-200 bg-emerald-50/60 p-5 sm:p-6 text-center space-y-3">
          <CheckCircle2 className="w-12 h-12 text-emerald-600 mx-auto" />
          <h2 className="text-lg font-black text-emerald-900">Your website is live</h2>
          <p className="text-xs text-emerald-800 max-w-md mx-auto">
            AI has built and published your website. Need changes? Edit anytime in My Website, or ask AI for a fresh
            version.
          </p>
          <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
            {state?.site_path && (
              <a
                href={state.site_path}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-emerald-600 text-white text-xs font-bold hover:bg-emerald-700"
              >
                <ExternalLink className="w-3.5 h-3.5" /> View website
              </a>
            )}
            <button
              type="button"
              onClick={() => setTab('manage')}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-white border border-emerald-300 text-emerald-800 text-xs font-bold"
            >
              <Pencil className="w-3.5 h-3.5" /> Edit details
            </button>
            {state?.is_locked ? (
              <button
                type="button"
                onClick={handleRequestUnlock}
                disabled={requesting || Boolean(state?.unlock_requested_at)}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#1E3A8A] text-white text-xs font-bold hover:bg-[#172f6d] disabled:opacity-60"
              >
                {requesting ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Sparkles className="w-3.5 h-3.5" />}
                {state?.unlock_requested_at ? 'Unlock requested' : 'Build again with AI'}
              </button>
            ) : (
              <button
                type="button"
                onClick={() => setStep('chat')}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#1E3A8A] text-white text-xs font-bold hover:bg-[#172f6d]"
              >
                <Sparkles className="w-3.5 h-3.5" /> Build again with AI
              </button>
            )}
          </div>
          {state?.is_locked && (
            <p className="text-[10px] text-emerald-800/80 max-w-sm mx-auto">
              {state?.unlock_requested_at
                ? `Your request is with ${brandName} support.`
                : 'The AI builder locks after publishing to protect your live site. Tap “Build again with AI” to ask support to reopen it.'}
            </p>
          )}
        </div>
      ) : step === 'review' ? (
        <ReviewStep
          previewUrl={previewUrl}
          device={device}
          setDevice={setDevice}
          busy={busy}
          tone={tone}
          compact={isMobile}
          themeLabel={tone?.label}
          onPublish={handlePublish}
          onBack={() => setStep('chat')}
          onRefreshPreview={loadPreviewToken}
          onEditContent={() => {
            setTab('manage');
            setManageStep('content');
          }}
        />
      ) : (
        <div className="space-y-2">
          {draft && !busy && (
            <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2 flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
              <p className="min-w-0 text-[11px] font-semibold text-emerald-900 truncate">
                {state?.status === 'submitted'
                  ? 'This website is already published.'
                  : 'A website draft is ready for you.'}
              </p>
              <button
                type="button"
                onClick={() => setStep('review')}
                className="ml-auto shrink-0 inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-emerald-600 text-white text-[11px] font-bold hover:bg-emerald-700"
              >
                Review &amp; publish <ArrowRight className="w-3 h-3" />
              </button>
            </div>
          )}
          <AiChatComposer
            schoolName={prefill.school_name || school?.school_name}
            entity={siteCopy(siteCategory).entity.toLowerCase()}
            category={siteCategory}
            seed={String(school?.id || school?.slug || '')}
            known={knownDetails}
            messages={messages}
            busy={busy}
            disabled={blocked || askLogo}
            disabledNote={
              askLogo
                ? 'Upload your logo above (or tap Skip) to continue.'
                : state?.is_locked
                  ? 'Website is locked after publishing. Request an unlock to build again with AI.'
                  : !state?.enabled
                    ? 'AI builder is not available right now.'
                    : 'Daily AI limit reached. Try again tomorrow.'
            }
            quickPrompts={askLogo ? [] : quickPrompts}
            progress={progress}
            liveNote={liveNote}
            buildSteps={BUILD_STEPS}
            askLogo={askLogo}
            showLogoCard={showLogoCard}
            logo={{ url: logo.url || prefill.logo_url || '', theme: logo.theme }}
            logoBusy={logoBusy}
            onLogoUpload={handleLogoUpload}
            onUseExistingLogo={handleUseExistingLogo}
            onSkipLogo={() => setLogoSkipped(true)}
            onSend={handleSend}
          />
        </div>
      )}
    </div>
  );
}

function ReviewStep({
  previewUrl,
  device,
  setDevice,
  busy,
  tone,
  themeLabel,
  onPublish,
  onBack,
  onRefreshPreview,
  onEditContent,
  compact = false,
}) {
  const activeDevice = compact ? 'mobile' : device;
  const hex = tone?.hex || '#1e3a8a';
  return (
    <div className="space-y-2">
      {/* Sticky action bar: the review message + Publish stay visible without scrolling. */}
      <div className="sticky top-2 z-30 rounded-2xl border border-slate-200 bg-white/95 backdrop-blur px-3 sm:px-4 py-2.5 shadow-sm">
        <div className="flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
          <div className="min-w-0 flex-1">
            <p className="text-xs sm:text-sm font-black text-slate-900 truncate">Your website is ready</p>
            <p className="text-[10px] text-slate-500 truncate">
              Review it{themeLabel ? ` · ${themeLabel} theme` : ''} and publish when it looks right.
            </p>
          </div>
          <div className="flex items-center gap-1 shrink-0">
            <button
              type="button"
              onClick={onBack}
              aria-label="Back to chat"
              title="Back to chat"
              className="p-1.5 rounded-md border border-slate-200 text-slate-600 hover:bg-slate-100"
            >
              <ChevronLeft className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={onPublish}
              disabled={busy}
              className="inline-flex items-center gap-1.5 px-3 sm:px-4 py-2 rounded-xl bg-emerald-600 text-white text-[11px] sm:text-xs font-black hover:bg-emerald-700 disabled:opacity-60"
              style={{ boxShadow: `0 6px 16px ${hex}30` }}
            >
              {busy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Globe className="w-3.5 h-3.5" />}
              Publish
            </button>
          </div>
        </div>

        <div className="mt-1.5 flex items-center gap-1">
          {DEVICES.map(({ id, icon: Icon, label }) => (
            <button
              key={id}
              type="button"
              onClick={() => setDevice(id)}
              title={label}
              className={`p-1.5 rounded-md border ${
                compact && id !== 'mobile' ? 'hidden sm:inline-block' : ''
              } ${activeDevice === id ? 'bg-slate-900 text-white border-slate-900' : 'border-slate-200 text-slate-500'}`}
            >
              <Icon className="w-3 h-3" />
            </button>
          ))}
          <button
            type="button"
            onClick={onRefreshPreview}
            title="Refresh preview"
            className="p-1.5 rounded-md border border-slate-200 text-slate-500 hover:bg-slate-100"
          >
            <RefreshCw className="w-3 h-3" />
          </button>
          {onEditContent && (
            <button
              type="button"
              onClick={onEditContent}
              className="ml-auto text-[10px] font-bold px-2 py-1 rounded-md border border-slate-200 text-slate-600 hover:bg-slate-100"
            >
              Edit details later
            </button>
          )}
        </div>
      </div>

      <div className="rounded-2xl border border-slate-200 bg-white p-2 sm:p-3">
        <AiWebsitePreviewFrame
          src={previewUrl}
          device={activeDevice}
          height={compact ? 660 : 620}
          title="Website review"
        />
      </div>
    </div>
  );
}
