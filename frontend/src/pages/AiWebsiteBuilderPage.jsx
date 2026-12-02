import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import {
  ArrowRight,
  BookOpen,
  Building2,
  CheckCircle2,
  ChevronDown,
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
  Zap,
} from 'lucide-react';
import { toast } from 'sonner';
import { apiFetch, resolveMediaUrl } from '../api/client';
import { useAuth } from '../context/AuthContext';
import AiWebsitePreviewFrame from '../components/AiWebsitePreviewFrame';
import ManageWebsitePanel from '../components/ManageWebsitePanel';

const BOARDS = ['CBSE', 'ICSE', 'IB / Cambridge', 'State Board', 'CBSE + IB'];
const TONES = [
  { id: 'royal', label: 'Navy', hex: '#1e3a8a' },
  { id: 'emerald', label: 'Forest', hex: '#0f5132' },
  { id: 'crimson', label: 'Burgundy', hex: '#881337' },
  { id: 'indigo', label: 'Slate', hex: '#312e81' },
];
const VOICE_TONES = ['warm', 'professional', 'premium', 'friendly'];
const PRESETS = [
  { id: 'cbse', label: 'CBSE K-12' },
  { id: 'icse', label: 'ICSE' },
  { id: 'ib', label: 'IB / Cambridge' },
];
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
  address: '',
  city: '',
  board: '',
  classes: '',
  phone: '',
  email: '',
  logo_url: '',
  theme: 'royal',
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

