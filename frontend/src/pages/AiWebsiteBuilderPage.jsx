import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import {
  ArrowRight,
  BookOpen,
  Building2,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  ExternalLink,
  Globe,
  Info,
  Loader2,
  Lock,
  Monitor,
  Palette,
  Pencil,
  Phone,
  RefreshCw,
  RotateCcw,
  Save,
  Smartphone,
  Sparkles,
  Tablet,
  Upload,
  Wand2,
  X,
  Zap,
} from 'lucide-react';
import { toast } from 'sonner';
import { apiFetch, resolveMediaUrl } from '../api/client';
import { useAuth } from '../context/AuthContext';
import AiWebsitePreviewFrame from '../components/AiWebsitePreviewFrame';
import BuilderStepBar, { AI_BUILDER_STEPS, MANAGE_STEPS } from '../components/BuilderStepBar';
import WebsiteGalleryManager from '../components/WebsiteGalleryManager';
import WebsiteVideoManager from '../components/WebsiteVideoManager';
import ManageWebsitePanel from '../components/ManageWebsitePanel';
import { mergeLiveSamples, normalizeSiteTheme, SITE_SAMPLE_THEMES, SITE_THEME_IDS, siteThemeById } from '../lib/siteThemes';
import { THEME_IMAGE_SLOTS } from '../lib/themeImages';

const BOARDS = ['CBSE', 'ICSE', 'IB / Cambridge', 'State Board', 'CBSE + IB'];

// Same 4 portfolio samples shown on the Super Admin index page (single source of truth).
const THEMES = SITE_SAMPLE_THEMES;

