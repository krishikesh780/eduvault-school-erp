import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowRight,
  Check,
  ChevronLeft,
  ChevronRight,
  ExternalLink,
  Globe,
  Loader2,
  Monitor,
  RefreshCw,
  Smartphone,
  Sparkles,
  Tablet,
  Upload,
  Wand2,
} from 'lucide-react';
import { toast } from 'sonner';
import { apiFetch, resolveMediaUrl } from '../api/client';
import AiWebsitePreviewFrame from './AiWebsitePreviewFrame';
import { mergeLiveSamples, normalizeSiteTheme, SITE_SAMPLE_THEMES, siteThemeById } from '../lib/siteThemes';
import { THEME_IMAGE_SLOTS } from '../lib/themeImages';

const BOARDS = ['CBSE', 'ICSE', 'IB / Cambridge', 'State Board', 'CBSE + IB'];
const STEPS = [
  { id: 'theme', label: 'Theme' },
  { id: 'images', label: 'Photos' },
  { id: 'content', label: 'AI Content' },
  { id: 'review', label: 'Publish' },
];
const REWRITE_PATHS = {
  tagline: 'tagline',
  hero_title: 'hero_title',
  hero_subtitle: 'hero_subtitle',
  about_description: 'about.description',
  principal_message: 'about.principal_message',
  admission_notice: 'admissions.admission_notice',
  footer_note: 'footer.note',
};
const INP =
  'w-full rounded-lg border border-orange-200/80 bg-white px-2.5 py-1.5 text-[11px] text-[#1D2B4F] placeholder:text-gray-400 focus:outline-none focus:border-[#F59E0B]';

const EMPTY_FORM = {
  school_name: '',
  principal_name: '',
  classes: '',
  board: '',
  address: '',
  phone: '',
  email: '',
  theme: 'emerald',
};