export default function AiWebsiteBuilderPage() {
  const { school } = useAuth();
  const [searchParams, setSearchParams] = useSearchParams();
  const tab = searchParams.get('tab') === 'manage' ? 'manage' : 'ai';

  const [state, setState] = useState(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [rewriting, setRewriting] = useState('');
  const [savingDraft, setSavingDraft] = useState(false);
  const [step, setStep] = useState(0);
  const [draft, setDraft] = useState(null);
  const [previewUrl, setPreviewUrl] = useState('');
  const [device, setDevice] = useState('desktop');
  const [tickerIdx, setTickerIdx] = useState(0);
  const [showDetails, setShowDetails] = useState(false);
  const [form, setForm] = useState(DEFAULT_FORM);
  const logoRef = useRef(null);
  const restoredRef = useRef(false);

  const set = (key, val) => setForm((prev) => ({ ...prev, [key]: val }));
  const setTab = (next) =>
    setSearchParams(next === 'ai' ? {} : { tab: next }, { replace: true });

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
      const res = await apiFetch('/website/ai/builder');
      setState(res);
      const saved = readSession();
      const p = res?.prefill || {};
      const preview = res?.preview || {};
      setForm((prev) => ({
        ...prev,
        ...(saved?.form || {}),
        school_name: p.school_name || saved?.form?.school_name || preview.brand_name || school?.school_name || '',
        city: p.city || saved?.form?.city || preview.contact?.city || school?.city || '',
        board: p.board || saved?.form?.board || (preview.board || '').replace(/ Affiliated$/i, '') || '',
        phone: p.phone || saved?.form?.phone || preview.contact?.phone || school?.phone || '',
        email: p.email || saved?.form?.email || preview.contact?.email || school?.email || '',
        address: p.address || saved?.form?.address || preview.contact?.address || '',
        classes: p.classes || saved?.form?.classes || preview.academics?.classes_offered || '',
        logo_url: p.logo_url || saved?.form?.logo_url || res?.brief?.logo_url || '',
        theme: p.theme || saved?.form?.theme || preview.theme || 'royal',
      }));
      if (preview) setDraft((prev) => saved?.draft || prev || preview);
      if (res?.is_locked) setStep(3);
      else if (saved?.step === 2 && saved?.draft) setStep(2);
      else if (res?.status === 'draft') setStep(2);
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
    if (!draft || step !== 2) return undefined;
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
  const prefill = state?.prefill || {};

  const themeHex = useMemo(
    () => TONES.find((t) => t.id === (draft?.theme || form.theme))?.hex || '#1e3a8a',
    [draft?.theme, form.theme]
  );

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
      setShowDetails(true);
      return;
    }
    setBusy(true);
    setStep(1);
    setTickerIdx(0);
    try {
      const res = await apiFetch('/website/ai/builder/quick-generate', {
        method: 'POST',
        body: JSON.stringify(payloadFromForm()),
      });
      setState(res.state);
      setDraft(res.state?.preview || null);
      setStep(2);
      loadPreviewToken();
      toast.success('Draft ready — review and publish.');
    } catch (err) {
      setStep(0);
      toast.error(err.message || 'AI generation failed');
      load();
    } finally {
      setBusy(false);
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
    <div className="p-4 sm:p-5 max-w-7xl mx-auto space-y-4 pb-28">
      {/* Compact header with merged tabs */}
      <div className="rounded-2xl bg-gradient-to-r from-[#111C3A] via-[#1E3A8A] to-[#7C2D12] text-white p-4 sm:p-5 shadow-lg">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-0">
            <h1 className="text-lg sm:text-xl font-black tracking-tight flex items-center gap-2">
              <Globe className="w-5 h-5" /> School Website
            </h1>
            <p className="text-[11px] text-white/70 mt-0.5">
              Build with AI in one click, or update your details anytime.
            </p>
          </div>
          <div className="flex items-center gap-2">
            {tab === 'ai' && (
              <span className="inline-flex items-center gap-1 rounded-full bg-white/10 border border-white/20 px-2.5 py-1 text-[11px] font-bold">
                <Zap className="w-3 h-3 text-amber-300" />
                {state?.is_locked ? 'Locked' : `${remaining} AI left today`}
              </span>
            )}
            {state?.site_path && state?.is_published && (
              <a
                href={state.site_path}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1 rounded-full bg-white/10 border border-white/20 px-2.5 py-1 text-[11px] font-bold hover:bg-white/20"
              >
                <ExternalLink className="w-3 h-3" /> View website
              </a>
            )}
          </div>
        </div>

        <div className="mt-3 flex gap-1.5">
          {[
            { id: 'ai', label: 'Build with AI', icon: Sparkles },
            { id: 'manage', label: 'My Website', icon: Pencil },
          ].map(({ id, label, icon: Icon }) => (
            <button
              key={id}
              type="button"
              onClick={() => setTab(id)}
              className={`inline-flex items-center gap-1.5 text-[11px] font-bold px-3 py-1.5 rounded-full border transition ${
                tab === id ? 'bg-white text-[#1E3A8A] border-white' : 'bg-white/10 border-white/20 text-white/70 hover:text-white'
              }`}
            >
              <Icon className="w-3.5 h-3.5" /> {label}
            </button>
          ))}
          {tab === 'ai' && step > 0 && (
            <span className="ml-auto text-[10px] text-white/60 self-center">
              {['', 'Writing…', 'Review', 'Live'][step]}
            </span>
          )}
        </div>
      </div>

      {!state?.configured && tab === 'ai' && (
        <div className="rounded-xl border border-amber-200 bg-amber-50 text-amber-900 text-xs p-3 flex items-start gap-2">
          <Info className="w-4 h-4 mt-0.5 shrink-0" />
          AI is not configured yet. Ask your EduVault account manager to add the API key.
        </div>
      )}
      {state?.is_locked && tab === 'ai' && (
        <div className="rounded-xl border border-slate-200 bg-slate-50 text-slate-700 text-xs p-3 flex items-start gap-2">
          <Lock className="w-4 h-4 mt-0.5 shrink-0" />
          Your website is locked after publishing. Request an unlock to rebuild with AI — you can still edit details in My Website.
        </div>
      )}

      {tab === 'manage' ? (
        <ManageWebsitePanel onBuildWithAi={() => setTab('ai')} />
      ) : step === 3 ? (
        <div className="rounded-2xl border border-emerald-200 bg-emerald-50/60 p-6 text-center space-y-3">
          <CheckCircle2 className="w-12 h-12 text-emerald-600 mx-auto" />
          <h2 className="text-lg font-black text-emerald-900">Your website is live</h2>
          <p className="text-xs text-emerald-800 max-w-md mx-auto">Need changes? Edit anytime in My Website.</p>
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
          </div>
        </div>
      ) : step === 1 ? (
        <GeneratingPanel tickerIdx={tickerIdx} />
      ) : step === 0 ? (
        <DescribeStep
          form={form}
          set={set}
          preset={form.preset}
          onPreset={(id) => set('preset', id)}
          onLogo={handleLogo}
          uploading={uploading}
          logoRef={logoRef}
          showDetails={showDetails}
          setShowDetails={setShowDetails}
          blocked={blocked}
          busy={busy}
          isLocked={state?.is_locked}
          prefill={prefill}
        />
      ) : (
        <ReviewStep
          draft={draft}
          patch={patch}
          themeHex={themeHex}
          device={device}
          setDevice={setDevice}
          previewUrl={previewUrl}
          completeness={completeness}
          missing={missing}
          rewritesLeft={rewritesLeft}
          tone={form.tone}
          setTone={(t) => set('tone', t)}
          rewriting={rewriting}
          onRewrite={handleRewrite}
          savingDraft={savingDraft}
          onSaveDraft={() => saveDraft(false)}
          busy={busy}
          onPublish={handlePublish}
          onBack={() => setStep(0)}
          onRefreshPreview={loadPreviewToken}
        />
      )}

      {tab === 'ai' && step === 0 && (
        <div className="fixed bottom-0 left-0 right-0 z-20 border-t border-slate-200 bg-white/95 backdrop-blur px-4 py-3">
          <div className="max-w-7xl mx-auto flex items-center justify-between gap-3">
            <span className="text-[11px] text-slate-500">
              {state?.is_locked
                ? 'Locked — ask support to unlock'
                : remaining > 0
                  ? `${remaining} of ${limit} AI generations left today`
                  : 'Daily AI limit reached'}
            </span>
            <button
              type="button"
              onClick={handleGenerate}
              disabled={busy || blocked}
              className="inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-xl bg-gradient-to-r from-[#EE6330] to-[#F59E0B] text-white text-sm font-black shadow-md hover:opacity-95 disabled:opacity-50"
            >
              {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <Wand2 className="w-4 h-4" />}
              Generate Website
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

function GeneratingPanel({ tickerIdx }) {
  return (
    <div className="rounded-2xl border border-slate-200 bg-white p-8 sm:p-10 text-center space-y-4">
      <Loader2 className="w-10 h-10 text-[#EE6330] animate-spin mx-auto" />
      <h2 className="font-bold text-slate-900">Writing your website…</h2>
      <p className="text-xs text-slate-500">Usually 20–40 seconds.</p>
      <div className="max-w-sm mx-auto space-y-1.5 text-left">
        {TICKER.map((page, i) => (
          <div
            key={page}
            className={`flex items-center gap-2 text-[11px] font-semibold rounded-lg px-2.5 py-1.5 ${
              i < tickerIdx ? 'text-emerald-700 bg-emerald-50' : i === tickerIdx ? 'text-slate-900 bg-amber-50' : 'text-slate-400'
            }`}
          >
            {i < tickerIdx ? (
              <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
            ) : i === tickerIdx ? (
              <Loader2 className="w-3.5 h-3.5 shrink-0 animate-spin" />
            ) : (
              <span className="w-3.5 h-3.5 rounded-full border border-slate-300 shrink-0" />
            )}
            {page}
          </div>
        ))}
      </div>
    </div>
  );
}

function DescribeStep({
  form,
  set,
  preset,
  onPreset,
  onLogo,
  uploading,
  logoRef,
  showDetails,
  setShowDetails,
  blocked,
  busy,
  isLocked,
  prefill,
}) {
  return (
    <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
      <div className="lg:col-span-2 space-y-4">
        <div className="rounded-2xl border border-slate-200 bg-white p-5 space-y-4">
          <label className="block">
            <span className="flex items-center gap-1.5 text-[11px] font-bold text-slate-600 mb-1.5">
              <Sparkles className="w-3.5 h-3.5 text-[#EE6330]" /> One line about your school
              <span className="font-normal text-slate-400">(optional)</span>
            </span>
            <textarea
              className={INP}
              rows={2}
              value={form.one_liner}
              onChange={(e) => set('one_liner', e.target.value)}
              placeholder="e.g. CBSE school with robotics, sports and 25 years of legacy — warm, premium tone"
            />
            <span className="mt-1 block text-[10px] text-slate-400">Hindi, Hinglish or English.</span>
          </label>

          <div>
            <span className="block text-[11px] font-bold text-slate-600 mb-1.5">Quick Start</span>
            <div className="flex flex-wrap gap-2">
              {PRESETS.map((p) => (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => onPreset(p.id)}
                  className={`text-[11px] font-bold px-3 py-1.5 rounded-full border transition ${
                    preset === p.id ? 'border-brand-500 ring-1 ring-brand-400 bg-brand-50 text-brand-800' : 'border-slate-200 text-slate-600 hover:border-slate-300'
                  }`}
                >
                  {p.label}
                </button>
              ))}
            </div>
          </div>

          <div className="rounded-xl border border-slate-200 bg-slate-50/70 px-3 py-2.5">
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <p className="text-[11px] font-bold text-slate-700 flex items-center gap-1.5">
                  <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" /> Using your account details
                </p>
                <p className="text-[10px] text-slate-500 mt-1 truncate">
                  {[form.school_name, form.board, form.city, form.phone].filter(Boolean).join(' · ') || 'Add your school name'}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowDetails((v) => !v)}
                className="shrink-0 text-[10px] font-bold text-brand-700 hover:text-brand-900 flex items-center gap-1"
              >
                <ChevronDown className={`w-3 h-3 transition ${showDetails ? 'rotate-180' : ''}`} /> Edit
              </button>
            </div>

            {showDetails && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-3">
                <Field label="School Name *">
                  <input className={INP} value={form.school_name} onChange={(e) => set('school_name', e.target.value)} />
                </Field>
                <Field label="Board">
                  <select className={INP} value={form.board} onChange={(e) => set('board', e.target.value)}>
                    <option value="">Select board</option>
                    {BOARDS.map((b) => (
                      <option key={b} value={b}>{b}</option>
                    ))}
                  </select>
                </Field>
                <Field label="City">
                  <input className={INP} value={form.city} onChange={(e) => set('city', e.target.value)} />
                </Field>
                <Field label="Phone">
                  <input className={INP} value={form.phone} onChange={(e) => set('phone', e.target.value)} />
                </Field>
                <Field label="Email">
                  <input className={INP} value={form.email} onChange={(e) => set('email', e.target.value)} />
                </Field>
                <Field label="Classes">
                  <input className={INP} value={form.classes} onChange={(e) => set('classes', e.target.value)} placeholder="Nursery to Class XII" />
                </Field>
                <Field label="Address" className="sm:col-span-2">
                  <input className={INP} value={form.address} onChange={(e) => set('address', e.target.value)} />
                </Field>
                <Field label="Language" className="sm:col-span-2">
                  <select className={INP} value={form.language} onChange={(e) => set('language', e.target.value)}>
                    {['English', 'Hindi', 'Hinglish'].map((l) => (
                      <option key={l} value={l}>{l}</option>
                    ))}
                  </select>
                </Field>
              </div>
            )}
          </div>
        </div>
      </div>

      <div className="space-y-4">
        <div className="rounded-2xl border border-slate-200 bg-white p-4 space-y-3">
          <h3 className="text-xs font-bold text-slate-900 flex items-center gap-1.5">
            <Upload className="w-3.5 h-3.5 text-brand-600" /> Logo
          </h3>
          <div className="flex items-center gap-3">
            <div className="w-14 h-14 rounded-xl border border-slate-200 bg-slate-50 flex items-center justify-center overflow-hidden shrink-0">
              {form.logo_url ? (
                <img src={resolveMediaUrl(form.logo_url)} alt="logo" className="w-full h-full object-contain p-1" />
              ) : (
                <Building2 className="w-5 h-5 text-slate-400" />
              )}
            </div>
            <button
              type="button"
              onClick={() => logoRef.current?.click()}
              disabled={uploading}
              className="text-xs font-bold px-3 py-2 rounded-lg border border-slate-300 text-slate-700 hover:bg-slate-50 disabled:opacity-60"
            >
              {uploading ? 'Uploading...' : form.logo_url ? 'Change' : 'Upload'}
            </button>
            <input ref={logoRef} type="file" accept="image/*" hidden onChange={(e) => onLogo(e.target.files?.[0])} />
          </div>
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-4 space-y-2.5">
          <h3 className="text-xs font-bold text-slate-900 flex items-center gap-1.5">
            <Palette className="w-3.5 h-3.5 text-brand-600" /> Theme
          </h3>
          <div className="grid grid-cols-2 gap-2">
            {TONES.map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => set('theme', t.id)}
                className={`flex items-center gap-2 rounded-lg border px-2 py-1.5 transition ${
                  form.theme === t.id ? 'border-brand-500 ring-1 ring-brand-400 bg-brand-50/60' : 'border-slate-200 hover:border-slate-300'
                }`}
              >
                <span className="w-4 h-4 rounded-full shrink-0" style={{ backgroundColor: t.hex }} />
                <span className="text-[11px] font-bold text-slate-700">{t.label}</span>
              </button>
            ))}
          </div>
          <div className="flex flex-wrap gap-1.5 pt-1">
            {VOICE_TONES.map((t) => (
              <button
                key={t}
                type="button"
                onClick={() => set('tone', t)}
                className={`text-[10px] font-bold capitalize px-2 py-0.5 rounded-full border ${
                  form.tone === t ? 'bg-slate-900 text-white border-slate-900' : 'border-slate-200 text-slate-600'
                }`}
              >
                {t}
              </button>
            ))}
          </div>
        </div>

        <div className="rounded-2xl bg-slate-900 text-white p-4 space-y-2">
          <h3 className="text-xs font-bold">Ready in one click</h3>
          <p className="text-[11px] text-white/70">
            Header, hero, about, academics, admissions, gallery, FAQs, contact & footer — written for you.
          </p>
          <p className="text-[11px] text-white/60">
            {isLocked ? 'Locked — ask support to unlock' : `${prefill?.board || form.board || 'CBSE'} · ${form.city || 'your city'}`}
          </p>
        </div>
      </div>
    </div>
  );
}