function useIsMobile() {
  const [isMobile, setIsMobile] = useState(
    () => typeof window !== 'undefined' && window.matchMedia('(max-width: 640px)').matches,
  );
  useEffect(() => {
    const mq = window.matchMedia('(max-width: 640px)');
    const onChange = (e) => setIsMobile(e.matches);
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);
  return isMobile;
}

const TONES = THEMES.map(({ id, label, hex }) => ({ id, label, hex }));
const VOICE_TONES = ['warm', 'professional', 'premium', 'friendly'];
const TICKER = [
  'Header & Navigation',
  'Hero Section',
  'About Us',
  'Academics & Programmes',
  'Admissions',
  'Student Gallery',
  'Parent FAQs',
  'Contact Details',
  'Footer',
];
const DEVICES = [
  { id: 'mobile', icon: Smartphone, label: 'Mobile' },
  { id: 'tablet', icon: Tablet, label: 'Tablet' },
  { id: 'desktop', icon: Monitor, label: 'Desktop' },
];
const STORAGE_KEY = 'eduvault-ai-builder-v3';

const DEFAULT_FORM = {
  one_liner: '',
  preset: 'cbse',
  school_name: '',
  brand_name: '',
  principal_name: '',
  tagline: '',
  address: '',
  city: '',
  board: '',
  classes: '',
  subjects: '',
  phone: '',
  email: '',
  logo_url: '',
  theme: 'emerald',
  language: 'English',
  tone: 'warm',
};

const REWRITE_PATHS = {
  tagline: 'tagline',
  hero_title: 'hero_title',
  hero_subtitle: 'hero_subtitle',
  about_title: 'about.title',
  about_description: 'about.description',
  principal_message: 'about.principal_message',
  admission_notice: 'admissions.admission_notice',
  footer_note: 'footer.note',
};

function readTextAt(draft, path) {
  return path.split('.').reduce((acc, key) => (acc && acc[key] != null ? acc[key] : ''), draft) || '';
}

export default function AiWebsiteBuilderPage({ defaultTab = 'ai' }) {
  const { school } = useAuth();
  const [searchParams, setSearchParams] = useSearchParams();
  const requestedTab = searchParams.get('tab');
  const tab = requestedTab === 'manage' || requestedTab === 'ai' ? requestedTab : defaultTab;

  const [state, setState] = useState(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [rewriting, setRewriting] = useState('');
  const [savingDraft, setSavingDraft] = useState(false);
  const [step, setStep] = useState('theme'); // 'theme' | 'details' | 1 | 'ready' | 2 | 3
  const [manageStep, setManageStep] = useState('theme');
  const [progress, setProgress] = useState(0);
  const [draft, setDraft] = useState(null);
  const [previewUrl, setPreviewUrl] = useState('');
  const [device, setDevice] = useState('desktop');
  const [tickerIdx, setTickerIdx] = useState(0);
  const [form, setForm] = useState(DEFAULT_FORM);
  const [samples, setSamples] = useState(SITE_SAMPLE_THEMES);
  const [sampleSlug, setSampleSlug] = useState('');
  const [themeImages, setThemeImages] = useState({});
  const [website, setWebsite] = useState(null);
  const [uploadingSlot, setUploadingSlot] = useState('');
  const [notifOpen, setNotifOpen] = useState(false);
  const [requesting, setRequesting] = useState(false);
  const logoRef = useRef(null);
  const restoredRef = useRef(false);

  const set = (key, val) => setForm((prev) => ({ ...prev, [key]: val }));
  const setTab = (next) => setSearchParams({ tab: next }, { replace: true });

  async function loadPreviewToken() {
    try {
      const res = await apiFetch('/website/ai/builder/preview-token');
      if (res?.preview_url) setPreviewUrl(res.preview_url);
      return res?.preview_url || '';
    } catch {
      return '';
    }
  }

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

  async function load() {
    try {
      const [res, sampleRes] = await Promise.all([
        apiFetch('/website/ai/builder'),
        apiFetch('/public/website-samples').catch(() => null),
      ]);
      apiFetch('/website/me')
        .then((me) => {
          setWebsite(me || null);
          setThemeImages(me?.theme_images && typeof me.theme_images === 'object' ? me.theme_images : {});
        })
        .catch(() => {});
      const live = sampleRes?.samples?.length ? mergeLiveSamples(sampleRes.samples) : SITE_SAMPLE_THEMES;
      if (sampleRes?.samples?.length) setSamples(live);
      const liveThemeIds = live.map((t) => t.id);
      if (sampleRes?.preview_slug) setSampleSlug(sampleRes.preview_slug);
      setState(res);
      const saved = readSession();
      const p = res?.prefill || {};
      const preview = res?.preview || {};
      setForm((prev) => ({
        ...prev,
        ...(saved?.form || {}),
        school_name: p.school_name || saved?.form?.school_name || preview.brand_name || school?.school_name || '',
        brand_name: p.brand_name || saved?.form?.brand_name || preview.brand_name || '',
        principal_name: p.principal_name || saved?.form?.principal_name || '',
        tagline: p.tagline || saved?.form?.tagline || preview.tagline || '',
        city: p.city || saved?.form?.city || preview.contact?.city || school?.city || '',
        board: (p.board || saved?.form?.board || preview.board || '').replace(/\s*Affiliated$/i, '').trim(),
        phone: p.phone || saved?.form?.phone || preview.contact?.phone || school?.phone || '',
        email: p.email || saved?.form?.email || preview.contact?.email || school?.email || '',
        address: p.address || saved?.form?.address || preview.contact?.address || '',
        classes: p.classes || saved?.form?.classes || preview.academics?.classes_offered || '',
        logo_url: p.logo_url || saved?.form?.logo_url || res?.brief?.logo_url || '',
        theme: normalizeSiteTheme(p.theme || saved?.form?.theme || preview.theme || '', liveThemeIds),
      }));
      if (preview) setDraft((prev) => saved?.draft || prev || preview);
      if (res?.is_locked) setStep(res?.preview ? 'review' : 'theme');
      else if (saved?.step === 2 && saved?.draft) setStep('review');
      else if (res?.status === 'draft' && res?.preview) setStep('review');
      else if (saved?.step === 'content') setStep('content');
      if ((res?.status === 'draft' || saved?.draft) && res?.site_path) loadPreviewToken();
    } catch (err) {
      toast.error(err.message || 'Could not load AI builder');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    if (school?.role === 'super_admin') return;
    load();
  }, [school?.role]);

  useEffect(() => {
    if (step !== 1) return undefined;
    const timer = setInterval(() => setTickerIdx((i) => (i + 1) % TICKER.length), 700);
    return () => clearInterval(timer);
  }, [step]);

  useEffect(() => {
    if (step !== 1) return undefined;
    setProgress(5);
    const timer = setInterval(() => {
      setProgress((p) => (p >= 92 ? 92 : Math.min(92, p + Math.max(1, Math.round((92 - p) / 9)))));
    }, 650);
    return () => clearInterval(timer);
  }, [step]);

  useEffect(() => {
    if (!draft || step !== 'review') return undefined;
    const timer = setTimeout(() => {
      apiFetch('/website/ai/builder/draft', {
        method: 'POST',
        body: JSON.stringify({ generated: draft, brief: state?.brief }),
      })
        .then((res) => res?.state && setState((prev) => ({ ...(prev || {}), ...res.state })))
        .catch(() => {});
      try {
        sessionStorage.setItem(STORAGE_KEY, JSON.stringify({ step, draft, form }));
      } catch {
        /* ignore */
      }
    }, 1500);
    return () => clearTimeout(timer);
  }, [draft, step]);

  const remaining = state?.remaining ?? 0;
  const limit = state?.daily_limit ?? 3;
  const blocked = !state?.enabled || state?.is_locked || remaining <= 0;
  const completeness = state?.completeness ?? 0;
  const missing = state?.missing || [];
  const rewritesLeft = state?.rewrites_left ?? 0;

  // Themes enabled by Super Admin in the Module Catalog.
  const allowedThemeIds = useMemo(
    () =>
      Array.isArray(state?.themes) && state.themes.length
        ? state.themes
        : samples.length
          ? samples.map((s) => s.id)
          : SITE_THEME_IDS,
    [state?.themes, samples]
  );
  const visibleSamples = useMemo(
    () => samples.filter((s) => allowedThemeIds.includes(s.id)),
    [samples, allowedThemeIds]
  );

  useEffect(() => {
    if (!form.theme) return;
    if (!allowedThemeIds.includes(form.theme)) set('theme', allowedThemeIds[0]);
  }, [allowedThemeIds.join(','), form.theme]);

  const themeHex = useMemo(() => {
    const key = draft?.theme || form.theme;
    return (
      TONES.find((t) => t.id === key)?.hex ||
      samples.find((s) => s.id === key)?.hex ||
      '#1e3a8a'
    );
  }, [draft?.theme, form.theme, samples]);

  async function handleLogo(file) {
    if (!file) return;
    setUploading(true);
    try {
      const fd = new FormData();
      fd.append('file', file);
      const data = await apiFetch('/media/school-logo', { method: 'POST', body: fd });
      set('logo_url', data.url);
      toast.success('Logo uploaded');
    } catch (err) {
      toast.error(err.message || 'Logo upload failed');
    } finally {
      setUploading(false);
    }
  }

  function payloadFromForm() {
    const payload = {};
    Object.entries(form).forEach(([k, v]) => {
      if (typeof v === 'string' && v.trim()) payload[k] = v.trim();
    });
    return payload;
  }

  async function handleGenerate() {
    if (!form.school_name.trim()) {
      toast.error('School name is required');
      return;
    }
    setBusy(true);
    setStep(1);
    setTickerIdx(0);
    setProgress(5);
    try {
      const res = await apiFetch('/website/ai/builder/quick-generate', {
        method: 'POST',
        body: JSON.stringify(payloadFromForm()),
      });
      setState(res.state);
      setDraft(res.state?.preview || null);
      setProgress(100);
      await loadPreviewToken();
      await new Promise((r) => setTimeout(r, 600));
      setStep('review');
      toast.success('Website ready — review and publish.');
    } catch (err) {
      setStep('content');
      toast.error(err.message || 'AI generation failed');
      load();
    } finally {
      setBusy(false);
    }
  }

  useEffect(() => {
    if (tab !== 'ai' || loading) return undefined;
    // Keep theme images + gallery in sync when coming back from My Website.
    apiFetch('/website/me')
      .then((me) => {
        if (!me) return;
        setWebsite(me);
        setThemeImages(me.theme_images && typeof me.theme_images === 'object' ? me.theme_images : {});
      })
      .catch(() => {});
    return undefined;
  }, [tab]);

  async function persistThemeSelection(themeId) {
    try {
      await apiFetch('/website/me/content', {
        method: 'PUT',
        body: JSON.stringify({ theme_color: themeId }),
      });
    } catch {
      /* theme is also sent with the AI generate payload */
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

  async function handleSlotUpload(key, file) {
    if (!file) return;
    setUploadingSlot(key);
    try {
      const fd = new FormData();
      fd.append('file', file);
      const media = await apiFetch('/media/website-image', { method: 'POST', body: fd });
      const next = { ...themeImages, [key]: media.url };
      setThemeImages(next);
      await apiFetch('/website/me/images', {
        method: 'PUT',
        body: JSON.stringify({ theme_images: next }),
      });
      toast.success('Image updated');
    } catch (err) {
      toast.error(err.message || 'Image upload failed');
    } finally {
      setUploadingSlot('');
    }
  }

  async function handleSlotReset(key) {
    const next = { ...themeImages };
    delete next[key];
    setThemeImages(next);
    try {
      await apiFetch('/website/me/images', {
        method: 'PUT',
        body: JSON.stringify({ theme_images: next }),
      });
      toast.success('Image reset');
    } catch (err) {
      toast.error(err.message || 'Could not reset image');
    }
  }

  async function saveDraft(silent = false) {
    if (!draft) return;
    setSavingDraft(true);
    try {
      const res = await apiFetch('/website/ai/builder/draft', {
        method: 'POST',
        body: JSON.stringify({ generated: draft, brief: state?.brief }),
      });
      if (res?.state) setState((prev) => ({ ...(prev || {}), ...res.state }));
      if (!silent) toast.success('Draft saved');
    } catch (err) {
      if (!silent) toast.error(err.message || 'Could not save draft');
    } finally {
      setSavingDraft(false);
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
      setStep(3);
      try {
        sessionStorage.removeItem(STORAGE_KEY);
      } catch {
        /* ignore */
      }
      toast.success('Website published.');
    } catch (err) {
      toast.error(err.message || 'Publish failed');
    } finally {
      setBusy(false);
    }
  }

  async function handleRewrite(section) {
    if (!draft) return;
    const path = REWRITE_PATHS[section];
    const currentText = readTextAt(draft, path);
    if (!currentText.trim()) {
      toast.error('Add text first, then let AI polish it.');
      return;
    }
    setRewriting(section);
    try {
      const res = await apiFetch('/website/ai/builder/rewrite-section', {
        method: 'POST',
        body: JSON.stringify({ section, text: currentText, tone: form.tone }),
      });
      patch(path, res.value);
      if (res.state) setState((prev) => ({ ...(prev || {}), ...res.state }));
      toast.success('Rewritten');
    } catch (err) {
      toast.error(err.message || 'Rewrite failed');
    } finally {
      setRewriting('');
    }
  }

  const isMobile = useIsMobile();

  const patch = (path, value) =>
    setDraft((prev) => {
      if (!prev) return prev;
      const next = {
        ...prev,
        about: { ...prev.about },
        academics: { ...prev.academics },
        admissions: { ...prev.admissions },
        contact: { ...prev.contact },
        footer: { ...prev.footer },
      };
      if (path.includes('.')) {
        const [a, b] = path.split('.');
        next[a][b] = value;
      } else {
        next[path] = value;
      }
      return next;
    });

  if (school?.role === 'super_admin') {
    return (
      <div className="p-6 text-sm text-slate-600">
        This builder is for school accounts. Manage limits in{' '}
        <Link className="text-brand-700 font-semibold" to="/admin/ai-studio">AI Studio</Link>.
      </div>
    );
  }

  if (loading) return <div className="p-8 text-sm text-slate-500">Loading your website...</div>;

  return (
    <div className="p-3 sm:p-5 max-w-7xl mx-auto space-y-3 pb-24">
      <div className="rounded-2xl bg-gradient-to-r from-[#111C3A] via-[#1E3A8A] to-[#7C2D12] text-white p-3 sm:p-4 shadow-lg">
        {/* Row 1: title · tabs · status */}
        <div className="flex items-center gap-2">
          <h1 className="min-w-0 flex items-center gap-1.5 text-sm sm:text-lg font-black tracking-tight">
            <Sparkles className="w-4 h-4 sm:w-5 sm:h-5 text-amber-300 shrink-0" />
            <span className="hidden sm:inline truncate">AI Website Builder</span>
            <span className="sm:hidden truncate">AI Builder</span>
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
                  aria-label={label}
                  title={
                    id === 'ai'
                      ? 'AI writes a new website for you (uses an AI build, locks after publishing)'
                      : 'Edit your existing website yourself (no AI credits, never locks)'
                  }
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
                  className="relative inline-flex items-center gap-1 rounded-full bg-amber-400/15 border border-amber-300/40 px-2 py-1.5 text-[10px] font-bold text-amber-200 hover:bg-amber-400/25"
                >
                  <Lock className="w-3 h-3" />
                  <span className="sm:hidden">{state?.unlock_requested_at ? 'Sent' : 'Lock'}</span>
                  <span className="hidden sm:inline">{state?.unlock_requested_at ? 'Requested' : 'Locked'}</span>
                  <span className="absolute -top-1 -right-1 w-2 h-2 rounded-full bg-amber-300 animate-pulse" />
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
                            ? 'Unlock requested. EduVault support will reopen the builder shortly.'
                            : 'Website locked after publishing. Ask EduVault to reopen it for a new AI build.'}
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
                        onClick={() => { setNotifOpen(false); setTab('manage'); }}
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

        {/* Row 2: steps — worded per tab so the two flows stay distinguishable */}
        <BuilderStepBar
          step={tab === 'ai' ? step : manageStep}
          steps={tab === 'ai' ? AI_BUILDER_STEPS : MANAGE_STEPS}
          lockReview={tab === 'ai' && !draft}
          onNavigate={(id) => {
            if (tab === 'ai') {
              if (id === 'review' && !draft) return;
              setStep(id);
            } else {
              setManageStep(id);
            }
          }}
        />
      </div>

      {!state?.configured && tab === 'ai' && (
        <div className="rounded-xl border border-amber-200 bg-amber-50 text-amber-900 text-xs p-3 flex items-start gap-2">
          <Info className="w-4 h-4 mt-0.5 shrink-0" />
          AI is not configured yet. Ask your EduVault account manager to add the API key.
        </div>
      )}

      {tab === 'manage' ? (
        <div className="rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-[11px] leading-relaxed text-slate-600 flex items-start gap-2">
          <Pencil className="w-3.5 h-3.5 mt-0.5 shrink-0 text-slate-500" />
          <p>
            <span className="font-black text-slate-900">My Website — you edit it yourself.</span>{' '}
            Change the design, photos and text of your existing website. Saves instantly, publish
            whenever you want. No AI credits are used and nothing gets locked.
          </p>
        </div>
      ) : (
        <div className="rounded-xl border border-amber-200 bg-amber-50 px-3 py-2.5 text-[11px] leading-relaxed text-amber-900 flex items-start gap-2">
          <Sparkles className="w-3.5 h-3.5 mt-0.5 shrink-0 text-amber-600" />
          <p>
            <span className="font-black">Build with AI — the AI writes a brand-new website.</span>{' '}
            Pick a theme, give your school details and the AI writes every section and builds a new
            draft. Uses 1 AI build and the builder locks after you publish; use{' '}
            <span className="font-bold">My Website</span> for small edits later.
          </p>
        </div>
      )}

      {tab === 'manage' ? (
        <ManageWebsitePanel
          step={manageStep}
          onStepChange={setManageStep}
          onBuildWithAi={() => setTab('ai')}
        />
      ) : step === 'theme' ? (
        <ThemeStep
          theme={form.theme}
          samples={visibleSamples}
          previewSlug={sampleSlug}
          compact={isMobile}
          onTheme={(id) => { set('theme', id); persistThemeSelection(id); }}
          onNext={() => setStep('images')}
          onManual={() => setTab('manage')}
          isLocked={state?.is_locked}
        />
      ) : step === 'images' ? (
        <ImagesStep
          themeImages={themeImages}
          onUpload={handleSlotUpload}
          onReset={handleSlotReset}
          uploadingSlot={uploadingSlot}
          website={website}
          onWebsite={(next) => next && setWebsite(next)}
          onNext={() => setStep('content')}
          onBack={() => setStep('theme')}
        />
      ) : step === 'content' ? (
        <ContentStep
          form={form}
          set={set}
          sample={siteThemeById(form.theme, samples)}
          blocked={blocked}
          busy={busy}
          isLocked={state?.is_locked}
          remaining={remaining}
          limit={limit}
          onGenerate={handleGenerate}
          onBack={() => setStep('images')}
          onRequestUnlock={handleRequestUnlock}
          unlockRequested={Boolean(state?.unlock_requested_at)}
          requesting={requesting}
        />
      ) : step === 1 ? (
        <GeneratingPanel tickerIdx={tickerIdx} progress={progress} theme={form.theme} schoolName={form.school_name} />
      ) : (
        <ReviewStep
          draft={draft}
          previewUrl={previewUrl}
          device={device}
          setDevice={setDevice}
          busy={busy}
          theme={form.theme}
          compact={isMobile}
          onPublish={handlePublish}
          onBack={() => setStep('content')}
          onEditContent={() => { setTab('manage'); setManageStep('content'); }}
          onRefreshPreview={loadPreviewToken}
        />
      )}
    </div>
  );
}

function GeneratingPanel({ tickerIdx, progress = 0, theme = 'royal', schoolName = '' }) {
  const tone = THEMES.find((t) => t.id === theme) || THEMES[0];
  const pct = Math.min(100, Math.max(0, Math.round(progress)));
  return (
    <div className="rounded-3xl border border-slate-200 bg-white overflow-hidden">
      <div
        className="min-h-[62vh] flex flex-col items-center justify-center text-center px-6 py-14"
        style={{ background: `linear-gradient(160deg, ${tone.hex}14, #ffffff 55%)` }}
      >
        <span
          className="w-16 h-16 rounded-2xl flex items-center justify-center text-white shadow-lg"
          style={{ backgroundColor: tone.hex }}
        >
          <Sparkles className="w-7 h-7" />
        </span>
        <h2 className="mt-5 text-xl sm:text-2xl font-black text-slate-900">
          Building your website…
        </h2>
        <p className="mt-1.5 text-xs text-slate-500 max-w-md">
          {tone.label} theme · every page is being written and filled with{' '}
          {schoolName || 'your school'} details. Please keep this tab open — usually 20–40 seconds.
        </p>

        <div className="mt-7 w-full max-w-md">
          <div className="flex items-center justify-between text-[11px] font-bold text-slate-600 mb-1.5">
            <span>Generating all pages</span>
            <span className="tabular-nums text-slate-900 text-sm font-black">{pct}%</span>
          </div>
          <div className="w-full h-2.5 rounded-full bg-slate-200/80 overflow-hidden">
            <div
              className="h-full rounded-full transition-all duration-500 ease-out"
              style={{ width: `${pct}%`, backgroundColor: tone.hex }}
            />
          </div>
          <div className="mt-2 flex justify-between text-[9px] font-semibold text-slate-400 tabular-nums">
            {[0, 25, 50, 75, 100].map((n) => (
              <span key={n} className={pct >= n ? 'text-slate-600' : ''}>{n}%</span>
            ))}
          </div>
        </div>

        <p className="mt-4 text-[11px] font-semibold text-slate-500">
          {TICKER[tickerIdx] || TICKER[TICKER.length - 1]} …
        </p>
      </div>
    </div>
  );
}

function ThemeStep({ theme, samples, previewSlug, onTheme, onNext, onManual, isLocked, compact = false }) {
  const list = samples?.length ? samples : SITE_SAMPLE_THEMES;
  const idx = Math.max(0, list.findIndex((t) => t.id === theme));
  const active = list[idx] || list[0];
  const slug = previewSlug || 'delhi-public-international-academy';
  const previewSrc = `/school/${slug}?preview_theme=${encodeURIComponent(active.id)}`;
  const move = (delta) => onTheme(list[(idx + delta + list.length) % list.length].id);

  return (
    <div className="rounded-2xl border border-slate-200 bg-white overflow-hidden">
      <div className="px-3 sm:px-4 py-2.5 border-b border-slate-200 flex items-center justify-between gap-3">
        <h2 className="text-xs sm:text-sm font-black text-slate-900">AI Step 1 · Pick the theme AI starts from</h2>
        <span className="text-[10px] sm:text-[11px] font-black text-slate-500 tabular-nums">{idx + 1} / {list.length}</span>
      </div>

      <div className="p-2 sm:p-3">
        <AiWebsitePreviewFrame
          src={previewSrc}
          device={compact ? 'mobile' : 'desktop'}
          height={compact ? 720 : 640}
          title={`${active.label} preview`}
        />
      </div>

      <div className="px-2 sm:px-3 pb-3 flex items-center gap-2">
        <button
          type="button"
          onClick={() => move(-1)}
          aria-label="Previous design"
          className="w-10 h-10 shrink-0 rounded-full border border-slate-300 bg-white text-slate-700 flex items-center justify-center hover:bg-slate-50 active:scale-95 transition"
        >
          <ChevronLeft className="w-4 h-4" />
        </button>
        <div className="flex-1 flex items-center justify-center gap-1.5 min-w-0">
          <span className="w-3 h-3 rounded-full shrink-0" style={{ backgroundColor: active.hex }} />
          <span className="text-xs sm:text-sm font-black text-slate-900 truncate">{active.label}</span>
          <span className="hidden sm:inline text-[10px] font-bold text-slate-500 truncate">{active.tag}</span>
        </div>
        <button
          type="button"
          onClick={() => move(1)}
          aria-label="Next design"
          className="w-10 h-10 shrink-0 rounded-full border border-slate-300 bg-white text-slate-700 flex items-center justify-center hover:bg-slate-50 active:scale-95 transition"
        >
          <ChevronRight className="w-4 h-4" />
        </button>
      </div>

      <div className="flex items-center justify-center gap-1.5 pb-3">
        {list.map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => onTheme(t.id)}
            aria-label={t.label}
            className={`h-1.5 rounded-full transition-all ${t.id === active.id ? 'w-6 bg-slate-900' : 'w-1.5 bg-slate-300 hover:bg-slate-400'}`}
          />
        ))}
      </div>

      <div className="px-3 sm:px-4 py-3 border-t border-slate-200 bg-slate-50 flex items-center justify-between gap-2">
        <button
          type="button"
          onClick={onManual}
          className="text-[11px] font-bold text-slate-600 hover:text-slate-900"
        >
          Edit manually
        </button>
        <button
          type="button"
          onClick={onNext}
          className="inline-flex items-center gap-1.5 px-5 py-2.5 rounded-xl bg-slate-900 text-white text-xs font-black hover:bg-slate-800"
        >
          Next <ArrowRight className="w-3.5 h-3.5" />
        </button>
      </div>
    </div>
  );
}

