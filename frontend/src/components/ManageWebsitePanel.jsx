import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Building2,
  CheckCircle2,
  ExternalLink,
  Globe,
  Loader2,
  Palette,
  Phone,
  RefreshCw,
  Save,
  Sparkles,
  Upload,
} from 'lucide-react';
import { toast } from 'sonner';
import { apiFetch, resolveMediaUrl } from '../api/client';
import AiWebsitePreviewFrame from './AiWebsitePreviewFrame';

const THEMES = [
  { id: 'royal', label: 'Navy', hex: '#1e3a8a' },
  { id: 'emerald', label: 'Forest', hex: '#0f5132' },
  { id: 'crimson', label: 'Burgundy', hex: '#881337' },
  { id: 'indigo', label: 'Slate', hex: '#312e81' },
];

const INP =
  'w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-brand-200 focus:border-brand-400';

const EMPTY = {
  brand_name: '',
  tagline: '',
  logo_url: '',
  board: '',
  hero_title: '',
  hero_subtitle: '',
  about_title: '',
  about_description: '',
  principal_message: '',
  admission_notice: '',
  classes_offered: '',
  admission_fee_note: '',
  phone: '',
  email: '',
  address: '',
  city: '',
  school_hours: '',
  theme_color: 'royal',
};

export default function ManageWebsitePanel({ onBuildWithAi }) {
  const [site, setSite] = useState(null);
  const [form, setForm] = useState(EMPTY);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [device, setDevice] = useState('desktop');
  const [previewSrc, setPreviewSrc] = useState('');
  const logoRef = useRef(null);

  const set = (key, val) => setForm((prev) => ({ ...prev, [key]: val }));

  function hydrate(data) {
    setSite(data);
    setForm({
      brand_name: data.brand_name || '',
      tagline: data.tagline || '',
      logo_url: data.logo_url || '',
      board: (data.board || '').replace(/ Affiliated$/i, ''),
      hero_title: data.hero_title || '',
      hero_subtitle: data.hero_subtitle || '',
      about_title: data.about_title || '',
      about_description: data.about_description || '',
      principal_message: data.principal_message || '',
      admission_notice: data.admission_notice || '',
      classes_offered: data.classes_offered || '',
      admission_fee_note: data.admission_fee_note || '',
      phone: data.phone || '',
      email: data.email || '',
      address: data.address || '',
      city: data.city || '',
      school_hours: data.school_hours || '',
      theme_color: data.theme_color || 'royal',
    });
  }

  async function load() {
    try {
      const data = await apiFetch('/website/me');
      hydrate(data);
      if (data.slug) {
        setPreviewSrc(
          data.is_published
            ? `/school/${data.slug}`
            : `/school/${data.slug}?preview_theme=${data.theme_color || 'royal'}`
        );
      }
    } catch (err) {
      toast.error(err.message || 'Could not load website data');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    load();
  }, []);

  const themeHex = useMemo(
    () => THEMES.find((t) => t.id === form.theme_color)?.hex || '#1e3a8a',
    [form.theme_color]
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

  async function handleSave() {
    setSaving(true);
    try {
      const res = await apiFetch('/website/me/content', {
        method: 'PUT',
        body: JSON.stringify(form),
      });
      if (res?.website) hydrate(res.website);
      toast.success('Website details saved');
    } catch (err) {
      toast.error(err.message || 'Could not save changes');
    } finally {
      setSaving(false);
    }
  }

  if (loading) return <div className="p-8 text-sm text-slate-500">Loading your website...</div>;

  return (
    <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
      <div className="space-y-3">
        <Card title="Brand" icon={Building2}>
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
              className="inline-flex items-center gap-1.5 text-xs font-bold px-3 py-2 rounded-lg border border-slate-300 text-slate-700 hover:bg-slate-50 disabled:opacity-60"
            >
              {uploading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Upload className="w-3.5 h-3.5" />}
              {uploading ? 'Uploading...' : form.logo_url ? 'Change logo' : 'Upload logo'}
            </button>
            <input ref={logoRef} type="file" accept="image/*" hidden onChange={(e) => handleLogo(e.target.files?.[0])} />
          </div>
          <Field label="School Name">
            <input className={INP} value={form.brand_name} onChange={(e) => set('brand_name', e.target.value)} />
          </Field>
          <div className="grid grid-cols-2 gap-2">
            <Field label="Tagline">
              <input className={INP} value={form.tagline} onChange={(e) => set('tagline', e.target.value)} />
            </Field>
            <Field label="Board">
              <input className={INP} value={form.board} onChange={(e) => set('board', e.target.value)} placeholder="CBSE" />
            </Field>
          </div>
          <Field label="Theme">
            <div className="flex gap-2 pt-0.5">
              {THEMES.map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => set('theme_color', t.id)}
                  title={t.label}
                  className={`w-7 h-7 rounded-full border-2 ${form.theme_color === t.id ? 'border-slate-900' : 'border-white'}`}
                  style={{ backgroundColor: t.hex }}
                />
              ))}
            </div>
          </Field>
        </Card>

        <Card title="Home Page" icon={Sparkles}>
          <Field label="Hero Title">
            <input className={INP} value={form.hero_title} onChange={(e) => set('hero_title', e.target.value)} />
          </Field>
          <Field label="Hero Subtitle">
            <textarea className={INP} rows={2} value={form.hero_subtitle} onChange={(e) => set('hero_subtitle', e.target.value)} />
          </Field>
        </Card>

        <Card title="About Us" icon={Globe}>
          <Field label="About Title">
            <input className={INP} value={form.about_title} onChange={(e) => set('about_title', e.target.value)} />
          </Field>
          <Field label="About Description">
            <textarea className={INP} rows={3} value={form.about_description} onChange={(e) => set('about_description', e.target.value)} />
          </Field>
          <Field label="Principal Message">
            <textarea className={INP} rows={2} value={form.principal_message} onChange={(e) => set('principal_message', e.target.value)} />
          </Field>
        </Card>

        <Card title="Admissions" icon={CheckCircle2}>
          <Field label="Classes Offered">
            <input className={INP} value={form.classes_offered} onChange={(e) => set('classes_offered', e.target.value)} />
          </Field>
          <Field label="Admission Notice">
            <textarea className={INP} rows={2} value={form.admission_notice} onChange={(e) => set('admission_notice', e.target.value)} />
          </Field>
          <Field label="Fee / Tour Note">
            <input className={INP} value={form.admission_fee_note} onChange={(e) => set('admission_fee_note', e.target.value)} />
          </Field>
        </Card>

        <Card title="Contact" icon={Phone}>
          <div className="grid grid-cols-2 gap-2">
            <Field label="Phone">
              <input className={INP} value={form.phone} onChange={(e) => set('phone', e.target.value)} />
            </Field>
            <Field label="Email">
              <input className={INP} value={form.email} onChange={(e) => set('email', e.target.value)} />
            </Field>
            <Field label="Address">
              <input className={INP} value={form.address} onChange={(e) => set('address', e.target.value)} />
            </Field>
            <Field label="City">
              <input className={INP} value={form.city} onChange={(e) => set('city', e.target.value)} />
            </Field>
            <Field label="School Hours" className="col-span-2">
              <input className={INP} value={form.school_hours} onChange={(e) => set('school_hours', e.target.value)} />
            </Field>
          </div>
        </Card>
      </div>

      <div className="space-y-2 lg:sticky lg:top-4 h-fit">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-xs font-bold text-slate-900 flex items-center gap-1.5">
            <Globe className="w-3.5 h-3.5 text-brand-600" /> Live preview
          </h3>
          <div className="flex items-center gap-1">
            {['mobile', 'tablet', 'desktop'].map((d) => (
              <button
                key={d}
                type="button"
                onClick={() => setDevice(d)}
                className={`text-[10px] font-bold capitalize px-2 py-1 rounded-md border ${
                  device === d ? 'bg-slate-900 text-white border-slate-900' : 'border-slate-200 text-slate-600'
                }`}
              >
                {d}
              </button>
            ))}
            <button
              type="button"
              onClick={load}
              title="Refresh"
              className="p-1.5 rounded-md border border-slate-200 text-slate-500 hover:bg-slate-100"
            >
              <RefreshCw className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>

        <AiWebsitePreviewFrame src={previewSrc} device={device} height={760} title="Your website" />

        {!site?.is_published && (
          <p className="text-[10px] text-amber-700 bg-amber-50 border border-amber-200 rounded-lg px-2.5 py-2">
            This is a sample layout. Publish from the AI Builder tab to make it live.
          </p>
        )}

        <div className="flex flex-wrap items-center gap-2 rounded-2xl border border-slate-200 bg-white p-3">
          <button
            type="button"
            onClick={handleSave}
            disabled={saving}
            className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-lg bg-emerald-600 text-white text-xs font-black hover:bg-emerald-700 disabled:opacity-60"
          >
            {saving ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Save className="w-3.5 h-3.5" />} Save changes
          </button>
          {site?.is_published && site?.public_path && (
            <a
              href={site.public_path}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-300 text-xs font-bold text-slate-700 hover:bg-slate-50"
            >
              <ExternalLink className="w-3.5 h-3.5" /> View website
            </a>
          )}
          <div className="flex-1" />
          <button
            type="button"
            onClick={onBuildWithAi}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-brand-300 bg-brand-50 text-xs font-bold text-brand-800 hover:bg-brand-100"
          >
            <Sparkles className="w-3.5 h-3.5" /> Rebuild with AI
          </button>
        </div>
        <p className="text-[10px] text-slate-400 px-1">
          Theme accent: <span className="font-bold" style={{ color: themeHex }}>{form.theme_color}</span>
        </p>
      </div>
    </div>
  );
}

function Field({ label, children, className = '' }) {
  return (
    <label className={`block ${className}`}>
      <span className="block text-[11px] font-bold text-slate-600 mb-1">{label}</span>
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