function ReviewStep({
  draft,
  patch,
  themeHex,
  device,
  setDevice,
  previewUrl,
  completeness,
  missing,
  rewritesLeft,
  tone,
  setTone,
  rewriting,
  onRewrite,
  savingDraft,
  onSaveDraft,
  busy,
  onPublish,
  onBack,
  onRefreshPreview,
}) {
  if (!draft) return <div className="p-6 text-sm text-slate-500">No AI draft available.</div>;

  const RewriteBtn = ({ section }) => (
    <button
      type="button"
      onClick={() => onRewrite(section)}
      disabled={!!rewriting || rewritesLeft <= 0}
      className="inline-flex items-center gap-1 text-[10px] font-bold text-brand-700 hover:text-brand-900 disabled:opacity-40"
    >
      {rewriting === section ? <Loader2 className="w-3 h-3 animate-spin" /> : <Wand2 className="w-3 h-3" />}
      {rewriting === section ? 'Rewriting' : 'Rewrite'}
    </button>
  );

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
        <div className="md:col-span-2 rounded-2xl border border-slate-200 bg-white p-4">
          <div className="flex items-center justify-between">
            <h3 className="text-xs font-bold text-slate-900">Completeness</h3>
            <span className="text-xs font-black text-slate-900">{completeness}%</span>
          </div>
          <div className="mt-2 h-2 rounded-full bg-slate-100 overflow-hidden">
            <div
              className="h-full rounded-full transition-all"
              style={{ width: `${completeness}%`, backgroundColor: completeness >= 80 ? '#059669' : themeHex }}
            />
          </div>
          {missing.length > 0 && (
            <div className="mt-2 flex flex-wrap gap-1.5">
              {missing.slice(0, 3).map((m) => (
                <span key={m} className="text-[10px] text-amber-800 bg-amber-50 border border-amber-200 rounded-full px-2 py-0.5">
                  {m}
                </span>
              ))}
            </div>
          )}
        </div>
        <div className="rounded-2xl border border-slate-200 bg-white p-4">
          <h3 className="text-xs font-bold text-slate-900">Rewrite style</h3>
          <div className="flex flex-wrap gap-1.5 mt-2">
            {VOICE_TONES.map((t) => (
              <button
                key={t}
                type="button"
                onClick={() => setTone(t)}
                className={`text-[10px] font-bold capitalize px-2 py-0.5 rounded-full border ${
                  tone === t ? 'bg-slate-900 text-white border-slate-900' : 'border-slate-200 text-slate-600'
                }`}
              >
                {t}
              </button>
            ))}
          </div>
          <p className="text-[10px] text-slate-400 mt-2">{rewritesLeft} rewrites left</p>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className="space-y-3">
          <Card title="Brand & Hero" icon={Sparkles}>
            <Field label="Tagline" action={<RewriteBtn section="tagline" />}>
              <input className={INP} value={draft.tagline || ''} onChange={(e) => patch('tagline', e.target.value)} />
            </Field>
            <Field label="Hero Title" action={<RewriteBtn section="hero_title" />}>
              <input className={INP} value={draft.hero_title || ''} onChange={(e) => patch('hero_title', e.target.value)} />
            </Field>
            <Field label="Hero Subtitle" action={<RewriteBtn section="hero_subtitle" />}>
              <textarea className={INP} rows={2} value={draft.hero_subtitle || ''} onChange={(e) => patch('hero_subtitle', e.target.value)} />
            </Field>
          </Card>

          <Card title="About Us" icon={Building2}>
            <Field label="About Title" action={<RewriteBtn section="about_title" />}>
              <input className={INP} value={draft.about?.title || ''} onChange={(e) => patch('about.title', e.target.value)} />
            </Field>
            <Field label="About Description" action={<RewriteBtn section="about_description" />}>
              <textarea className={INP} rows={3} value={draft.about?.description || ''} onChange={(e) => patch('about.description', e.target.value)} />
            </Field>
            <Field label="Principal Message" action={<RewriteBtn section="principal_message" />}>
              <textarea className={INP} rows={2} value={draft.about?.principal_message || ''} onChange={(e) => patch('about.principal_message', e.target.value)} />
            </Field>
          </Card>

          <Card title="Academics" icon={BookOpen}>
            <Field label="Classes Offered">
              <input className={INP} value={draft.academics?.classes_offered || ''} onChange={(e) => patch('academics.classes_offered', e.target.value)} />
            </Field>
            <div className="space-y-1.5">
              {(draft.academics?.programs || []).map((p, i) => (
                <div key={i} className="rounded-lg border border-slate-200 p-2">
                  <div className="text-[11px] font-bold text-slate-800">{p.title}</div>
                  <div className="text-[10px] text-slate-500 mt-0.5">{p.description}</div>
                </div>
              ))}
            </div>
          </Card>

          <Card title="Admissions" icon={CheckCircle2}>
            <Field label="Admission Notice" action={<RewriteBtn section="admission_notice" />}>
              <textarea className={INP} rows={2} value={draft.admissions?.admission_notice || ''} onChange={(e) => patch('admissions.admission_notice', e.target.value)} />
            </Field>
            <Field label="Fee / Tour Note">
              <input className={INP} value={draft.admissions?.admission_fee_note || ''} onChange={(e) => patch('admissions.admission_fee_note', e.target.value)} />
            </Field>
          </Card>

          <Card title="Contact" icon={Phone}>
            <div className="grid grid-cols-2 gap-2">
              <Field label="Phone">
                <input className={INP} value={draft.contact?.phone || ''} onChange={(e) => patch('contact.phone', e.target.value)} />
              </Field>
              <Field label="Email">
                <input className={INP} value={draft.contact?.email || ''} onChange={(e) => patch('contact.email', e.target.value)} />
              </Field>
              <Field label="Address">
                <input className={INP} value={draft.contact?.address || ''} onChange={(e) => patch('contact.address', e.target.value)} />
              </Field>
              <Field label="City">
                <input className={INP} value={draft.contact?.city || ''} onChange={(e) => patch('contact.city', e.target.value)} />
              </Field>
            </div>
          </Card>

          <Card title="Footer & Theme" icon={Palette}>
            <Field label="Footer Note" action={<RewriteBtn section="footer_note" />}>
              <input className={INP} value={draft.footer?.note || ''} onChange={(e) => patch('footer.note', e.target.value)} />
            </Field>
            <div className="flex gap-2 pt-1">
              {TONES.map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => patch('theme', t.id)}
                  title={t.label}
                  className={`w-7 h-7 rounded-full border-2 ${draft.theme === t.id ? 'border-slate-900' : 'border-white'}`}
                  style={{ backgroundColor: t.hex }}
                />
              ))}
            </div>
          </Card>
        </div>

        <div className="space-y-2 lg:sticky lg:top-4 h-fit">
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-xs font-bold text-slate-900 flex items-center gap-1.5">
              <Globe className="w-3.5 h-3.5 text-brand-600" /> Live preview
            </h3>
            <div className="flex items-center gap-1">
              <div className="flex rounded-lg border border-slate-200 overflow-hidden">
                {DEVICES.map(({ id, icon: Icon, label }) => (
                  <button
                    key={id}
                    type="button"
                    onClick={() => setDevice(id)}
                    title={label}
                    className={`p-1.5 ${device === id ? 'bg-slate-900 text-white' : 'text-slate-500 hover:bg-slate-100'}`}
                  >
                    <Icon className="w-3.5 h-3.5" />
                  </button>
                ))}
              </div>
              <button
                type="button"
                onClick={onRefreshPreview}
                title="Refresh preview"
                className="p-1.5 rounded-lg border border-slate-200 text-slate-500 hover:bg-slate-100"
              >
                <RefreshCw className="w-3.5 h-3.5" />
              </button>
              {previewUrl && (
                <a
                  href={previewUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1 px-2 py-1.5 rounded-lg border border-slate-200 text-[10px] font-bold text-slate-700 hover:bg-slate-100"
                >
                  <ExternalLink className="w-3 h-3" /> Full
                </a>
              )}
            </div>
          </div>
          <AiWebsitePreviewFrame src={previewUrl} device={device} height={760} title="Draft website preview" />
        </div>
      </div>

      <div className="rounded-2xl border border-slate-200 bg-white p-3 flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={onBack}
          className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-300 text-xs font-bold text-slate-700 hover:bg-slate-50"
        >
          <RotateCcw className="w-3.5 h-3.5" /> Edit prompt
        </button>
        <button
          type="button"
          onClick={onSaveDraft}
          disabled={savingDraft}
          className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-300 text-xs font-bold text-slate-700 hover:bg-slate-50 disabled:opacity-60"
        >
          {savingDraft ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Save className="w-3.5 h-3.5" />} Save draft
        </button>
        <div className="flex-1" />
        <Link
          to="/ai-website-builder/preview"
          className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-300 text-xs font-bold text-slate-700 hover:bg-slate-50"
        >
          <ExternalLink className="w-3.5 h-3.5" /> Open full
        </Link>
        <button
          type="button"
          onClick={onPublish}
          disabled={busy}
          className="inline-flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-lg bg-emerald-600 text-white text-xs font-black hover:bg-emerald-700 disabled:opacity-60"
        >
          {busy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <ArrowRight className="w-3.5 h-3.5" />} Publish Website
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