function ImagesStep({ themeImages, onUpload, onReset, uploadingSlot, onNext, onBack, website, onWebsite }) {
  return (
    <div className="rounded-2xl border border-slate-200 bg-white overflow-hidden">
      <div className="px-3 sm:px-4 py-2.5 border-b border-slate-200">
        <h2 className="text-xs sm:text-sm font-black text-slate-900">AI Step 2 · Photos the new site will use</h2>
      </div>

      <div className="p-2 sm:p-3 grid grid-cols-2 lg:grid-cols-3 gap-2 sm:gap-3">
        {THEME_IMAGE_SLOTS.map((slot) => {
          const custom = themeImages[slot.key] || '';
          const busy = uploadingSlot === slot.key;
          return (
            <div key={slot.key} className="rounded-xl border border-slate-200 overflow-hidden">
              <div className="relative aspect-[16/9] bg-slate-100">
                <img
                  src={custom ? resolveMediaUrl(custom) : slot.defaultUrl}
                  alt={slot.label}
                  className="w-full h-full object-cover"
                />
                {custom && (
                  <button
                    type="button"
                    onClick={() => onReset(slot.key)}
                    className="absolute top-1.5 right-1.5 px-1.5 py-0.5 rounded-full bg-white/95 text-rose-600 text-[10px] font-bold shadow-sm"
                  >
                    Reset
                  </button>
                )}
              </div>
              <div className="p-2 space-y-1.5">
                <div className="text-[10px] font-bold text-slate-700 truncate">{slot.label}</div>
                <label className={`inline-flex items-center justify-center gap-1 w-full px-2 py-1.5 rounded-lg bg-brand-600 text-white text-[10px] font-bold cursor-pointer hover:bg-brand-700 ${busy ? 'opacity-60 pointer-events-none' : ''}`}>
                  {busy ? <Loader2 className="w-3 h-3 animate-spin" /> : <Upload className="w-3 h-3" />}
                  {custom ? 'Change' : 'Upload'}
                  <input
                    type="file"
                    accept="image/png,image/jpeg,image/webp"
                    className="hidden"
                    onChange={(e) => {
                      onUpload(slot.key, e.target.files?.[0]);
                      e.target.value = '';
                    }}
                  />
                </label>
              </div>
            </div>
          );
        })}
      </div>

      <div className="px-2 sm:px-3 pb-3">
        <WebsiteGalleryManager
          website={website}
          onChange={(photos, saved) => onWebsite?.(saved)}
          compact
        />
      </div>

      <div className="px-2 sm:px-3 pb-3">
        <WebsiteVideoManager
          website={website}
          onChange={(videos, saved) => onWebsite?.(saved)}
          compact
        />
      </div>

      <div className="px-2 sm:px-4 py-3 border-t border-slate-200 bg-slate-50 flex items-center justify-between gap-2">
        <button
          type="button"
          onClick={onBack}
          className="inline-flex items-center gap-1.5 px-3 py-2.5 rounded-xl border border-slate-300 bg-white text-xs font-bold text-slate-700 hover:bg-slate-100"
        >
          <ChevronLeft className="w-3.5 h-3.5" /> Back
        </button>
        <button
          type="button"
          onClick={onNext}
          className="inline-flex items-center gap-1.5 px-5 py-2.5 rounded-xl bg-slate-900 text-white text-xs font-black hover:bg-slate-800"
        >
          Next <ArrowRight className="w-3.5 h-3.5" />
        </button>
      </div>
    </div>
  );
}

