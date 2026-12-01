import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  ArrowRight,
  BookOpen,
  Building2,
  CheckCircle2,
  ExternalLink,
  GalleryHorizontal,
  Globe,
  HelpCircle,
  Info,
  Loader2,
  Lock,
  Mail,
  MapPin,
  Palette,
  Phone,
  RotateCcw,
  Sparkles,
  Upload,
  Wand2,
  Zap,
} from 'lucide-react';
import { toast } from 'sonner';
import { apiFetch, resolveMediaUrl } from '../api/client';
import { useAuth } from '../context/AuthContext';

const BOARDS = ['CBSE', 'ICSE', 'IB / Cambridge', 'State Board', 'CBSE + IB'];
const TONES = [
  { id: 'royal', label: 'Oxford Navy', hex: '#1e3a8a' },
  { id: 'emerald', label: 'Cambridge Forest', hex: '#0f5132' },
  { id: 'crimson', label: 'Harvard Burgundy', hex: '#881337' },
  { id: 'indigo', label: 'Modern STEM Slate', hex: '#312e81' },
];
const STEPS = ['School Details', 'AI Generating', 'Review & Submit', 'Live'];

export default function AiWebsiteBuilderPage() {
  const { school } = useAuth();
  const [state, setState] = useState(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [step, setStep] = useState(0);
  const [draft, setDraft] = useState(null);
  const logoRef = useRef(null);

  const [form, setForm] = useState({
    school_name: '',
    tagline: '',
    address: '',
    city: '',
    board: '',
    classes: '',
    subjects: '',
    facilities: '',
    phone: '',
    email: '',
    principal_name: '',
    logo_url: '',
    theme: 'royal',
    extra_notes: '',
  });

  const set = (key, val) => setForm((prev) => ({ ...prev, [key]: val }));

  async function load() {
    try {
      const res = await apiFetch('/website/ai/builder');
      setState(res);
      const p = res?.preview || {};
      setForm((prev) => ({
        ...prev,
        school_name: prev.school_name || p.brand_name || school?.school_name || '',
        tagline: prev.tagline || res?.brief?.tagline || p.tagline || '',
        address: prev.address || p.contact?.address || '',
        city: prev.city || p.contact?.city || school?.city || '',
        board: prev.board || (p.board || '').replace(/ Affiliated$/i, '') || '',
        classes: prev.classes || p.academics?.classes_offered || '',
        phone: prev.phone || p.contact?.phone || '',
        email: prev.email || p.contact?.email || '',
        logo_url: prev.logo_url || res?.brief?.logo_url || '',
        theme: res?.preview?.theme || 'royal',
      }));
      if (res?.preview) setDraft((prev) => prev || res.preview);
      if (res?.is_locked) setStep(3);
      else if (res?.status === 'draft') setStep(2);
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

  const remaining = state?.remaining ?? 0;
  const limit = state?.daily_limit ?? 3;
  const blocked = !state?.enabled || state?.is_locked || remaining <= 0;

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

  async function handleGenerate() {
    if (!form.school_name.trim()) {
      toast.error('School name is required');
      return;
    }
    setBusy(true);
    setStep(1);
    try {
      const payload = {};
      Object.entries(form).forEach(([k, v]) => {
        if (typeof v === 'string' && v.trim()) payload[k] = v.trim();
      });
      const res = await apiFetch('/website/ai/builder/generate', {
        method: 'POST',
        body: JSON.stringify(payload),
      });
      setState(res.state);
      setDraft(res.state.preview);
      setStep(2);
      toast.success('AI filled all pages. Review before submitting.');
    } catch (err) {
      setStep(0);
      toast.error(err.message || 'AI generation failed');
      load();
    } finally {
      setBusy(false);
    }
  }

  async function handleSubmit() {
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
        }),
      });
      setState(res.state);
      setDraft(res.state.preview);
      setStep(3);
      toast.success('Website submitted and locked.');
    } catch (err) {
      toast.error(err.message || 'Submit failed');
    } finally {
      setBusy(false);
    }
  }

  const patch = (path, value) =>
    setDraft((prev) => {
      if (!prev) return prev;
      const next = { ...prev, about: { ...prev.about }, academics: { ...prev.academics }, admissions: { ...prev.admissions }, contact: { ...prev.contact } };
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
        This builder is for school accounts. Manage limits in <Link className="text-brand-700 font-semibold" to="/admin/ai-studio">AI Studio</Link>.
      </div>
    );
  }

  if (loading) return <div className="p-8 text-sm text-slate-500">Loading AI builder...</div>;

  return (
    <div className="p-5 max-w-6xl mx-auto space-y-5">
      {/* Header */}
      <div className="rounded-2xl bg-gradient-to-r from-[#111C3A] via-[#1E3A8A] to-[#7C2D12] text-white p-5 sm:p-6 shadow-lg">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <span className="inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider bg-white/15 px-2.5 py-1 rounded-full">
              <Sparkles className="w-3.5 h-3.5" /> AI Website Builder · 1 Click
            </span>
            <h1 className="text-xl sm:text-2xl font-black mt-2 tracking-tight">Build Your Complete School Website with AI</h1>
            <p className="text-xs text-white/75 mt-1 max-w-2xl">
              Fill your school details → AI writes header, hero, about us, academics, admissions, gallery, FAQs, contact & footer → review → submit.
            </p>
          </div>
          <div className="rounded-xl bg-white/10 border border-white/20 px-3.5 py-2.5 text-xs">
            <div className="font-bold flex items-center gap-1.5">
              <Zap className="w-3.5 h-3.5 text-amber-300" /> AI Generations Today
            </div>
            <div className="mt-1 text-lg font-black">
              {limit - remaining}
              <span className="text-white/60 text-xs font-semibold"> / {limit}</span>
            </div>
            <div className="text-[11px] text-white/70">
              {state?.is_locked ? 'Locked after submit' : remaining > 0 ? `${remaining} remaining` : 'Daily limit reached'}
            </div>
          </div>
        </div>
        <div className="flex flex-wrap gap-2 mt-4">
          {STEPS.map((s, i) => (
            <div
              key={s}
              className={`text-[11px] font-bold px-2.5 py-1 rounded-full border ${
                i < step
                  ? 'bg-emerald-400/20 border-emerald-300/40 text-emerald-100'
                  : i === step
                    ? 'bg-white text-[#1E3A8A] border-white'
                    : 'bg-white/10 border-white/20 text-white/60'
              }`}
            >
              {i < step ? '✓ ' : `${i + 1}. `}
              {s}
            </div>
          ))}
        </div>
      </div>

      {!state?.configured && (
        <div className="rounded-xl border border-amber-200 bg-amber-50 text-amber-900 text-xs p-3.5 flex items-start gap-2">
          <Info className="w-4 h-4 mt-0.5 shrink-0" />
          AI is not configured yet. Ask your EduVault account manager to add the API key in AI Studio.
        </div>
      )}
      {state?.is_locked && (
        <div className="rounded-xl border border-slate-200 bg-slate-50 text-slate-700 text-xs p-3.5 flex items-start gap-2">
          <Lock className="w-4 h-4 mt-0.5 shrink-0" />
          This website is locked ({state.locked_by === 'super_admin' ? 'by EduVault admin' : 'after final submit'}). Request an unlock from support to rebuild it with AI.
        </div>
      )}

      {step === 3 ? (
        <div className="rounded-2xl border border-emerald-200 bg-emerald-50/60 p-6 text-center space-y-3">
          <CheckCircle2 className="w-12 h-12 text-emerald-600 mx-auto" />
          <h2 className="text-lg font-black text-emerald-900">Your website is ready</h2>
          <p className="text-xs text-emerald-800 max-w-md mx-auto">
            AI content is saved to your website and locked. EduVault will review and publish it. Need changes later? Ask support to unlock.
          </p>
          <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
            {state?.site_path && (
              <a
                href={state.site_path}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-emerald-600 text-white text-xs font-bold hover:bg-emerald-700"
              >
                <ExternalLink className="w-3.5 h-3.5" /> Preview Website
              </a>
            )}
            <Link to="/website-setup" className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-white border border-emerald-300 text-emerald-800 text-xs font-bold">
              <Globe className="w-3.5 h-3.5" /> Website Settings
            </Link>
          </div>
        </div>
      ) : step === 1 ? (
        <div className="rounded-2xl border border-slate-200 bg-white p-10 text-center space-y-3">
          <Loader2 className="w-10 h-10 text-[#EE6330] animate-spin mx-auto" />
          <h2 className="font-bold text-slate-900">AI is writing your school website...</h2>
          <p className="text-xs text-slate-500">Header · Hero · About Us · Academics · Admissions · Gallery · FAQs · Contact · Footer</p>
        </div>
      ) : step === 0 ? (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
          <div className="lg:col-span-2 rounded-2xl border border-slate-200 bg-white p-5 space-y-4">
            <h2 className="text-sm font-bold text-slate-900 flex items-center gap-2">
              <Building2 className="w-4 h-4 text-brand-600" /> School Details
            </h2>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <Field label="School Name *">
                <input className={INP} value={form.school_name} onChange={(e) => set('school_name', e.target.value)} placeholder="Sunrise Public School" />
              </Field>
              <Field label="Tagline / Motto">
                <input className={INP} value={form.tagline} onChange={(e) => set('tagline', e.target.value)} placeholder="Learning for Life" />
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
                <input className={INP} value={form.city} onChange={(e) => set('city', e.target.value)} placeholder="New Delhi" />
              </Field>
              <Field label="Address">
                <input className={INP} value={form.address} onChange={(e) => set('address', e.target.value)} placeholder="Sector 12, Dwarka" />
              </Field>
              <Field label="Phone">
                <input className={INP} value={form.phone} onChange={(e) => set('phone', e.target.value)} placeholder="+91 98765 43210" />
              </Field>
              <Field label="Email">
                <input className={INP} value={form.email} onChange={(e) => set('email', e.target.value)} placeholder="info@school.edu.in" />
              </Field>
              <Field label="Principal Name">
                <input className={INP} value={form.principal_name} onChange={(e) => set('principal_name', e.target.value)} placeholder="Dr. Meera Sharma" />
              </Field>
              <Field label="Classes / Wings">
                <input className={INP} value={form.classes} onChange={(e) => set('classes', e.target.value)} placeholder="Nursery to Class XII" />
              </Field>
              <Field label="Courses / Streams">
                <input className={INP} value={form.subjects} onChange={(e) => set('subjects', e.target.value)} placeholder="Science, Commerce, Humanities" />
              </Field>
              <Field label="Key Highlights / Facilities" className="sm:col-span-2">
                <input className={INP} value={form.facilities} onChange={(e) => set('facilities', e.target.value)} placeholder="Smart labs, sports academy, transport, robotics" />
              </Field>
              <Field label="Prompt to AI (optional)" className="sm:col-span-2">
                <textarea
                  className={INP}
                  rows={3}
                  value={form.extra_notes}
                  onChange={(e) => set('extra_notes', e.target.value)}
                  placeholder="e.g. 25 years legacy, focus on STEM & sports, warm and premium tone"
                />
              </Field>
            </div>
          </div>

          <div className="space-y-4">
            <div className="rounded-2xl border border-slate-200 bg-white p-4 space-y-3">
              <h3 className="text-xs font-bold text-slate-900 flex items-center gap-1.5">
                <Upload className="w-3.5 h-3.5 text-brand-600" /> School Logo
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
                  {uploading ? 'Uploading...' : 'Upload logo'}
                </button>
                <input ref={logoRef} type="file" accept="image/*" hidden onChange={(e) => handleLogo(e.target.files?.[0])} />
              </div>
            </div>

            <div className="rounded-2xl border border-slate-200 bg-white p-4 space-y-2.5">
              <h3 className="text-xs font-bold text-slate-900 flex items-center gap-1.5">
                <Palette className="w-3.5 h-3.5 text-brand-600" /> Tone / Theme
              </h3>
              <div className="grid grid-cols-2 gap-2">
                {TONES.map((t) => (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => set('theme', t.id)}
                    className={`rounded-lg border px-2 py-2 text-left transition ${
                      form.theme === t.id ? 'border-brand-500 ring-1 ring-brand-400 bg-brand-50/60' : 'border-slate-200 hover:border-slate-300'
                    }`}
                  >
                    <span className="block w-4 h-4 rounded-full mb-1" style={{ backgroundColor: t.hex }} />
                    <span className="text-[11px] font-bold text-slate-700">{t.label}</span>
                  </button>
                ))}
              </div>
            </div>

            <button
              type="button"
              onClick={handleGenerate}
              disabled={busy || blocked}
              className="w-full inline-flex items-center justify-center gap-2 px-4 py-3 rounded-xl bg-gradient-to-r from-[#EE6330] to-[#F59E0B] text-white text-sm font-black shadow-md hover:opacity-95 disabled:opacity-50"
            >
              <Wand2 className="w-4 h-4" /> Generate Website with AI
            </button>
            <p className="text-[11px] text-slate-500 text-center">
              {state?.is_locked ? 'Locked — ask support to unlock' : remaining > 0 ? `${remaining} of ${limit} AI generations left today` : 'Daily AI limit reached'}
            </p>
          </div>
        </div>
      ) : (
        <ReviewPanel
          draft={draft}
          patch={patch}
          themeHex={themeHex}
          busy={busy}
          remaining={remaining}
          onSubmit={handleSubmit}
          onBack={() => setStep(0)}
        />
      )}
    </div>
  );
}

