import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  BookOpen,
  Building2,
  ExternalLink,
  GraduationCap,
  ImagePlus,
  Loader2,
  Palette,
  Phone,
  Plus,
  Save,
  Sparkles,
  Trash2,
  Upload,
  Video,
} from 'lucide-react';
import { toast } from 'sonner';
import { apiFetch, resolveMediaUrl } from '../api/client';
import { resizeGalleryImage } from '../lib/galleryPhotos';
import { THEME_IMAGE_SLOTS } from '../lib/themeImages';
import AdminThemeContentPanel from './AdminThemeContentPanel';

const TABS = [
  { id: 'home', label: 'Home', icon: Building2 },
  { id: 'about', label: 'About', icon: BookOpen },
  { id: 'academics', label: 'Academics', icon: GraduationCap },
  { id: 'admissions', label: 'Admissions', icon: Sparkles },
  { id: 'gallery', label: 'Gallery', icon: ImagePlus },
  { id: 'images', label: 'Theme Images', icon: ImagePlus },
  { id: 'contact', label: 'Contact & Footer', icon: Phone },
  { id: 'nav', label: 'Navbar · Sections · Texts', icon: Palette },
];

const SOCIAL_KEYS = ['facebook', 'instagram', 'youtube', 'twitter'];

function Text({ label, value, onChange, rows, placeholder, hint }) {
  const cls = 'w-full px-2.5 py-1.5 text-[11px] border border-gray-200 rounded-md focus:outline-none focus:border-[#EE6330]';
  return (
    <label className="block">
      <span className="block text-[10px] font-semibold text-gray-500 mb-0.5">{label}</span>
      {rows ? (
        <textarea rows={rows} value={value || ''} placeholder={placeholder} onChange={(e) => onChange(e.target.value)} className={cls} />
      ) : (
        <input value={value || ''} placeholder={placeholder} onChange={(e) => onChange(e.target.value)} className={cls} />
      )}
      {hint && <span className="block text-[9px] text-gray-400 mt-0.5">{hint}</span>}
    </label>
  );
}

function Card({ title, children, action }) {
  return (
    <section className="rounded-xl border border-gray-200 bg-white p-3 space-y-2">
      <div className="flex items-center justify-between gap-2">
        <h3 className="text-[10px] font-bold uppercase tracking-wide text-gray-400">{title}</h3>
        {action}
      </div>
      {children}
    </section>
  );
}

function RowShell({ children, onUp, onDown, onDelete }) {
  return (
    <div className="rounded-lg border border-gray-200 p-2 space-y-1.5 bg-[#FCFCFD]">
      <div className="flex items-center justify-end gap-1">
        <button type="button" onClick={onUp} className="p-0.5 text-gray-400 hover:text-gray-700" title="Move up">
          <ArrowUp className="w-3 h-3" />
        </button>
        <button type="button" onClick={onDown} className="p-0.5 text-gray-400 hover:text-gray-700" title="Move down">
          <ArrowDown className="w-3 h-3" />
        </button>
        <button type="button" onClick={onDelete} className="p-0.5 text-red-400 hover:text-red-600" title="Delete">
          <Trash2 className="w-3 h-3" />
        </button>
      </div>
      {children}
    </div>
  );
}