function ContentStep({ form, set, sample, blocked, busy, isLocked, remaining, limit, onGenerate, onBack, onRequestUnlock, unlockRequested, requesting }) {
  const tone = sample || siteThemeById(form.theme);
  return (
    <div className="rounded-2xl border border-slate-200 bg-white overflow-hidden">
      <div className="px-3 sm:px-4 py-2.5 border-b border-slate-200">
        <h2 className="text-xs sm:text-sm font-black text-slate-900">AI Step 3 · School details the AI will write from</h2>
      </div>

      <div className="p-3 sm:p-5">
        <h3 className="text-sm sm:text-base font-black text-slate-900">Write content about your school</h3>

        <div className="mt-3 grid grid-cols-1 sm:grid-cols-2 gap-2.5 sm:gap-3">
          <Field label="School name *">
            <input className={INP} value={form.school_name} onChange={(e) => set('school_name', e.target.value)} placeholder="Modern Public School" />
          </Field>
          <Field label="Principal name">
            <input className={INP} value={form.principal_name} onChange={(e) => set('principal_name', e.target.value)} placeholder="Dr. Rajesh Verma" />
          </Field>
          <Field label="Classes & courses">
            <input className={INP} value={form.classes} onChange={(e) => set('classes', e.target.value)} placeholder="Nursery–XII · Science, Commerce" />
          </Field>
          <Field label="Board">
            <select className={INP} value={form.board} onChange={(e) => set('board', e.target.value)}>
              <option value="">Select board</option>
              {BOARDS.map((b) => (
                <option key={b} value={b}>{b}</option>
              ))}
            </select>
          </Field>
          <Field label="Address" className="sm:col-span-2">
            <input className={INP} value={form.address} onChange={(e) => set('address', e.target.value)} placeholder="Sector 12, Gurugram" />
          </Field>
          <Field label="Contact number">
            <input className={INP} value={form.phone} onChange={(e) => set('phone', e.target.value)} placeholder="+91 98765 43210" />
          </Field>
          <Field label="Email">
            <input className={INP} value={form.email} onChange={(e) => set('email', e.target.value)} placeholder="admin@school.edu.in" />
          </Field>
        </div>
      </div>

      <div className="px-3 sm:px-5 py-3 border-t border-slate-200 bg-slate-50 flex items-center justify-between gap-2">
        <button
          type="button"
          onClick={onBack}
          className="inline-flex items-center gap-1.5 px-3 py-2.5 rounded-xl border border-slate-300 bg-white text-xs font-bold text-slate-700 hover:bg-slate-100"
        >
          <ChevronLeft className="w-3.5 h-3.5" /> Back
        </button>
        <div className="flex items-center gap-2 sm:gap-3">
          {isLocked ? (
            <button
              type="button"
              onClick={onRequestUnlock}
              disabled={unlockRequested || requesting}
              className="inline-flex items-center gap-2 px-4 sm:px-5 py-2.5 rounded-xl bg-amber-500 text-white text-xs sm:text-sm font-black shadow-md hover:bg-amber-600 disabled:opacity-60"
            >
              {requesting ? <Loader2 className="w-4 h-4 animate-spin" /> : <Lock className="w-4 h-4" />}
              {unlockRequested ? 'Unlock requested' : 'Request unlock'}
            </button>
          ) : (
            <button
              type="button"
              onClick={onGenerate}
              disabled={busy || blocked || !form.school_name.trim()}
              className="inline-flex items-center gap-2 px-4 sm:px-5 py-2.5 rounded-xl bg-gradient-to-r from-[#EE6330] to-[#F59E0B] text-white text-xs sm:text-sm font-black shadow-md hover:opacity-95 disabled:opacity-50"
            >
              {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <Wand2 className="w-4 h-4" />}
              Start building
            </button>
          )}
        </div>
      </div>
    </div>
  );
}