const INP =
  'w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-brand-200 focus:border-brand-400';

function Field({ label, children, className = '' }) {
  return (
    <label className={`block ${className}`}>
      <span className="block text-[11px] font-bold text-slate-600 mb-1">{label}</span>
      {children}
    </label>
  );
}

function ReviewPanel({ draft, patch, themeHex, busy, remaining, onSubmit, onBack }) {
  if (!draft) return <div className="p-6 text-sm text-slate-500">No AI draft available.</div>;
  const programs = draft.academics?.programs || [];
  const gallery = draft.gallery || [];
  const faqs = draft.faqs || [];

  return (
    <div className="grid grid-cols-1 lg:grid-cols-5 gap-4">
      {/* Live preview */}
      <div className="lg:col-span-3 rounded-2xl border border-slate-200 bg-white overflow-hidden">
        <div className="px-4 py-2.5 border-b border-slate-100 flex items-center justify-between">
          <h2 className="text-xs font-bold text-slate-900 flex items-center gap-1.5">
            <Globe className="w-3.5 h-3.5 text-brand-600" /> Live Preview
          </h2>
          <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400">Review before submit</span>
        </div>
        <div className="max-h-[640px] overflow-y-auto">
          <div className="px-5 py-3 flex items-center justify-between" style={{ backgroundColor: themeHex }}>
            <div className="flex items-center gap-2 text-white">
              <span className="font-black text-xs uppercase tracking-wide">{draft.brand_name}</span>
            </div>
            <div className="hidden sm:flex gap-2.5 text-[10px] font-bold text-white/85">
              {(draft.header?.nav || []).map((n) => (
                <span key={n}>{n}</span>
              ))}
            </div>
          </div>

          <div className="px-5 py-8 text-center border-b border-slate-100" style={{ background: `linear-gradient(180deg, ${themeHex}10, #ffffff)` }}>
            <span className="text-[10px] font-black uppercase tracking-widest" style={{ color: themeHex }}>
              {draft.tagline}
            </span>
            <h2 className="text-lg font-black text-slate-900 mt-2 leading-tight">{draft.hero_title}</h2>
            <p className="text-[11px] text-slate-600 mt-2 max-w-md mx-auto">{draft.hero_subtitle}</p>
            <div className="flex justify-center gap-2 mt-3">
              <span className="px-3 py-1.5 rounded-lg text-[10px] font-bold text-white" style={{ backgroundColor: themeHex }}>
                Apply Online
              </span>
              <span className="px-3 py-1.5 rounded-lg text-[10px] font-bold border" style={{ borderColor: themeHex, color: themeHex }}>
                Campus Tour
              </span>
            </div>
          </div>

          <Section title="About Us" icon={Building2}>
            <p className="text-[11px] font-bold text-slate-800">{draft.about?.title}</p>
            <p className="text-[11px] text-slate-600 mt-1">{draft.about?.description}</p>
            <p className="text-[11px] text-slate-500 italic mt-2">“{draft.about?.principal_message}”</p>
            <p className="text-[10px] font-bold mt-2" style={{ color: themeHex }}>{draft.about?.years_excellence}</p>
          </Section>

          <Section title="Academics & Programs" icon={BookOpen}>
            <p className="text-[11px] text-slate-600">{draft.academics?.classes_offered}</p>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 mt-2">
              {programs.map((p) => (
                <div key={p.title} className="rounded-lg border border-slate-200 p-2">
                  <div className="text-[11px] font-bold text-slate-800">{p.title}</div>
                  <div className="text-[10px] text-slate-500 mt-0.5">{p.description}</div>
                </div>
              ))}
            </div>
          </Section>

          <Section title="Admissions" icon={CheckCircle2}>
            <p className="text-[11px] text-slate-700 font-semibold">{draft.admissions?.admission_notice}</p>
            <p className="text-[10px] text-slate-500 mt-1">{draft.admissions?.admission_fee_note}</p>
          </Section>

          <Section title="Student Gallery" icon={GalleryHorizontal}>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
              {gallery.map((g, i) => (
                <div key={`${g.student_name}-${i}`} className="rounded-lg border border-slate-200 p-2">
                  <div className="text-[11px] font-bold text-slate-800">{g.student_name}</div>
                  <div className="text-[10px] text-slate-500">{g.class_or_batch}</div>
                  <div className="text-[10px] mt-1" style={{ color: themeHex }}>{g.achievement}</div>
                </div>
              ))}
            </div>
          </Section>

          <Section title="Parent FAQs" icon={HelpCircle}>
            <div className="space-y-1.5">
              {faqs.map((f, i) => (
                <div key={i}>
                  <div className="text-[11px] font-bold text-slate-800">{f.question}</div>
                  <div className="text-[10px] text-slate-500">{f.answer}</div>
                </div>
              ))}
            </div>
          </Section>

          <Section title="Contact Us" icon={Phone}>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 text-[11px] text-slate-600">
              <span className="flex items-center gap-1"><Phone className="w-3 h-3" /> {draft.contact?.phone}</span>
              <span className="flex items-center gap-1"><Mail className="w-3 h-3" /> {draft.contact?.email}</span>
              <span className="flex items-center gap-1"><MapPin className="w-3 h-3" /> {draft.contact?.address} {draft.contact?.city}</span>
              <span>{draft.contact?.school_hours}</span>
            </div>
          </Section>

          <div className="px-5 py-4 text-white text-[10px]" style={{ backgroundColor: themeHex }}>
            <div className="font-black uppercase">{draft.footer?.brand}</div>
            <div className="opacity-80 mt-1">{draft.footer?.note}</div>
          </div>
        </div>
      </div>

      {/* Editable fields */}
      <div className="lg:col-span-2 rounded-2xl border border-slate-200 bg-white p-4 space-y-3 h-fit">
        <h2 className="text-xs font-bold text-slate-900 flex items-center gap-1.5">
          <Sparkles className="w-3.5 h-3.5 text-[#EE6330]" /> Review & Edit Content
        </h2>
        <Field label="Tagline">
          <input className={INP} value={draft.tagline || ''} onChange={(e) => patch('tagline', e.target.value)} />
        </Field>
        <Field label="Hero Title">
          <input className={INP} value={draft.hero_title || ''} onChange={(e) => patch('hero_title', e.target.value)} />
        </Field>
        <Field label="Hero Subtitle">
          <textarea className={INP} rows={2} value={draft.hero_subtitle || ''} onChange={(e) => patch('hero_subtitle', e.target.value)} />
        </Field>
        <Field label="About Us">
          <textarea className={INP} rows={3} value={draft.about?.description || ''} onChange={(e) => patch('about.description', e.target.value)} />
        </Field>
        <Field label="Principal Message">
          <textarea className={INP} rows={2} value={draft.about?.principal_message || ''} onChange={(e) => patch('about.principal_message', e.target.value)} />
        </Field>
        <Field label="Admission Notice">
          <textarea className={INP} rows={2} value={draft.admissions?.admission_notice || ''} onChange={(e) => patch('admissions.admission_notice', e.target.value)} />
        </Field>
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
        <Field label="Theme">
          <div className="flex gap-2">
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
        </Field>

        <div className="flex items-center gap-2 pt-1">
          <button
            type="button"
            onClick={onBack}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-300 text-xs font-bold text-slate-700 hover:bg-slate-50"
          >
            <RotateCcw className="w-3.5 h-3.5" /> Edit Details
          </button>
          <button
            type="button"
            onClick={onSubmit}
            disabled={busy}
            className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-2.5 rounded-lg bg-emerald-600 text-white text-xs font-black hover:bg-emerald-700 disabled:opacity-60"
          >
            {busy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <ArrowRight className="w-3.5 h-3.5" />} Submit & Finish
          </button>
        </div>
        <p className="text-[10px] text-slate-500 flex items-start gap-1">
          <Lock className="w-3 h-3 mt-0.5 shrink-0" /> Submitting locks the website and sends it for publishing. {remaining} AI generation(s) left today.
        </p>
      </div>
    </div>
  );
}

function Section({ title, icon: Icon, children }) {
  return (
    <div className="px-5 py-4 border-b border-slate-100">
      <h3 className="text-[10px] font-black uppercase tracking-widest text-slate-400 flex items-center gap-1.5 mb-2">
        <Icon className="w-3 h-3" /> {title}
      </h3>
      {children}
    </div>
  );
}