export default function AdminAiWebsiteBuilder({ schoolId, website, onWebsite, onPublished }) {
  const base = `/website/admin/clients/${schoolId}/ai-builder`;
  const [state, setState] = useState(null);
  const [site, setSite] = useState(website || null);
  const [loading, setLoading] = useState(true);
  const [step, setStep] = useState('theme');
  const [draft, setDraft] = useState(null);
  const [previewUrl, setPreviewUrl] = useState('');
  const [busy, setBusy] = useState('');
  const [device, setDevice] = useState('desktop');
  const [form, setForm] = useState(EMPTY_FORM);
  const [samples, setSamples] = useState(SITE_SAMPLE_THEMES);
  const [sampleSlug, setSampleSlug] = useState('');
  const [themeImages, setThemeImages] = useState({});
  const [uploadingSlot, setUploadingSlot] = useState('');
  const [progress, setProgress] = useState(0);
  const [published, setPublished] = useState(false);
  const lastSavedRef = useRef('');

  const set = (key, val) => setForm((f) => ({ ...f, [key]: val }));

  const allowedThemeIds = useMemo(() => {
    if (Array.isArray(state?.themes) && state.themes.length) return state.themes;
    return samples.map((s) => s.id);
  }, [state?.themes, samples]);

  const visibleSamples = useMemo(
    () => samples.filter((s) => allowedThemeIds.includes(s.id)),
    [samples, allowedThemeIds],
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
      const [res, sampleRes] = await Promise.all([
        apiFetch(base),
        apiFetch('/public/website-samples').catch(() => null),
      ]);
      const live = sampleRes?.samples?.length ? mergeLiveSamples(sampleRes.samples) : SITE_SAMPLE_THEMES;
      if (sampleRes?.samples?.length) setSamples(live);
      if (sampleRes?.preview_slug) setSampleSlug(sampleRes.preview_slug);
      setState(res?.state || null);
      setSite(res?.website || null);
      setThemeImages(res?.website?.theme_images && typeof res.website.theme_images === 'object' ? res.website.theme_images : {});
      const p = res?.state?.prefill || {};
      const prev = res?.state?.preview || {};
      setForm({
        ...EMPTY_FORM,
        school_name: p.school_name || prev.brand_name || res?.school?.school_name || '',
        principal_name: p.principal_name || '',
        classes: p.classes || prev.academics?.classes_offered || '',
        board: (p.board || prev.board || res?.school?.board || '').replace(/\s*Affiliated$/i, '').trim(),
        address: p.address || prev.contact?.address || '',
        phone: p.phone || prev.contact?.phone || res?.school?.phone || '',
        email: p.email || prev.contact?.email || res?.school?.email || '',
        theme: normalizeSiteTheme(p.theme || prev.theme || '', live.map((t) => t.id)),
      });
      if (res?.state?.preview) setDraft(res.state.preview);
      if (res?.state?.status === 'draft' && res?.state?.preview) {
        setStep('review');
        loadToken(res?.website?.slug);
      }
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
    setStep('theme');
    setPublished(false);
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [schoolId]);

  useEffect(() => {
    if (step !== 'building') return undefined;
    setProgress(6);
    const timer = setInterval(() => {
      setProgress((p) => (p >= 92 ? 92 : Math.min(92, p + Math.max(1, Math.round((92 - p) / 8)))));
    }, 600);
    return () => clearInterval(timer);
  }, [step]);

  // Same draft autosave as the client builder — edits survive a reload.
  useEffect(() => {
    if (!draft || step !== 'review') return undefined;
    const payload = JSON.stringify({ generated: draft, brief: state?.brief });
    if (payload === lastSavedRef.current) return undefined;
    const timer = setTimeout(() => {
      lastSavedRef.current = payload;
      apiFetch(`${base}/draft`, { method: 'POST', body: payload })
        .then((res) => {
          if (res?.state) setState(res.state);
          if (res?.website) {
            setSite(res.website);
            onWebsite?.(res.website);
          }
        })
        .catch(() => {});
    }, 1200);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [draft, step]);

  const themeId = draft?.theme || form.theme;
  const tone = siteThemeById(themeId, samples);

  const themePreviewSrc = (id) => {
    const slug = site?.is_published && site?.slug ? site.slug : sampleSlug || site?.slug;
    if (!slug) return '';
    return `/school/${slug}?preview_theme=${encodeURIComponent(id)}`;
  };

  async function saveImages(next) {
    setThemeImages(next);
    try {
      const res = await apiFetch(`${base}/images`, { method: 'PUT', body: JSON.stringify({ theme_images: next }) });
      if (res?.website) {
        setSite(res.website);
        onWebsite?.(res.website);
      }
    } catch (err) {
      toast.error(err.message || 'Could not save photos');
    }
  }

  async function handleSlotUpload(key, file) {
    if (!file) return;
    setUploadingSlot(key);
    try {
      const fd = new FormData();
      fd.append('file', file);
      const media = await apiFetch('/media/website-image', { method: 'POST', body: fd });
      await saveImages({ ...themeImages, [key]: media.url });
      toast.success('Photo updated');
    } catch (err) {
      toast.error(err.message || 'Photo upload failed');
    } finally {
      setUploadingSlot('');
    }
  }

  async function handleSlotReset(key) {
    const next = { ...themeImages };
    delete next[key];
    await saveImages(next);
  }

  async function handleGenerate() {
    if (!form.school_name.trim()) {
      toast.error('School name is required');
      return;
    }
    setBusy('generate');
    setStep('building');
    setProgress(6);
    try {
      const res = await apiFetch(`${base}/quick-generate`, {
        method: 'POST',
        body: JSON.stringify({
          school_name: form.school_name,
          principal_name: form.principal_name,
          classes: form.classes,
          board: form.board,
          address: form.address,
          phone: form.phone,
          email: form.email,
          theme: form.theme,
          tone: 'warm',
          language: 'English',
        }),
      });
      setState(res?.state || null);
      setSite(res?.website || null);
      setDraft(res?.state?.preview || null);
      setProgress(100);
      await loadToken(res?.website?.slug);
      setStep('review');
      toast.success('Draft ready — review and publish.');
    } catch (err) {
      setStep('content');
      toast.error(err.message || 'AI generation failed');
    } finally {
      setBusy('');
    }
  }

  function patch(path, value) {
    setDraft((prev) => {
      if (!prev) return prev;
      const next = { ...prev, about: { ...prev.about }, admissions: { ...prev.admissions }, footer: { ...prev.footer } };
      if (path.includes('.')) {
        const [a, b] = path.split('.');
        next[a][b] = value;
      } else {
        next[path] = value;
      }
      return next;
    });
  }

  const readPath = (path) =>
    path.split('.').reduce((acc, key) => (acc && acc[key] != null ? acc[key] : ''), draft) || '';

  async function handleRewrite(section) {
    const path = REWRITE_PATHS[section];
    const text = readPath(path);
    if (!text.trim()) {
      toast.error('Nothing to rewrite yet.');
      return;
    }
    setBusy(`rw-${section}`);
    try {
      const res = await apiFetch(`${base}/rewrite-section`, {
        method: 'POST',
        body: JSON.stringify({ section, text, tone: 'warm' }),
      });
      patch(path, res.value);
      if (res?.state) setState(res.state);
      toast.success('Section rewritten');
    } catch (err) {
      toast.error(err.message || 'Rewrite failed');
    } finally {
      setBusy('');
    }
  }

  async function handlePublish() {
    if (!draft) return;
    setBusy('publish');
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
          theme: draft.theme || form.theme,
          publish: true,
        }),
      });
      setState(res?.state || null);
      setSite(res?.website || null);
      setDraft(res?.state?.preview || draft);
      setPublished(true);
      onWebsite?.(res?.website);
      onPublished?.(res?.website);
      toast.success('Website published for this client.');
    } catch (err) {
      toast.error(err.message || 'Publish failed');
    } finally {
      setBusy('');
    }
  }

  if (loading) {
    return (
      <div className="flex items-center gap-2 text-[11px] text-gray-500 py-6 justify-center">
        <Loader2 className="w-3.5 h-3.5 animate-spin" /> Loading AI builder…
      </div>
    );
  }

  if (!state?.configured) {
    return (
      <div className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-[11px] text-amber-800">
        AI is not configured. Add the API key in AI Studio settings.
      </div>
    );
  }

  const stepIdx = step === 'building' ? 2 : STEPS.findIndex((s) => s.id === step);
  const locked = step === 'building';

  return (
    <div className="rounded-xl border border-orange-100 overflow-hidden">
      {/* Stepper */}
      <div className="flex items-center gap-1 px-2.5 py-2 bg-[#FFFDF9] border-b border-orange-100">
        {STEPS.map((s, i) => {
          const active = s.id === step;
          const done = stepIdx > i;
          return (
            <React.Fragment key={s.id}>
              <button
                type="button"
                disabled={locked || (s.id === 'review' && !draft)}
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
                  {done ? <Check className="w-2.5 h-2.5" /> : i + 1}
                </span>
                {s.label}
              </button>
              {i < STEPS.length - 1 && <ChevronRight className="w-3 h-3 text-gray-300 shrink-0" />}
            </React.Fragment>
          );
        })}
        <div className="ml-auto flex items-center gap-1">
          {site?.slug && (
            <a
              href={themePreviewSrc(draft?.theme || form.theme)}
              target="_blank"
              rel="noreferrer"
              title="Open theme preview"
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

      {/* Step 1 — Theme */}
      {step === 'theme' && (
        <div className="p-2.5 space-y-2">
          <div className="flex items-center justify-between gap-2">
            <div className="text-[10px] font-bold uppercase tracking-wide text-gray-400">Pick the theme</div>
            <span className="text-[10px] font-bold text-gray-400">
              {visibleSamples.findIndex((t) => t.id === form.theme) + 1} / {visibleSamples.length}
            </span>
          </div>
          <AiWebsitePreviewFrame src={themePreviewSrc(form.theme)} device="desktop" height={440} title="Theme preview" />
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
            {visibleSamples.map((t) => {
              const active = form.theme === t.id;
              return (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => set('theme', t.id)}
                  className={`flex items-center gap-1.5 px-2 py-1.5 rounded-lg border text-left transition ${
                    active ? 'border-[#EE6330] bg-[#FFF7ED]' : 'border-gray-200 hover:border-orange-200'
                  }`}
                >
                  <span className="w-3 h-3 rounded-full shrink-0" style={{ backgroundColor: t.hex }} />
                  <span className="text-[10px] font-bold text-[#1D2B4F] truncate">{t.label}</span>
                </button>
              );
            })}
          </div>
          <div className="flex justify-end pt-1">
            <button
              type="button"
              onClick={() => setStep('images')}
              className="inline-flex items-center gap-1 px-3.5 py-2 rounded-lg bg-[#1D2B4F] text-white text-[11px] font-bold"
            >
              Next <ArrowRight className="w-3 h-3" />
            </button>
          </div>
        </div>
      )}

      {/* Step 2 — Photos */}
      {step === 'images' && (
        <div className="p-2.5 space-y-2">
          <div className="flex items-center justify-between gap-2">
            <div className="text-[10px] font-bold uppercase tracking-wide text-gray-400">Photos the site will use</div>
            <button
              type="button"
              onClick={() => saveImages({})}
              className="text-[10px] font-semibold text-gray-500 hover:text-[#EE6330]"
            >
              Reset all
            </button>
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
            {THEME_IMAGE_SLOTS.map((slot) => {
              const custom = themeImages[slot.key] || '';
              const uploading = uploadingSlot === slot.key;
              return (
                <div key={slot.key} className="rounded-lg border border-gray-200 overflow-hidden">
                  <div className="relative aspect-[16/9] bg-gray-100">
                    <img
                      src={custom ? resolveMediaUrl(custom) : slot.defaultUrl}
                      alt={slot.label}
                      className="w-full h-full object-cover"
                    />
                    {custom && (
                      <button
                        type="button"
                        onClick={() => handleSlotReset(slot.key)}
                        className="absolute top-1 right-1 px-1.5 py-0.5 rounded bg-white/95 text-rose-600 text-[9px] font-bold shadow-sm"
                      >
                        Reset
                      </button>
                    )}
                  </div>
                  <div className="flex items-center justify-between gap-1 px-1.5 py-1">
                    <span className="text-[9px] font-bold text-gray-600 truncate">{slot.label}</span>
                    <label
                      className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-[#1D2B4F] text-white text-[9px] font-bold cursor-pointer ${
                        uploading ? 'opacity-60 pointer-events-none' : ''
                      }`}
                    >
                      {uploading ? <Loader2 className="w-2.5 h-2.5 animate-spin" /> : <Upload className="w-2.5 h-2.5" />}
                      {custom ? 'Change' : 'Upload'}
                      <input
                        type="file"
                        accept="image/png,image/jpeg,image/webp"
                        className="hidden"
                        onChange={(e) => {
                          handleSlotUpload(slot.key, e.target.files?.[0]);
                          e.target.value = '';
                        }}
                      />
                    </label>
                  </div>
                </div>
              );
            })}
          </div>
          <div className="flex items-center justify-between pt-1">
            <button
              type="button"
              onClick={() => setStep('theme')}
              className="inline-flex items-center gap-1 px-3 py-2 rounded-lg border border-orange-200 text-[11px] font-bold text-[#1D2B4F]"
            >
              <ChevronLeft className="w-3 h-3" /> Back
            </button>
            <button
              type="button"
              onClick={() => setStep('content')}
              className="inline-flex items-center gap-1 px-3.5 py-2 rounded-lg bg-[#1D2B4F] text-white text-[11px] font-bold"
            >
              Next <ArrowRight className="w-3 h-3" />
            </button>
          </div>
        </div>
      )}

      {/* Step 3 — Content */}
      {step === 'content' && (
        <div className="p-2.5 space-y-2">
          <div className="text-[10px] font-bold uppercase tracking-wide text-gray-400">Details the AI writes from</div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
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
          <div className="flex items-center justify-between pt-1">
            <button
              type="button"
              onClick={() => setStep('images')}
              className="inline-flex items-center gap-1 px-3 py-2 rounded-lg border border-orange-200 text-[11px] font-bold text-[#1D2B4F]"
            >
              <ChevronLeft className="w-3 h-3" /> Back
            </button>
            <button
              type="button"
              onClick={handleGenerate}
              disabled={busy === 'generate' || !form.school_name.trim()}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-gradient-to-r from-[#EE6330] to-[#F59E0B] text-white text-[11px] font-black disabled:opacity-50"
            >
              {busy === 'generate' ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Wand2 className="w-3.5 h-3.5" />}
              Start building
            </button>
          </div>
        </div>
      )}

      {/* Building */}
      {step === 'building' && (
        <div className="p-8 text-center space-y-3">
          <span
            className="w-11 h-11 rounded-xl inline-flex items-center justify-center text-white"
            style={{ backgroundColor: tone.hex }}
          >
            <Sparkles className="w-5 h-5" />
          </span>
          <div className="text-sm font-black text-[#1D2B4F]">Building the website…</div>
          <div className="text-[11px] text-gray-500">
            {tone.label} theme · every page is being written for {form.school_name}.
          </div>
          <div className="max-w-sm mx-auto">
            <div className="h-2 rounded-full bg-gray-200 overflow-hidden">
              <div
                className="h-full rounded-full transition-all duration-500"
                style={{ width: `${progress}%`, backgroundColor: tone.hex }}
              />
            </div>
            <div className="mt-1 text-[10px] font-bold text-gray-500 tabular-nums">{progress}%</div>
          </div>
        </div>
      )}

      {/* Step 4 — Review & Publish */}
      {step === 'review' && (
        <div className="p-2.5 space-y-2">
          <div className="flex items-center justify-between gap-2">
            <div className="text-[10px] font-bold uppercase tracking-wide text-gray-400">Review &amp; publish</div>
            <div className="flex items-center gap-1">
              {[
                { id: 'mobile', icon: Smartphone },
                { id: 'tablet', icon: Tablet },
                { id: 'desktop', icon: Monitor },
              ].map((d) => (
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
                onClick={() => loadToken()}
                title="Refresh preview"
                className="p-1 rounded border border-orange-200 text-gray-500"
              >
                <RefreshCw className="w-3 h-3" />
              </button>
            </div>
          </div>

          <AiWebsitePreviewFrame src={previewUrl} device={device} height={440} title="Website review" />

          {draft && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <EditField
                label="Tagline"
                value={draft.tagline || ''}
                onChange={(v) => patch('tagline', v)}
                onRewrite={() => handleRewrite('tagline')}
                rewriting={busy === 'rw-tagline'}
              />
              <EditField
                label="Hero headline"
                value={draft.hero_title || ''}
                onChange={(v) => patch('hero_title', v)}
                onRewrite={() => handleRewrite('hero_title')}
                rewriting={busy === 'rw-hero_title'}
              />
              <EditField
                label="About description"
                className="sm:col-span-2"
                textarea
                value={draft.about?.description || ''}
                onChange={(v) => patch('about.description', v)}
                onRewrite={() => handleRewrite('about_description')}
                rewriting={busy === 'rw-about_description'}
              />
              <EditField
                label="Principal message"
                className="sm:col-span-2"
                textarea
                value={draft.about?.principal_message || ''}
                onChange={(v) => patch('about.principal_message', v)}
                onRewrite={() => handleRewrite('principal_message')}
                rewriting={busy === 'rw-principal_message'}
              />
            </div>
          )}

          {published && (
            <div className="flex items-center gap-1.5 rounded-lg border border-emerald-200 bg-emerald-50 px-2.5 py-1.5 text-[10px] font-semibold text-emerald-700">
              <Check className="w-3 h-3" /> Published — the client site is live.
            </div>
          )}

          <div className="flex items-center justify-between pt-1">
            <button
              type="button"
              onClick={() => setStep('content')}
              className="inline-flex items-center gap-1 px-3 py-2 rounded-lg border border-orange-200 text-[11px] font-bold text-[#1D2B4F]"
            >
              <ChevronLeft className="w-3 h-3" /> Back
            </button>
            <div className="flex items-center gap-1.5">
              {site?.slug && (
                <a
                  href={`/school/${site.slug}?preview_theme=${encodeURIComponent(draft?.theme || form.theme)}`}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1 px-2.5 py-2 rounded-lg border border-orange-200 text-[11px] font-bold text-[#1D2B4F]"
                >
                  <ExternalLink className="w-3 h-3" /> Open
                </a>
              )}
              <button
                type="button"
                onClick={handlePublish}
                disabled={busy === 'publish'}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-emerald-600 text-white text-[11px] font-black disabled:opacity-60"
              >
                {busy === 'publish' ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Globe className="w-3.5 h-3.5" />}
                Publish website
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function Field({ label, children, className = '' }) {
  return (
    <label className={`block ${className}`}>
      <span className="block mb-1 text-[10px] font-bold uppercase tracking-wide text-gray-500">{label}</span>
      {children}
    </label>
  );
}

function EditField({ label, value, onChange, onRewrite, rewriting, textarea, className = '' }) {
  return (
    <div className={className}>
      <div className="flex items-center justify-between mb-1">
        <span className="text-[10px] font-bold uppercase tracking-wide text-gray-500">{label}</span>
        <button
          type="button"
          onClick={onRewrite}
          disabled={rewriting}
          className="inline-flex items-center gap-1 text-[9px] font-bold text-[#EE6330] hover:underline disabled:opacity-50"
        >
          {rewriting ? <Loader2 className="w-2.5 h-2.5 animate-spin" /> : <Sparkles className="w-2.5 h-2.5" />}
          AI rewrite
        </button>
      </div>
      {textarea ? (
        <textarea
          rows={2}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          className={`${INP} resize-none leading-snug`}
        />
      ) : (
        <input value={value} onChange={(e) => onChange(e.target.value)} className={INP} />
      )}
    </div>
  );
}