function ReviewStep({ previewUrl, device, setDevice, busy, theme, onPublish, onBack, onRefreshPreview, onEditContent, compact = false }) {
  const tone = siteThemeById(theme);
  const activeDevice = compact ? 'mobile' : device;
  return (
    <div className="rounded-2xl border border-slate-200 bg-white overflow-hidden">
      <div className="px-3 sm:px-4 py-2.5 border-b border-slate-200 flex items-center justify-between gap-2">
        <h2 className="text-xs sm:text-sm font-black text-slate-900">AI Step 4 · Review the new website &amp; publish</h2>
        <div className="flex items-center gap-1">
          {onEditContent && (
            <button
              type="button"
              onClick={onEditContent}
              className="text-[10px] font-bold px-2 py-1 rounded-md border border-slate-200 text-slate-600 hover:bg-slate-100"
            >
              Edit content
            </button>
          )}
          {['mobile', 'tablet', 'desktop'].map((d) => (
            <button
              key={d}
              type="button"
              onClick={() => setDevice(d)}
              className={`text-[10px] font-bold capitalize px-1.5 sm:px-2 py-1 rounded-md border ${
                compact && d !== 'mobile' ? 'hidden sm:inline-block' : ''
              } ${activeDevice === d ? 'bg-slate-900 text-white border-slate-900' : 'border-slate-200 text-slate-600'}`}
            >
              {d}
            </button>
          ))}
          <button type="button" onClick={onRefreshPreview} title="Refresh" className="p-1.5 rounded-md border border-slate-200 text-slate-500 hover:bg-slate-100">
            <RefreshCw className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      <div className="p-2 sm:p-3">
        <AiWebsitePreviewFrame
          src={previewUrl}
          device={activeDevice}
          height={compact ? 720 : 640}
          title="Website review"
        />
      </div>

      <div className="px-3 sm:px-4 py-3 border-t border-slate-200 bg-slate-50 flex items-center justify-between gap-2">
        <button
          type="button"
          onClick={onBack}
          className="inline-flex items-center gap-1.5 px-3 py-2.5 rounded-xl border border-slate-300 bg-white text-xs font-bold text-slate-700 hover:bg-slate-100"
        >
          <ChevronLeft className="w-3.5 h-3.5" /> Back
        </button>
        <button
          type="button"
          onClick={onPublish}
          disabled={busy}
          className="inline-flex items-center gap-2 px-4 sm:px-5 py-2.5 rounded-xl bg-emerald-600 text-white text-xs sm:text-sm font-black hover:bg-emerald-700 disabled:opacity-60"
          style={{ boxShadow: `0 6px 16px ${tone.hex}30` }}
        >
          {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <Globe className="w-4 h-4" />}
          Publish website
        </button>
      </div>
    </div>
  );
}

const INP =
  'w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-brand-200 focus:border-brand-400';

function Field({ label, children, className = '', action }) {
  return (
    <label className={`block ${className}`}>
      <span className="flex items-center justify-between mb-1">
        <span className="block text-[11px] font-bold text-slate-600">{label}</span>
        {action}
      </span>
      {children}
    </label>
  );
}

function Card({ title, icon: Icon, children }) {
  return (
    <div className="rounded-2xl border border-slate-200 bg-white p-4 space-y-2.5">
      <h3 className="text-xs font-bold text-slate-900 flex items-center gap-1.5">
        <Icon className="w-3.5 h-3.5 text-brand-600" /> {title}
      </h3>
      {children}
    </div>
  );
}

