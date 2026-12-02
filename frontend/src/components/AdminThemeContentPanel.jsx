import React, { useEffect, useMemo, useState } from 'react';
import { ArrowDown, ArrowUp, Eye, EyeOff, GalleryHorizontal, Loader2, LayoutGrid, Save, Sparkles } from 'lucide-react';
import { toast } from 'sonner';
import { apiFetch } from '../api/client';
import { NAV_DEFAULTS, SECTION_LABELS, TEXT_CATALOG, labelDefaults, resolveTexts } from '../lib/themeControls';

const NAV_IDS = NAV_DEFAULTS.map((n) => n.id);

export default function AdminThemeContentPanel({ schoolId, website, onSaved, scope = 'admin' }) {
  const isClient = scope === 'client';
  const base = isClient ? '/website/me' : `/website/admin/clients/${schoolId}`;
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [draft, setDraft] = useState({
    sections: {},
    labels: {},
    texts: {},
    nav: NAV_DEFAULTS.map((n) => ({ ...n, visible: true })),
    gallery_mode: 'grid',
    hidden_gallery: [],
  });

  const gallery = useMemo(() => (Array.isArray(website?.gallery) ? website.gallery : []), [website]);

  useEffect(() => {
    let alive = true;
    if (!isClient && !schoolId) return undefined;
    setLoading(true);
    apiFetch(`${base}/theme-controls`)
      .then((res) => {
        if (!alive) return;
        const c = res.theme_controls || {};
        const navMap = new Map((c.nav || []).map((r) => [r.id, r]));
        setDraft({
          sections: c.sections || {},
          labels: { ...labelDefaults(), ...(c.labels || {}) },
          // Seed every field with the value actually served today (override or built-in default).
          texts: resolveTexts(c),
          nav: NAV_DEFAULTS.map((n) => ({
            id: n.id,
            label: navMap.get(n.id)?.label || n.label,
            visible: navMap.get(n.id)?.visible !== false,
          })),
          gallery_mode: c.gallery_mode === 'plain' ? 'plain' : 'grid',
          hidden_gallery: Array.isArray(c.hidden_gallery) ? c.hidden_gallery : [],
        });
      })
      .catch((err) => toast.error(err.message || 'Could not load content controls'))
      .finally(() => alive && setLoading(false));
    return () => {
      alive = false;
    };
  }, [schoolId, base, isClient]);

  const sectionOn = (key) => draft.sections[key] !== false;
  const toggleSection = (key) =>
    setDraft((d) => ({ ...d, sections: { ...d.sections, [key]: !(d.sections[key] !== false) } }));
  const setLabel = (key, val) => setDraft((d) => ({ ...d, labels: { ...d.labels, [key]: val } }));
  const setText = (key, val) => setDraft((d) => ({ ...d, texts: { ...d.texts, [key]: val } }));
  const toggleNav = (id) =>
    setDraft((d) => ({ ...d, nav: d.nav.map((r) => (r.id === id ? { ...r, visible: !r.visible } : r)) }));
  const setNavLabel = (id, val) =>
    setDraft((d) => ({ ...d, nav: d.nav.map((r) => (r.id === id ? { ...r, label: val } : r)) }));
  const moveNav = (idx, dir) =>
    setDraft((d) => {
      const next = [...d.nav];
      const target = idx + dir;
      if (target < 0 || target >= next.length) return d;
      [next[idx], next[target]] = [next[target], next[idx]];
      return { ...d, nav: next };
    });
  const toggleGalleryItem = (idx) =>
    setDraft((d) => ({
      ...d,
      hidden_gallery: d.hidden_gallery.includes(idx)
        ? d.hidden_gallery.filter((i) => i !== idx)
        : [...d.hidden_gallery, idx],
    }));

  async function save() {
    if (!schoolId) return;
    setSaving(true);
    try {
      const payload = {
        theme_controls: {
          sections: draft.sections,
          labels: draft.labels,
          texts: draft.texts,
          nav: draft.nav.map((r, i) => ({ id: r.id, label: r.label, visible: r.visible, order: i })),
          gallery_mode: draft.gallery_mode,
          hidden_gallery: draft.hidden_gallery,
        },
      };
      const res = await apiFetch(`${base}/theme-controls`, {
        method: 'PUT',
        body: JSON.stringify(payload),
      });
      toast.success(res.message || 'Theme content saved');
    } catch (err) {
      toast.error(err.message || 'Save failed');
    } finally {
      setSaving(false);
    }
  }

  if (loading) {
    return (
      <div className="py-10 text-center text-xs text-gray-400">
        <Loader2 className="w-4 h-4 mx-auto animate-spin mb-2" /> Loading theme content…
      </div>
    );
  }

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-orange-100 bg-[#FFFDF9] px-3 py-2">
        <div className="flex items-center gap-2">
          <Sparkles className="w-3.5 h-3.5 text-orange-500" />
          <span className="text-[11px] font-bold text-[#1D2B4F]">Theme Content Control</span>
          <span className="text-[10px] text-gray-500">Navbar · Sections · Gallery</span>
        </div>
        <button
          type="button"
          onClick={save}
          disabled={saving}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#1D2B4F] text-white text-[11px] font-bold disabled:opacity-50"
        >
          {saving ? <Loader2 className="w-3 h-3 animate-spin" /> : <Save className="w-3 h-3" />} Save
        </button>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
        {/* Navbar menu */}
        <section className="rounded-xl border border-gray-200 bg-white p-3 space-y-2">
          <h3 className="text-[11px] font-bold uppercase tracking-wide text-gray-500">Navbar menu</h3>
          <div className="space-y-1.5">
            {draft.nav.map((row, idx) => (
              <div key={row.id} className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => toggleNav(row.id)}
                  title={row.visible ? 'Hide link' : 'Show link'}
                  className={`w-6 h-6 rounded-md flex items-center justify-center border ${
                    row.visible ? 'border-emerald-200 bg-emerald-50 text-emerald-700' : 'border-gray-200 bg-gray-50 text-gray-400'
                  }`}
                >
                  {row.visible ? <Eye className="w-3 h-3" /> : <EyeOff className="w-3 h-3" />}
                </button>
                <span className="w-14 shrink-0 text-[10px] font-semibold text-gray-400 uppercase">{row.id}</span>
                <input
                  value={row.label}
                  onChange={(e) => setNavLabel(row.id, e.target.value)}
                  maxLength={24}
                  className="flex-1 min-w-0 px-2 py-1 text-[11px] border border-gray-200 rounded-md"
                  placeholder={NAV_DEFAULTS.find((n) => n.id === row.id)?.label}
                />
                <div className="flex flex-col">
                  <button type="button" onClick={() => moveNav(idx, -1)} className="text-gray-400 hover:text-gray-700" title="Up">
                    <ArrowUp className="w-3 h-3" />
                  </button>
                  <button type="button" onClick={() => moveNav(idx, 1)} className="text-gray-400 hover:text-gray-700" title="Down">
                    <ArrowDown className="w-3 h-3" />
                  </button>
                </div>
              </div>
            ))}
          </div>
          <p className="text-[10px] text-gray-400">Hidden links are removed from every theme's navbar and mobile menu.</p>
        </section>

        {/* Sections + gallery mode */}
        <section className="rounded-xl border border-gray-200 bg-white p-3 space-y-2">
          <h3 className="text-[11px] font-bold uppercase tracking-wide text-gray-500">Sections</h3>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
            {Object.entries(SECTION_LABELS).map(([key, label]) => (
              <button
                key={key}
                type="button"
                onClick={() => toggleSection(key)}
                className={`flex items-center justify-between gap-2 px-2 py-1.5 rounded-lg border text-left text-[11px] font-semibold ${
                  sectionOn(key) ? 'border-emerald-200 bg-emerald-50/60 text-emerald-900' : 'border-gray-200 bg-gray-50 text-gray-400'
                }`}
              >
                <span className="truncate">{label}</span>
                <span className={`w-7 h-4 rounded-full shrink-0 relative transition ${sectionOn(key) ? 'bg-emerald-500' : 'bg-gray-300'}`}>
                  <span
                    className={`absolute top-0.5 w-3 h-3 rounded-full bg-white transition-all ${
                      sectionOn(key) ? 'left-3.5' : 'left-0.5'
                    }`}
                  />
                </span>
              </button>
            ))}
          </div>

          <div className="pt-1 border-t border-gray-100">
            <h3 className="text-[11px] font-bold uppercase tracking-wide text-gray-500 mb-1.5">Gallery style</h3>
            <div className="flex gap-1.5">
              {[
                { id: 'grid', label: 'Theme grid', icon: LayoutGrid },
                { id: 'plain', label: 'Plain gallery', icon: GalleryHorizontal },
              ].map((m) => (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => setDraft((d) => ({ ...d, gallery_mode: m.id }))}
                  className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border text-[11px] font-semibold ${
                    draft.gallery_mode === m.id ? 'border-[#1D2B4F] bg-[#1D2B4F] text-white' : 'border-gray-200 text-gray-600'
                  }`}
                >
                  <m.icon className="w-3 h-3" /> {m.label}
                </button>
              ))}
            </div>
          </div>
        </section>

        {/* Every theme text */}
        <section className="rounded-xl border border-gray-200 bg-white p-3 space-y-3 lg:col-span-2">
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-[11px] font-bold uppercase tracking-wide text-gray-500">All website texts</h3>
            <span className="text-[10px] text-gray-400">Current value shown · edit &amp; save</span>
          </div>
          {TEXT_CATALOG.map((group) => (
            <div key={group.group} className="space-y-1.5">
              <p className="text-[10px] font-bold uppercase tracking-wide text-[#EE6330]">{group.group}</p>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                {group.fields.map((f) => (
                  <label key={f.key} className="block">
                    <span className="block text-[10px] text-gray-400 mb-0.5">{f.label}</span>
                    <input
                      value={(f.labelField ? draft.labels[f.key] : draft.texts[f.key]) || ''}
                      onChange={(e) =>
                        f.labelField ? setLabel(f.key, e.target.value) : setText(f.key, e.target.value)
                      }
                      placeholder={f.def || ''}
                      maxLength={300}
                      className="w-full px-2 py-1 text-[11px] border border-gray-200 rounded-md"
                    />
                  </label>
                ))}
              </div>
            </div>
          ))}
        </section>

        {/* Achievers / reviews */}
        <section className="rounded-xl border border-gray-200 bg-white p-3 space-y-2">
          <h3 className="text-[11px] font-bold uppercase tracking-wide text-gray-500">
            Achievers &amp; parent reviews ({gallery.length})
          </h3>
          {gallery.length === 0 ? (
            <p className="text-[11px] text-gray-400">No achiever cards yet. Add them via the AI builder or gallery editor.</p>
          ) : (
            <div className="max-h-52 overflow-y-auto space-y-1.5 pr-1">
              {gallery.map((g, idx) => {
                const hidden = draft.hidden_gallery.includes(idx);
                return (
                  <div
                    key={idx}
                    className={`flex items-center gap-2 px-2 py-1.5 rounded-lg border ${
                      hidden ? 'border-gray-200 bg-gray-50 opacity-60' : 'border-gray-200'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => toggleGalleryItem(idx)}
                      className={`w-6 h-6 rounded-md flex items-center justify-center border shrink-0 ${
                        hidden ? 'border-gray-200 text-gray-400' : 'border-emerald-200 bg-emerald-50 text-emerald-700'
                      }`}
                      title={hidden ? 'Show card' : 'Hide card'}
                    >
                      {hidden ? <EyeOff className="w-3 h-3" /> : <Eye className="w-3 h-3" />}
                    </button>
                    <div className="min-w-0 flex-1">
                      <p className="text-[11px] font-semibold text-[#1D2B4F] truncate">
                        {g.student_name || 'Achiever'} <span className="text-gray-400">· {g.category || '—'}</span>
                      </p>
                      <p className="text-[10px] text-gray-500 truncate">{g.quote || g.achievement || g.class_or_batch || '—'}</p>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
          <p className="text-[10px] text-gray-400">Hidden cards stay saved but do not render on any theme.</p>
        </section>
      </div>
    </div>
  );
}