export default function AdminSitePagesEditor({ schoolId, website, onSaved, scope = 'admin' }) {
  const isClient = scope === 'client';
  const base = isClient ? '/website/me' : `/website/admin/clients/${schoolId}`;
  const [tab, setTab] = useState('home');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [data, setData] = useState(null);
  const fileRef = useRef(null);

  useEffect(() => {
    let alive = true;
    if (!isClient && !schoolId) return undefined;
    setLoading(true);
    apiFetch(`${base}/site-content`)
      .then((res) => {
        if (!alive) return;
        const w = res.website || {};
        setData({
          brand_name: w.brand_name || '',
          tagline: w.tagline || '',
          logo_url: w.logo_url || '',
          hero_title: w.hero_title || '',
          hero_subtitle: w.hero_subtitle || '',
          board: w.board || '',
          admissions_open: w.admissions_open !== false,
          admission_session: w.admission_session || '',
          admission_notice: w.admission_notice || '',
          classes_offered: w.classes_offered || '',
          admission_fee_note: w.admission_fee_note || '',
          about_title: w.about_title || '',
          about_description: w.about_description || '',
          principal_message: w.principal_message || '',
          years_excellence: w.years_excellence || '',
          affiliation_no: w.affiliation_no || '',
          school_code: w.school_code || '',
          phone: w.phone || '',
          whatsapp: w.whatsapp || '',
          email: w.email || '',
          address: w.address || '',
          city: w.city || '',
          school_hours: w.school_hours || '',
          transport_available: w.transport_available !== false,
          transport_note: w.transport_note || '',
          google_maps_url: w.google_maps_url || '',
          social: w.social || {},
          theme_images: w.theme_images && typeof w.theme_images === 'object' ? w.theme_images : {},
          programs: Array.isArray(w.programs) ? w.programs : [],
          gallery: Array.isArray(w.gallery) ? w.gallery : [],
          photos: Array.isArray(w.photos) ? w.photos : [],
          videos: Array.isArray(w.videos) ? w.videos : [],
          faqs: Array.isArray(w.faqs) ? w.faqs : [],
        });
      })
      .catch((err) => toast.error(err.message || 'Could not load website data'))
      .finally(() => alive && setLoading(false));
    return () => {
      alive = false;
    };
  }, [schoolId, base, isClient]);

  const set = (key, val) => setData((d) => ({ ...d, [key]: val }));
  const slug = website?.slug || '';

  const listOps = (key) => ({
    add: (row) => setData((d) => ({ ...d, [key]: [...(d[key] || []), row] })),
    patch: (idx, patch) =>
      setData((d) => {
        const next = [...(d[key] || [])];
        next[idx] = { ...next[idx], ...patch };
        return { ...d, [key]: next };
      }),
    remove: (idx) =>
      setData((d) => ({ ...d, [key]: (d[key] || []).filter((_r, i) => i !== idx) })),
    move: (idx, dir) =>
      setData((d) => {
        const next = [...(d[key] || [])];
        const t = idx + dir;
        if (t < 0 || t >= next.length) return d;
        [next[idx], next[t]] = [next[t], next[idx]];
        return { ...d, [key]: next };
      }),
  });

  const programs = useMemo(() => listOps('programs'), []);
  const gallery = useMemo(() => listOps('gallery'), []);
  const photos = useMemo(() => listOps('photos'), []);
  const videos = useMemo(() => listOps('videos'), []);
  const faqs = useMemo(() => listOps('faqs'), []);

  async function uploadLogo(file) {
    if (!file) return;
    setUploading(true);
    try {
      const fd = new FormData();
      fd.append('file', file);
      const res = await apiFetch('/media/school-logo', { method: 'POST', body: fd });
      set('logo_url', res.url);
      toast.success('Logo uploaded — remember to Save');
    } catch (err) {
      toast.error(err.message || 'Logo upload failed');
    } finally {
      setUploading(false);
    }
  }

  async function uploadPhotos(files) {
    const picked = Array.from(files || []).filter(Boolean);
    if (!picked.length) return;
    setUploading(true);
    try {
      const added = [];
      for (const file of picked.slice(0, 10)) {
        const resized = await resizeGalleryImage(file);
        const fd = new FormData();
        fd.append('file', resized);
        const media = await apiFetch('/media/gallery-photo', { method: 'POST', body: fd });
        added.push({ url: media.url, caption: '' });
      }
      setData((d) => ({ ...d, photos: [...(d.photos || []), ...added] }));
      toast.success(`${added.length} photo(s) added — remember to Save`);
    } catch (err) {
      toast.error(err.message || 'Photo upload failed');
    } finally {
      setUploading(false);
      if (fileRef.current) fileRef.current.value = '';
    }
  }

  async function uploadThemeImage(key, file) {
    if (!file) return;
    setUploading(true);
    try {
      const fd = new FormData();
      fd.append('file', file);
      const res = await apiFetch('/media/website-image', { method: 'POST', body: fd });
      set('theme_images', { ...(data.theme_images || {}), [key]: res.url });
      toast.success('Image uploaded — remember to Save');
    } catch (err) {
      toast.error(err.message || 'Image upload failed');
    } finally {
      setUploading(false);
    }
  }

  async function save() {
    if (!data) return;
    setSaving(true);
    try {
      const res = await apiFetch(`${base}/site-content`, {
        method: 'PUT',
        body: JSON.stringify(data),
      });
      toast.success(res.message || 'Website content saved');
      if (res.website) onSaved?.(res.website);
    } catch (err) {
      toast.error(err.message || 'Save failed');
    } finally {
      setSaving(false);
    }
  }

  if (loading) {
    return (
      <div className="py-10 text-center text-xs text-gray-400">
        <Loader2 className="w-4 h-4 mx-auto animate-spin mb-2" /> Loading website data…
      </div>
    );
  }
  if (!data) return <div className="py-8 text-center text-xs text-gray-400">No website data.</div>;

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-orange-100 bg-[#FFFDF9] px-3 py-2">
        <div className="flex flex-wrap items-center gap-1">
          {TABS.map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setTab(t.id)}
              className={`inline-flex items-center gap-1 px-2 py-1 rounded-md text-[10px] font-bold transition ${
                tab === t.id ? 'bg-white text-[#1D2B4F] shadow-sm' : 'text-gray-500 hover:text-[#1D2B4F]'
              }`}
            >
              <t.icon className="w-3 h-3" /> {t.label}
            </button>
          ))}
        </div>
        <div className="flex items-center gap-1.5">
          {slug && (
            <a
              href={`/school/${slug}`}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1 px-2 py-1 rounded-md border border-gray-200 text-[10px] font-semibold text-gray-600"
            >
              <ExternalLink className="w-3 h-3" /> Preview
            </a>
          )}
          <button
            type="button"
            onClick={save}
            disabled={saving}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#1D2B4F] text-white text-[10px] font-bold disabled:opacity-50"
          >
            {saving ? <Loader2 className="w-3 h-3 animate-spin" /> : <Save className="w-3 h-3" />} Save all
          </button>
        </div>
      </div>

      {tab === 'home' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
          <Card title="Brand">
            <Text label="School / brand name" value={data.brand_name} onChange={(v) => set('brand_name', v)} />
            <Text label="Tagline" value={data.tagline} onChange={(v) => set('tagline', v)} />
            <Text label="Board" value={data.board} onChange={(v) => set('board', v)} hint="CBSE, ICSE, IB…" />
            <div className="flex items-end gap-2">
              <div className="flex-1">
                <Text label="Logo URL" value={data.logo_url} onChange={(v) => set('logo_url', v)} />
              </div>
              <label className="inline-flex items-center gap-1 px-2 py-1.5 rounded-md border border-orange-200 text-[10px] font-semibold text-[#EE6330] cursor-pointer">
                {uploading ? <Loader2 className="w-3 h-3 animate-spin" /> : <Upload className="w-3 h-3" />} Upload
                <input type="file" accept="image/*" className="hidden" onChange={(e) => uploadLogo(e.target.files?.[0])} />
              </label>
            </div>
            {data.logo_url && (
              <img src={resolveMediaUrl(data.logo_url)} alt="logo" className="h-10 object-contain" />
            )}
          </Card>
          <Card title="Home hero">
            <Text label="Hero title" value={data.hero_title} onChange={(v) => set('hero_title', v)} placeholder={`Shaping Global Citizens at ${data.brand_name || 'your school'}`} />
            <Text label="Hero subtitle" value={data.hero_subtitle} onChange={(v) => set('hero_subtitle', v)} rows={3} placeholder={data.about_description || 'Shown under the hero headline'} />
            <Text label="Years of excellence" value={data.years_excellence} onChange={(v) => set('years_excellence', v)} />
          </Card>
        </div>
      )}

      {tab === 'about' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
          <Card title="About page">
            <Text label="About title" value={data.about_title} onChange={(v) => set('about_title', v)} />
            <Text label="About description" value={data.about_description} onChange={(v) => set('about_description', v)} rows={6} />
          </Card>
          <Card title="Principal & affiliation">
            <Text label="Principal's message" value={data.principal_message} onChange={(v) => set('principal_message', v)} rows={5} />
            <div className="grid grid-cols-2 gap-2">
              <Text label="Affiliation no." value={data.affiliation_no} onChange={(v) => set('affiliation_no', v)} />
              <Text label="School code" value={data.school_code} onChange={(v) => set('school_code', v)} />
            </div>
          </Card>
        </div>
      )}

      {tab === 'academics' && (
        <Card
          title={`Programs / academics (${data.programs.length})`}
          action={
            <button
              type="button"
              onClick={() => programs.add({ title: '', description: '' })}
              className="inline-flex items-center gap-1 px-2 py-1 rounded-md bg-[#EE6330] text-white text-[10px] font-bold"
            >
              <Plus className="w-3 h-3" /> Add
            </button>
          }
        >
          {data.programs.length === 0 && <p className="text-[11px] text-gray-400">No programs yet.</p>}
          <div className="space-y-1.5">
            {data.programs.map((p, idx) => (
              <RowShell
                key={idx}
                onUp={() => programs.move(idx, -1)}
                onDown={() => programs.move(idx, 1)}
                onDelete={() => programs.remove(idx)}
              >
                <Text label="Title" value={p.title} onChange={(v) => programs.patch(idx, { title: v })} />
                <Text label="Description" value={p.description} onChange={(v) => programs.patch(idx, { description: v })} rows={2} />
              </RowShell>
            ))}
          </div>
        </Card>
      )}

      {tab === 'admissions' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
          <Card title="Admissions">
            <div className="flex flex-wrap items-center gap-3">
              <button
                type="button"
                onClick={() => set('admissions_open', !data.admissions_open)}
                className={`px-2.5 py-1 rounded-md text-[10px] font-bold ${
                  data.admissions_open ? 'bg-emerald-600 text-white' : 'border border-gray-300 text-gray-500'
                }`}
              >
                {data.admissions_open ? 'Admissions OPEN' : 'Admissions CLOSED'}
              </button>
              <label className="inline-flex items-center gap-1.5 text-[10px] font-semibold text-gray-500">
                <input
                  type="checkbox"
                  checked={data.transport_available}
                  onChange={(e) => set('transport_available', e.target.checked)}
                  className="accent-[#EE6330]"
                />
                Transport available
              </label>
            </div>
            <Text label="Session" value={data.admission_session} onChange={(v) => set('admission_session', v)} />
            <Text label="Classes offered" value={data.classes_offered} onChange={(v) => set('classes_offered', v)} />
            <Text label="Admission fee note" value={data.admission_fee_note} onChange={(v) => set('admission_fee_note', v)} />
            <Text label="Admission notice" value={data.admission_notice} onChange={(v) => set('admission_notice', v)} rows={3} />
          </Card>
          <Card title="Transport note">
            <Text label="Transport note" value={data.transport_note} onChange={(v) => set('transport_note', v)} rows={3} />
          </Card>
        </div>
      )}

      {tab === 'gallery' && (
        <div className="space-y-3">
          <Card
            title={`Photos (${data.photos.length})`}
            action={
              <label className="inline-flex items-center gap-1 px-2 py-1 rounded-md bg-[#EE6330] text-white text-[10px] font-bold cursor-pointer">
                {uploading ? <Loader2 className="w-3 h-3 animate-spin" /> : <ImagePlus className="w-3 h-3" />} Upload
                <input ref={fileRef} type="file" accept="image/*" multiple className="hidden" onChange={(e) => uploadPhotos(e.target.files)} />
              </label>
            }
          >
            {data.photos.length === 0 && <p className="text-[11px] text-gray-400">No photos yet.</p>}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
              {data.photos.map((p, idx) => (
                <div key={idx} className="rounded-lg border border-gray-200 overflow-hidden">
                  <img src={resolveMediaUrl(p.url)} alt={p.caption || 'photo'} className="w-full h-20 object-cover" />
                  <div className="p-1.5 space-y-1">
                    <input
                      value={p.caption || ''}
                      onChange={(e) => photos.patch(idx, { caption: e.target.value })}
                      placeholder="Caption"
                      className="w-full px-1.5 py-1 text-[10px] border border-gray-200 rounded"
                    />
                    <div className="flex items-center justify-between">
                      <button type="button" onClick={() => photos.move(idx, -1)} className="text-gray-400 hover:text-gray-700">
                        <ArrowUp className="w-3 h-3" />
                      </button>
                      <button type="button" onClick={() => photos.move(idx, 1)} className="text-gray-400 hover:text-gray-700">
                        <ArrowDown className="w-3 h-3" />
                      </button>
                      <button type="button" onClick={() => photos.remove(idx)} className="text-red-400 hover:text-red-600">
                        <Trash2 className="w-3 h-3" />
                      </button>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </Card>

          <Card
            title={`Achievers & reviews (${data.gallery.length})`}
            action={
              <button
                type="button"
                onClick={() => gallery.add({ student_name: '', class_or_batch: '', achievement: '', category: '', quote: '', photo_url: '' })}
                className="inline-flex items-center gap-1 px-2 py-1 rounded-md bg-[#EE6330] text-white text-[10px] font-bold"
              >
                <Plus className="w-3 h-3" /> Add card
              </button>
            }
          >
            {data.gallery.length === 0 && <p className="text-[11px] text-gray-400">No achiever cards.</p>}
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-1.5">
              {data.gallery.map((g, idx) => (
                <RowShell
                  key={idx}
                  onUp={() => gallery.move(idx, -1)}
                  onDown={() => gallery.move(idx, 1)}
                  onDelete={() => gallery.remove(idx)}
                >
                  <div className="grid grid-cols-2 gap-1.5">
                    <Text label="Name" value={g.student_name} onChange={(v) => gallery.patch(idx, { student_name: v })} />
                    <Text label="Category" value={g.category} onChange={(v) => gallery.patch(idx, { category: v })} hint="Board Topper, Sports…" />
                  </div>
                  <div className="grid grid-cols-2 gap-1.5">
                    <Text label="Class / batch" value={g.class_or_batch} onChange={(v) => gallery.patch(idx, { class_or_batch: v })} />
                    <Text label="Achievement" value={g.achievement} onChange={(v) => gallery.patch(idx, { achievement: v })} />
                  </div>
                  <Text label="Quote / review" value={g.quote} onChange={(v) => gallery.patch(idx, { quote: v })} rows={2} />
                  <Text label="Photo URL" value={g.photo_url} onChange={(v) => gallery.patch(idx, { photo_url: v })} />
                </RowShell>
              ))}
            </div>
          </Card>

          <Card
            title={`Videos (${data.videos.length})`}
            action={
              <button
                type="button"
                onClick={() => videos.add({ url: '', title: '' })}
                className="inline-flex items-center gap-1 px-2 py-1 rounded-md bg-[#EE6330] text-white text-[10px] font-bold"
              >
                <Video className="w-3 h-3" /> Add video
              </button>
            }
          >
            {data.videos.length === 0 && <p className="text-[11px] text-gray-400">No videos yet — use YouTube / Facebook / Instagram links.</p>}
            <div className="space-y-1.5">
              {data.videos.map((v, idx) => (
                <RowShell key={idx} onUp={() => videos.move(idx, -1)} onDown={() => videos.move(idx, 1)} onDelete={() => videos.remove(idx)}>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                    <Text label="Video URL" value={v.url} onChange={(val) => videos.patch(idx, { url: val })} />
                    <Text label="Title" value={v.title} onChange={(val) => videos.patch(idx, { title: val })} />
                  </div>
                </RowShell>
              ))}
            </div>
          </Card>

          <Card
            title={`FAQs (${data.faqs.length})`}
            action={
              <button
                type="button"
                onClick={() => faqs.add({ question: '', answer: '' })}
                className="inline-flex items-center gap-1 px-2 py-1 rounded-md bg-[#EE6330] text-white text-[10px] font-bold"
              >
                <Plus className="w-3 h-3" /> Add FAQ
              </button>
            }
          >
            {data.faqs.length === 0 && <p className="text-[11px] text-gray-400">No FAQs.</p>}
            <div className="space-y-1.5">
              {data.faqs.map((f, idx) => (
                <RowShell key={idx} onUp={() => faqs.move(idx, -1)} onDown={() => faqs.move(idx, 1)} onDelete={() => faqs.remove(idx)}>
                  <Text label="Question" value={f.question} onChange={(v) => faqs.patch(idx, { question: v })} />
                  <Text label="Answer" value={f.answer} onChange={(v) => faqs.patch(idx, { answer: v })} rows={2} />
                </RowShell>
              ))}
            </div>
          </Card>
        </div>
      )}

      {tab === 'contact' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
          <Card title="Contact page">
            <div className="grid grid-cols-2 gap-2">
              <Text label="Phone" value={data.phone} onChange={(v) => set('phone', v)} />
              <Text label="WhatsApp" value={data.whatsapp} onChange={(v) => set('whatsapp', v)} />
            </div>
            <Text label="Email" value={data.email} onChange={(v) => set('email', v)} />
            <Text label="Address" value={data.address} onChange={(v) => set('address', v)} rows={2} />
            <div className="grid grid-cols-2 gap-2">
              <Text label="City" value={data.city} onChange={(v) => set('city', v)} />
              <Text label="School hours" value={data.school_hours} onChange={(v) => set('school_hours', v)} />
            </div>
            <Text label="Google Maps URL" value={data.google_maps_url} onChange={(v) => set('google_maps_url', v)} />
          </Card>
          <Card title="Footer social links">
            <div className="grid grid-cols-2 gap-2">
              {SOCIAL_KEYS.map((k) => (
                <Text
                  key={k}
                  label={k}
                  value={data.social?.[k] || ''}
                  onChange={(v) => set('social', { ...(data.social || {}), [k]: v })}
                />
              ))}
            </div>
            <p className="text-[9px] text-gray-400">
              These links, the address, phone and email power the footer on every theme.
            </p>
          </Card>
        </div>
      )}

      {tab === 'images' && (
        <Card title="Theme images (hero, classrooms, campus, banners)">
          <p className="text-[9px] text-gray-400">
            These photos replace the stock images on every theme. Leave empty to use the theme default.
          </p>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            {THEME_IMAGE_SLOTS.map((slot) => {
              const url = data.theme_images?.[slot.key] || '';
              return (
                <div key={slot.key} className="rounded-lg border border-gray-200 p-2 space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[10px] font-bold text-gray-700">{slot.label}</span>
                    <label className="inline-flex items-center gap-1 px-1.5 py-1 rounded-md border border-orange-200 text-[9px] font-semibold text-[#EE6330] cursor-pointer">
                      {uploading ? <Loader2 className="w-3 h-3 animate-spin" /> : <Upload className="w-3 h-3" />} Upload
                      <input
                        type="file"
                        accept="image/*"
                        className="hidden"
                        onChange={(e) => uploadThemeImage(slot.key, e.target.files?.[0])}
                      />
                    </label>
                  </div>
                  {url ? (
                    <img src={resolveMediaUrl(url)} alt={slot.label} className="w-full h-24 object-cover rounded" />
                  ) : (
                    <div className="w-full h-24 rounded bg-gray-100 flex items-center justify-center text-[9px] text-gray-400">
                      Theme default
                    </div>
                  )}
                  <div className="flex items-center gap-1">
                    <input
                      value={url}
                      placeholder="Image URL"
                      onChange={(e) => set('theme_images', { ...(data.theme_images || {}), [slot.key]: e.target.value })}
                      className="flex-1 px-2 py-1 text-[10px] border border-gray-200 rounded-md"
                    />
                    <button
                      type="button"
                      onClick={() => {
                        const next = { ...(data.theme_images || {}) };
                        delete next[slot.key];
                        set('theme_images', next);
                      }}
                      className="p-1 text-red-400 hover:text-red-600"
                      title="Reset to theme default"
                    >
                      <Trash2 className="w-3 h-3" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </Card>
      )}

      {tab === 'nav' && <AdminThemeContentPanel schoolId={schoolId} website={website} scope={scope} />}
    </div>
  );
}
