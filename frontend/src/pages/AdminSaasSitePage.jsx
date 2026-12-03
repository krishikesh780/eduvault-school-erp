import React, { useEffect, useState } from 'react';
import { Navigate } from 'react-router-dom';
import {
  ExternalLink,
  Globe,
  Home,
  Inbox,
  Layers,
  Mail,
  MessageCircleQuestion,
  MessageSquareQuote,
  MonitorPlay,
  Plus,
  RotateCcw,
  Save,
  Trash2,
} from 'lucide-react';
import { toast } from 'sonner';
import { apiFetch } from '../api/client';
import ThemeLivePreview from '../components/ThemeLivePreview';
import { useAuth } from '../context/AuthContext';
import { applyPlatformTheme } from '../lib/brandTheme';
import { refreshBrandName, setBrandName } from '../lib/brandName';
import { DEFAULT_SAAS_SITE_CONTENT, mergeSaasSiteContent } from '../lib/saasSiteDefaults';
import { CATEGORY_LABEL } from '../lib/siteCategories';

const TABS = [
  { id: 'home', label: 'Home', icon: Home },
  { id: 'features', label: 'Features', icon: Layers },
  { id: 'websites', label: 'Websites', icon: Globe },
  { id: 'live_demo', label: 'Schools', icon: MonitorPlay },
  { id: 'reviews', label: 'Reviews', icon: MessageSquareQuote },
  { id: 'faqs', label: 'FAQ', icon: MessageCircleQuestion },
  { id: 'contact', label: 'Contact', icon: Mail },
];

const LEAD_STATUSES = ['new', 'contacted', 'demo_done', 'closed'];

function Input({ label, value, onChange, placeholder = '' }) {
  return (
    <label className="block">
      <span className="text-xs font-semibold text-[#1D2B4F]">{label}</span>
      <input
        type="text"
        value={value ?? ''}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        className="mt-1 w-full px-3 py-2 rounded-xl border border-orange-200/80 bg-white text-sm text-[#1D2B4F] focus:outline-none focus:border-[#F59E0B]"
      />
    </label>
  );
}

function TextArea({ label, value, onChange, rows = 2 }) {
  return (
    <label className="block">
      <span className="text-xs font-semibold text-[#1D2B4F]">{label}</span>
      <textarea
        rows={rows}
        value={value ?? ''}
        onChange={(e) => onChange(e.target.value)}
        className="mt-1 w-full px-3 py-2 rounded-xl border border-orange-200/80 bg-white text-sm text-[#1D2B4F] focus:outline-none focus:border-[#F59E0B]"
      />
    </label>
  );
}

export default function AdminSaasSitePage() {
  const { school } = useAuth();
  const [activeTab, setActiveTab] = useState('home');
  const [content, setContent] = useState(() => mergeSaasSiteContent(DEFAULT_SAAS_SITE_CONTENT));
  const [leads, setLeads] = useState([]);
  const [updatedAt, setUpdatedAt] = useState('');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [liveSamples, setLiveSamples] = useState({ samples: [], portals: [] });

  useEffect(() => {
    if (school?.role !== 'super_admin') return;
    let alive = true;
    apiFetch('/public/website-samples')
      .then((res) => {
        if (alive && res) setLiveSamples(res);
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [school?.role]);

  useEffect(() => {
    if (school?.role !== 'super_admin') return;
    let alive = true;
    Promise.all([
      apiFetch('/website/admin/saas-site'),
      apiFetch('/website/admin/demo-requests'),
    ])
      .then(([siteRes, leadRes]) => {
        if (!alive) return;
        setContent(mergeSaasSiteContent(siteRes?.content));
        setUpdatedAt(siteRes?.updated_at || '');
        setLeads(leadRes?.items || []);
      })
      .catch((err) => toast.error(err.message || 'Failed to load website settings'))
      .finally(() => alive && setLoading(false));
    return () => {
      alive = false;
    };
  }, [school?.role]);

  if (school?.role !== 'super_admin') {
    return <Navigate to="/dashboard" replace />;
  }

  function setField(section, field, value) {
    setContent((prev) => ({
      ...prev,
      [section]: { ...prev[section], [field]: value },
    }));
  }

  function updateListItem(section, listKey, idx, patch) {
    setContent((prev) => {
      const list = [...(prev[section][listKey] || [])];
      list[idx] = typeof patch === 'object' && !Array.isArray(patch) ? { ...list[idx], ...patch } : patch;
      return { ...prev, [section]: { ...prev[section], [listKey]: list } };
    });
  }

  function addListItem(section, listKey, item) {
    setContent((prev) => ({
      ...prev,
      [section]: { ...prev[section], [listKey]: [...(prev[section][listKey] || []), item] },
    }));
  }

  function removeListItem(section, listKey, idx) {
    setContent((prev) => ({
      ...prev,
      [section]: {
        ...prev[section],
        [listKey]: (prev[section][listKey] || []).filter((_, i) => i !== idx),
      },
    }));
  }

  function moveListItem(section, listKey, idx, dir) {
    setContent((prev) => {
      const list = [...(prev[section][listKey] || [])];
      const target = idx + dir;
      if (target < 0 || target >= list.length) return prev;
      const [row] = list.splice(idx, 1);
      list.splice(target, 0, row);
      return { ...prev, [section]: { ...prev[section], [listKey]: list } };
    });
  }

  async function handleSave() {
    setSaving(true);
    try {
      const res = await apiFetch('/website/admin/saas-site', {
        method: 'PUT',
        body: JSON.stringify(content),
      });
      setContent(mergeSaasSiteContent(res.content));
      setUpdatedAt(res.updated_at || '');
      applyPlatformTheme(res.content?.brand?.theme);
      if (res.content?.brand?.name) setBrandName(res.content.brand.name);
      refreshBrandName();
      toast.success('Main SaaS website updated live! All dashboards now use this theme color.');
    } catch (err) {
      toast.error(err.message || 'Save failed');
    } finally {
      setSaving(false);
    }
  }

  async function handleReset() {
    if (!window.confirm('Reset all main SaaS website sections back to default content?')) return;
    setSaving(true);
    try {
      const res = await apiFetch('/website/admin/saas-site/reset', { method: 'POST' });
      setContent(mergeSaasSiteContent(res.content));
      setUpdatedAt(res.updated_at || '');
      applyPlatformTheme(res.content?.brand?.theme);
      if (res.content?.brand?.name) setBrandName(res.content.brand.name);
      refreshBrandName();
      toast.success('Website content reset to defaults');
    } catch (err) {
      toast.error(err.message || 'Reset failed');
    } finally {
      setSaving(false);
    }
  }

  async function handleLeadStatus(id, status) {
    try {
      await apiFetch(`/website/admin/demo-requests/${id}`, {
        method: 'PUT',
        body: JSON.stringify({ status }),
      });
      setLeads((prev) => prev.map((r) => (r.id === id ? { ...r, status } : r)));
      toast.success('Enquiry status updated');
    } catch (err) {
      toast.error(err.message || 'Update failed');
    }
  }

  async function handleLeadDelete(id) {
    try {
      await apiFetch(`/website/admin/demo-requests/${id}`, { method: 'DELETE' });
      setLeads((prev) => prev.filter((r) => r.id !== id));
      toast.success('Enquiry removed');
    } catch (err) {
      toast.error(err.message || 'Delete failed');
    }
  }

  return (
    <div className="p-6 max-w-6xl mx-auto space-y-6">
      {/* Header Bar */}
      <div className="flex flex-wrap items-center justify-between gap-4 bg-white border border-orange-100 rounded-2xl p-5 shadow-sm">
        <div>
          <h1 className="text-xl font-bold text-[#1D2B4F]">My Website</h1>
          <p className="text-xs text-gray-500 mt-0.5">
            Home · Features · Websites · Live Demo · Contact
            {updatedAt && ` · Saved ${new Date(updatedAt).toLocaleTimeString()}`}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <a
            href="/"
            target="_blank"
            rel="noreferrer"
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full border border-[#F59E0B] text-xs font-semibold text-[#D97706] hover:bg-[#FFF9F0] transition"
          >
            <ExternalLink className="w-3.5 h-3.5" />
            Live Site
          </a>
          <button
            type="button"
            onClick={handleReset}
            disabled={saving || loading}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full border border-orange-200 text-xs font-semibold text-[#1D2B4F] hover:bg-[#FFF7ED] disabled:opacity-50 transition"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            Reset
          </button>
          <button
            type="button"
            onClick={handleSave}
            disabled={saving || loading}
            className="inline-flex items-center gap-1.5 px-5 py-2 rounded-full bg-gradient-to-r from-[#F59E0B] to-[#EE6330] hover:opacity-95 text-white text-xs font-semibold shadow-sm disabled:opacity-50 transition"
          >
            <Save className="w-3.5 h-3.5" />
            {saving ? 'Saving...' : 'Save & Publish'}
          </button>
        </div>
      </div>

      {/* Section Tabs */}
      <div className="flex flex-wrap gap-2 bg-white border border-orange-100 rounded-2xl p-2 shadow-sm">
        {TABS.map(({ id, label, icon: Icon }) => (
          <button
            key={id}
            type="button"
            onClick={() => setActiveTab(id)}
            className={`inline-flex items-center gap-2 px-4 py-2 rounded-full text-xs font-semibold transition ${
              activeTab === id
                ? 'bg-gradient-to-r from-[#F59E0B] to-[#EE6330] text-white shadow-sm'
                : 'text-[#1D2B4F] hover:bg-[#FFF7ED] hover:text-[#EE6330]'
            }`}
          >
            <Icon className="w-4 h-4" />
            {label}
            {id === 'contact' && leads.length > 0 && (
              <span className="px-1.5 py-0.5 rounded-full bg-white text-[#EE6330] text-[10px] font-bold">
                {leads.length}
              </span>
            )}
          </button>
        ))}
      </div>

      {loading ? (
        <div className="bg-white border border-slate-200 rounded-2xl p-10 text-center text-sm text-slate-500">
          Loading website content...
        </div>
      ) : (
        <div className="space-y-6">
          {/* HOME TAB */}
          {activeTab === 'home' && (
            <>
              <div className="bg-white border border-orange-100 rounded-2xl p-5 space-y-4 shadow-sm">
                <h2 className="text-sm font-bold text-[#1D2B4F]">Brand &amp; Hero Content</h2>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                  <Input
                    label="Brand Name"
                    value={content.brand.name}
                    onChange={(v) => setField('brand', 'name', v)}
                  />
                  <Input
                    label="Header Tagline"
                    value={content.brand.powered_by}
                    onChange={(v) => setField('brand', 'powered_by', v)}
                  />
                  <Input
                    label="Footer Powered By"
                    value={content.brand.footer_powered_by}
                    onChange={(v) => setField('brand', 'footer_powered_by', v)}
                  />
                </div>

                <div className="rounded-xl border border-orange-100 bg-[#FFFDF9] p-3.5">
                  <div className="flex flex-wrap items-end gap-3">
                    <label className="block">
                      <span className="text-xs font-semibold text-[#1D2B4F]">Platform Theme Color</span>
                      <div className="mt-1 flex items-center gap-2">
                        <input
                          type="color"
                          value={/^#[0-9a-fA-F]{6}$/.test(content.brand.theme || '') ? content.brand.theme : '#EE6330'}
                          onChange={(e) => setField('brand', 'theme', e.target.value)}
                          className="w-11 h-9 rounded-lg border border-orange-200 bg-white cursor-pointer"
                        />
                        <input
                          type="text"
                          value={content.brand.theme || '#EE6330'}
                          onChange={(e) => setField('brand', 'theme', e.target.value)}
                          placeholder="#EE6330"
                          className="w-32 px-3 py-2 rounded-xl border border-orange-200/80 bg-white text-sm font-mono text-[#1D2B4F] focus:outline-none focus:border-[#F59E0B]"
                        />
                      </div>
                    </label>
                    <div className="flex flex-wrap gap-1.5 pb-1">
                      {['#EE6330', '#1E3A8A', '#0F5132', '#881337', '#312E81', '#0D2D52'].map((hex) => (
                        <button
                          key={hex}
                          type="button"
                          onClick={() => setField('brand', 'theme', hex)}
                          title={hex}
                          className={`w-7 h-7 rounded-full border-2 ${
                            (content.brand.theme || '').toLowerCase() === hex.toLowerCase()
                              ? 'border-[#1D2B4F]'
                              : 'border-white'
                          }`}
                          style={{ backgroundColor: hex }}
                        />
                      ))}
                    </div>
                  </div>
                  <p className="text-[11px] text-[#7A6A5A] mt-2">
                    This single color is applied to the Super Admin dashboard and every client school dashboard
                    (including the Try Demo portal). Save &amp; Publish to update all of them.
                  </p>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                  <Input
                    label="Headline Prefix"
                    value={content.home.headline_prefix}
                    onChange={(v) => setField('home', 'headline_prefix', v)}
                  />
                  <Input
                    label="Headline Highlight (Saffron)"
                    value={content.home.headline_highlight}
                    onChange={(v) => setField('home', 'headline_highlight', v)}
                  />
                  <Input
                    label="Headline Suffix"
                    value={content.home.headline_suffix}
                    onChange={(v) => setField('home', 'headline_suffix', v)}
                  />
                </div>
                <TextArea
                  label="Hero Subtitle"
                  value={content.home.subtitle}
                  onChange={(v) => setField('home', 'subtitle', v)}
                />
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <Input
                    label="Primary Button Text"
                    value={content.home.primary_cta}
                    onChange={(v) => setField('home', 'primary_cta', v)}
                  />
                  <Input
                    label="Secondary Button Text"
                    value={content.home.secondary_cta}
                    onChange={(v) => setField('home', 'secondary_cta', v)}
                  />
                </div>
              </div>

              {/* Hero Flow Pills */}
              <div className="bg-white border border-orange-100 rounded-2xl p-5 space-y-3 shadow-sm">
                <div className="flex items-center justify-between">
                  <h2 className="text-sm font-bold text-[#1D2B4F]">Hero Flow Pills</h2>
                  <button
                    type="button"
                    onClick={() => addListItem('home', 'flow_pills', '✨ New Module')}
                    className="inline-flex items-center gap-1 px-3 py-1.5 rounded-full bg-[#1D2B4F] hover:bg-[#EE6330] text-white text-xs font-semibold transition"
                  >
                    <Plus className="w-3.5 h-3.5" /> Add Pill
                  </button>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                  {(content.home.flow_pills || []).map((pill, i) => (
                    <div key={i} className="flex items-center gap-1.5">
                      <input
                        type="text"
                        value={pill}
                        onChange={(e) => updateListItem('home', 'flow_pills', i, e.target.value)}
                        className="flex-1 min-w-0 px-3 py-2 rounded-lg border border-slate-200 text-xs"
                      />
                      <button
                        type="button"
                        onClick={() => removeListItem('home', 'flow_pills', i)}
                        className="p-2 text-rose-500 hover:bg-rose-50 rounded-lg"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  ))}
                </div>
              </div>

              {/* Hero Campus KPIs */}
              <div className="bg-white border border-orange-100 rounded-2xl p-5 space-y-3 shadow-sm">
                <div className="flex items-center justify-between">
                  <h2 className="text-sm font-bold text-[#1D2B4F]">Hero &quot;Campus Today&quot; Metrics</h2>
                  <button
                    type="button"
                    onClick={() => addListItem('home', 'campus_kpis', { value: '100+', label: 'Metric' })}
                    className="inline-flex items-center gap-1 px-3 py-1.5 rounded-full bg-[#1D2B4F] hover:bg-[#EE6330] text-white text-xs font-semibold transition"
                  >
                    <Plus className="w-3.5 h-3.5" /> Add Metric
                  </button>
                </div>
                <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
                  {(content.home.campus_kpis || []).map((kpi, i) => (
                    <div key={i} className="flex items-center gap-2 p-2.5 rounded-xl bg-slate-50 border border-slate-200 min-w-0">
                      <input
                        type="text"
                        value={kpi.value}
                        onChange={(e) => updateListItem('home', 'campus_kpis', i, { value: e.target.value })}
                        placeholder="Value"
                        className="w-20 shrink-0 px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white text-xs font-semibold"
                      />
                      <input
                        type="text"
                        value={kpi.label}
                        onChange={(e) => updateListItem('home', 'campus_kpis', i, { label: e.target.value })}
                        placeholder="Label"
                        className="flex-1 min-w-0 px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white text-xs"
                      />
                      <button
                        type="button"
                        onClick={() => removeListItem('home', 'campus_kpis', i)}
                        className="p-1.5 shrink-0 text-rose-500 hover:bg-rose-50 rounded-lg"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  ))}
                </div>
              </div>

              {/* Campus Trust Strip */}
              <div className="bg-white border border-orange-100 rounded-2xl p-5 space-y-3 shadow-sm">
                <div className="flex items-center justify-between">
                  <h2 className="text-sm font-bold text-[#1D2B4F]">Campus Trust Strip</h2>
                  <button
                    type="button"
                    onClick={() => addListItem('home', 'trust_strip', { badge: 'CBSE', name: 'New Partner School' })}
                    className="inline-flex items-center gap-1 px-3 py-1.5 rounded-full bg-[#1D2B4F] hover:bg-[#EE6330] text-white text-xs font-semibold transition"
                  >
                    <Plus className="w-3.5 h-3.5" /> Add School
                  </button>
                </div>
                <div className="space-y-2.5">
                  {(content.home.trust_strip || []).map((item, i) => (
                    <div key={i} className="flex items-center gap-2 p-2.5 rounded-xl bg-slate-50 border border-slate-200">
                      <input
                        type="text"
                        value={item.badge}
                        onChange={(e) => updateListItem('home', 'trust_strip', i, { badge: e.target.value })}
                        placeholder="Board"
                        className="w-24 px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white text-xs font-bold"
                      />
                      <input
                        type="text"
                        value={item.name}
                        onChange={(e) => updateListItem('home', 'trust_strip', i, { name: e.target.value })}
                        placeholder="School Name"
                        className="flex-1 px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white text-xs"
                      />
                      <button
                        type="button"
                        onClick={() => removeListItem('home', 'trust_strip', i)}
                        className="p-1.5 text-rose-500 hover:bg-rose-50 rounded-lg"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            </>
          )}

          {/* FEATURES TAB */}
          {activeTab === 'features' && (
            <>
              <div className="bg-white border border-orange-100 rounded-2xl p-5 space-y-4 shadow-sm">
                <h2 className="text-sm font-bold text-[#1D2B4F]">Features Section Header</h2>
                <Input
                  label="Section Heading"
                  value={content.features.heading}
                  onChange={(v) => setField('features', 'heading', v)}
                />
                <TextArea
                  label="Section Subtitle"
                  value={content.features.subtitle}
                  onChange={(v) => setField('features', 'subtitle', v)}
                />
              </div>

              <div className="bg-white border border-orange-100 rounded-2xl p-5 space-y-3 shadow-sm">
                <div className="flex items-center justify-between">
                  <h2 className="text-sm font-bold text-[#1D2B4F]">Workflow Steps (Arrow Cards)</h2>
                  <button
                    type="button"
                    onClick={() =>
                      addListItem('features', 'steps', {
                        emoji: '⚡',
                        badge: 'STEP',
                        title: 'New Step',
                        desc: 'Short description',
                      })
                    }
                    className="inline-flex items-center gap-1 px-3 py-1.5 rounded-full bg-[#1D2B4F] hover:bg-[#EE6330] text-white text-xs font-semibold transition"
                  >
                    <Plus className="w-3.5 h-3.5" /> Add Step
                  </button>
                </div>
                <div className="space-y-3">
                  {(content.features.steps || []).map((step, i) => (
                    <div
                      key={i}
                      className="grid grid-cols-1 sm:grid-cols-12 gap-2 items-center p-3 rounded-xl bg-slate-50 border border-slate-200"
                    >
                      <input
                        type="text"
                        value={step.emoji}
                        onChange={(e) => updateListItem('features', 'steps', i, { emoji: e.target.value })}
                        placeholder="Emoji"
                        className="sm:col-span-1 px-2 py-1.5 rounded-lg border border-slate-200 bg-white text-xs text-center"
                      />
                      <input
                        type="text"
                        value={step.badge}
                        onChange={(e) => updateListItem('features', 'steps', i, { badge: e.target.value })}
                        placeholder="Badge"
                        className="sm:col-span-2 px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white text-xs font-semibold"
                      />
                      <input
                        type="text"
                        value={step.title}
                        onChange={(e) => updateListItem('features', 'steps', i, { title: e.target.value })}
                        placeholder="Title"
                        className="sm:col-span-3 px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white text-xs font-semibold"
                      />
                      <input
                        type="text"
                        value={step.desc}
                        onChange={(e) => updateListItem('features', 'steps', i, { desc: e.target.value })}
                        placeholder="Description"
                        className="sm:col-span-5 px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white text-xs"
                      />
                      <button
                        type="button"
                        onClick={() => removeListItem('features', 'steps', i)}
                        className="sm:col-span-1 p-1.5 text-rose-500 hover:bg-rose-50 rounded-lg justify-self-end"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  ))}
                </div>
              </div>

              <div className="bg-white border border-orange-100 rounded-2xl p-5 space-y-3 shadow-sm">
                <div className="flex items-center justify-between">
                  <h2 className="text-sm font-bold text-[#1D2B4F]">Campus Visual Cards</h2>
                  <button
                    type="button"
                    onClick={() =>
                      addListItem('features', 'campus_cards', {
                        image: '/images/campus-life.jpg',
                        emoji: '🏫',
                        title: 'New Highlight',
                        tag: 'Live Module',
                      })
                    }
                    className="inline-flex items-center gap-1 px-3 py-1.5 rounded-full bg-[#1D2B4F] hover:bg-[#EE6330] text-white text-xs font-semibold transition"
                  >
                    <Plus className="w-3.5 h-3.5" /> Add Card
                  </button>
                </div>
                <div className="space-y-3">
                  {(content.features.campus_cards || []).map((card, i) => (
                    <div
                      key={i}
                      className="grid grid-cols-1 sm:grid-cols-12 gap-2 items-center p-3 rounded-xl bg-slate-50 border border-slate-200"
                    >
                      <input
                        type="text"
                        value={card.emoji}
                        onChange={(e) => updateListItem('features', 'campus_cards', i, { emoji: e.target.value })}
                        placeholder="Emoji"
                        className="sm:col-span-1 px-2 py-1.5 rounded-lg border border-slate-200 bg-white text-xs text-center"
                      />
                      <input
                        type="text"
                        value={card.title}
                        onChange={(e) => updateListItem('features', 'campus_cards', i, { title: e.target.value })}
                        placeholder="Card Title"
                        className="sm:col-span-3 px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white text-xs font-semibold"
                      />
                      <input
                        type="text"
                        value={card.tag}
                        onChange={(e) => updateListItem('features', 'campus_cards', i, { tag: e.target.value })}
                        placeholder="Badge Tag"
                        className="sm:col-span-3 px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white text-xs"
                      />
                      <input
                        type="text"
                        value={card.image}
                        onChange={(e) => updateListItem('features', 'campus_cards', i, { image: e.target.value })}
                        placeholder="/images/..."
                        className="sm:col-span-4 px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white text-xs font-mono"
                      />
                      <button
                        type="button"
                        onClick={() => removeListItem('features', 'campus_cards', i)}
                        className="sm:col-span-1 p-1.5 text-rose-500 hover:bg-rose-50 rounded-lg justify-self-end"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            </>
          )}

          {/* WEBSITES TAB */}
          {activeTab === 'websites' && (
            <>
              <div className="bg-white border border-orange-100 rounded-2xl p-5 space-y-4 shadow-sm">
                <h2 className="text-sm font-bold text-[#1D2B4F]">Websites Showcase Header</h2>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                  <Input
                    label="Eyebrow Label"
                    value={content.websites.eyebrow}
                    onChange={(v) => setField('websites', 'eyebrow', v)}
                  />
                  <Input
                    label="Section Heading"
                    value={content.websites.heading}
                    onChange={(v) => setField('websites', 'heading', v)}
                  />
                  <Input
                    label="CTA Button Label"
                    value={content.websites.cta_label}
                    onChange={(v) => setField('websites', 'cta_label', v)}
                  />
                </div>
              </div>

              <div className="bg-white border border-orange-100 rounded-2xl p-5 space-y-3 shadow-sm">
                <div className="flex items-center justify-between">
                  <div>
                    <h2 className="text-sm font-bold text-[#1D2B4F]">Website Sample Templates</h2>
                    <p className="text-[11px] text-gray-500">
                      Auto-synced — same API as the client dashboard “Sample Website &amp; Color”.
                    </p>
                  </div>
                  <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-700">
                    LIVE
                  </span>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                  {(liveSamples.samples || []).map((tpl, i) => (
                    <div
                      key={tpl.id || i}
                      className="rounded-xl border border-slate-200 bg-slate-50 overflow-hidden"
                    >
                      <div className="aspect-[16/9] bg-slate-200 overflow-hidden">
                        {liveSamples.preview_slug ? (
                          <ThemeLivePreview
                            src={`/school/${liveSamples.preview_slug}?preview_theme=${encodeURIComponent(tpl.id)}`}
                            title={`${tpl.label || 'Theme'} live preview`}
                            height={520}
                          />
                        ) : (
                          <img src={tpl.image} alt={tpl.label} className="w-full h-full object-cover object-top" />
                        )}
                      </div>
                      <div className="p-2.5 space-y-1">
                        <div className="flex items-center gap-1.5">
                          <span
                            className="w-2.5 h-2.5 rounded-full ring-1 ring-white shadow"
                            style={{ backgroundColor: tpl.swatch }}
                          />
                          <span className="text-xs font-bold text-[#1D2B4F]">
                            {tpl.label || `Sample ${i + 1}`}
                          </span>
                        </div>
                        <div className="text-[10px] text-gray-500">{tpl.tag}</div>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </>
          )}

          {/* LIVE DEMO TAB */}
          {activeTab === 'live_demo' && (
            <>
              <div className="bg-white border border-orange-100 rounded-2xl p-5 space-y-4 shadow-sm">
                <h2 className="text-sm font-bold text-[#1D2B4F]">Related Schools Section Header</h2>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                  <Input
                    label="Eyebrow Label"
                    value={content.live_demo.eyebrow}
                    onChange={(v) => setField('live_demo', 'eyebrow', v)}
                  />
                  <Input
                    label="Section Heading"
                    value={content.live_demo.heading}
                    onChange={(v) => setField('live_demo', 'heading', v)}
                  />
                  <Input
                    label="Login Link Text"
                    value={content.live_demo.login_link_label}
                    onChange={(v) => setField('live_demo', 'login_link_label', v)}
                  />
                </div>
              </div>

              <div className="bg-white border border-orange-100 rounded-2xl p-5 space-y-3 shadow-sm">
                <div className="flex items-center justify-between">
                  <div>
                    <h2 className="text-sm font-bold text-[#1D2B4F]">Related Client Schools</h2>
                    <p className="text-[11px] text-gray-500">
                      Auto-generated from live client schools — no fixed names, same API as the landing page.
                    </p>
                  </div>
                  <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-700">
                    LIVE
                  </span>
                </div>
                {(liveSamples.schools || []).length === 0 ? (
                  <div className="p-6 text-center text-xs text-gray-500">
                    No active client school yet — this list fills automatically.
                  </div>
                ) : (
                  <div className="space-y-2">
                    {(liveSamples.schools || []).map((sch, i) => (
                      <div
                        key={`${sch.id}-${i}`}
                        className="flex flex-wrap items-center gap-2 p-2.5 rounded-xl bg-slate-50 border border-slate-200"
                      >
                        <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-white border border-slate-200 text-[#EE6330]">
                          {sch.board} · {sch.city}
                        </span>
                        <span className="text-xs font-semibold text-[#1D2B4F] flex-1 min-w-[140px]">
                          {sch.name}
                        </span>
                        <span className="text-[10px] text-gray-500">{sch.students} students</span>
                        <span
                          className={`text-[9px] font-bold px-2 py-0.5 rounded-full ${
                            sch.is_published
                              ? 'bg-emerald-100 text-emerald-700'
                              : 'bg-gray-200 text-gray-600'
                          }`}
                        >
                          {sch.is_published ? 'SITE LIVE' : 'SITE SOON'}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </>
          )}

          {/* REVIEWS / TESTIMONIALS TAB */}
          {activeTab === 'reviews' && (
            <>
              <div className="bg-white border border-orange-100 rounded-2xl p-5 space-y-4 shadow-sm">
                <h2 className="text-sm font-bold text-[#1D2B4F]">Client Reviews Header</h2>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <Input
                    label="Eyebrow Label"
                    value={content.testimonials.eyebrow}
                    onChange={(v) => setField('testimonials', 'eyebrow', v)}
                  />
                  <Input
                    label="Section Heading"
                    value={content.testimonials.heading}
                    onChange={(v) => setField('testimonials', 'heading', v)}
                  />
                </div>
                <TextArea
                  label="Subtitle"
                  value={content.testimonials.subtitle}
                  onChange={(v) => setField('testimonials', 'subtitle', v)}
                />
              </div>

              <div className="bg-white border border-orange-100 rounded-2xl p-5 space-y-3 shadow-sm">
                <div className="flex items-center justify-between">
                  <h2 className="text-sm font-bold text-[#1D2B4F]">
                    Reviews ({content.testimonials.items?.length || 0})
                  </h2>
                  <button
                    type="button"
                    onClick={() =>
                      addListItem('testimonials', 'items', {
                        name: 'School Leader',
                        role: 'Principal',
                        meta: 'CBSE School · City',
                        rating: 5,
                        quote: 'Write the client review here…',
                      })
                    }
                    className="inline-flex items-center gap-1 px-3 py-1.5 rounded-full bg-[#1D2B4F] hover:bg-[#EE6330] text-white text-xs font-semibold transition"
                  >
                    <Plus className="w-3.5 h-3.5" /> Add Review
                  </button>
                </div>
                <div className="space-y-3">
                  {(content.testimonials.items || []).map((rev, i) => (
                    <div
                      key={i}
                      className="grid grid-cols-1 sm:grid-cols-12 gap-2 p-3 rounded-xl bg-slate-50 border border-slate-200"
                    >
                      <input
                        type="text"
                        value={rev.name}
                        onChange={(e) => updateListItem('testimonials', 'items', i, { name: e.target.value })}
                        placeholder="Reviewer Name"
                        className="sm:col-span-3 px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white text-xs font-semibold"
                      />
                      <input
                        type="text"
                        value={rev.role}
                        onChange={(e) => updateListItem('testimonials', 'items', i, { role: e.target.value })}
                        placeholder="Designation"
                        className="sm:col-span-2 px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white text-xs"
                      />
                      <input
                        type="text"
                        value={rev.meta}
                        onChange={(e) => updateListItem('testimonials', 'items', i, { meta: e.target.value })}
                        placeholder="Board · City"
                        className="sm:col-span-2 px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white text-xs"
                      />
                      <select
                        value={rev.rating || 5}
                        onChange={(e) =>
                          updateListItem('testimonials', 'items', i, { rating: Number(e.target.value) })
                        }
                        className="sm:col-span-1 px-2 py-1.5 rounded-lg border border-slate-200 bg-white text-xs"
                      >
                        {[5, 4, 3, 2, 1].map((n) => (
                          <option key={n} value={n}>
                            {n}★
                          </option>
                        ))}
                      </select>
                      <textarea
                        rows={2}
                        value={rev.quote}
                        onChange={(e) => updateListItem('testimonials', 'items', i, { quote: e.target.value })}
                        placeholder="Review text"
                        className="sm:col-span-3 px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white text-xs"
                      />
                      <button
                        type="button"
                        onClick={() => removeListItem('testimonials', 'items', i)}
                        className="sm:col-span-1 p-1.5 text-rose-500 hover:bg-rose-50 rounded-lg justify-self-end"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            </>
          )}

          {/* FAQ TAB */}
          {activeTab === 'faqs' && (
            <>
              <div className="bg-white border border-orange-100 rounded-2xl p-5 space-y-4 shadow-sm">
                <h2 className="text-sm font-bold text-[#1D2B4F]">FAQ Section Header</h2>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <Input
                    label="Eyebrow Label"
                    value={content.faqs.eyebrow}
                    onChange={(v) => setField('faqs', 'eyebrow', v)}
                  />
                  <Input
                    label="Section Heading"
                    value={content.faqs.heading}
                    onChange={(v) => setField('faqs', 'heading', v)}
                  />
                </div>
                <TextArea
                  label="Subtitle"
                  value={content.faqs.subtitle}
                  onChange={(v) => setField('faqs', 'subtitle', v)}
                />
              </div>

              <div className="bg-white border border-orange-100 rounded-2xl p-5 space-y-3 shadow-sm">
                <div className="flex items-center justify-between">
                  <div>
                    <h2 className="text-sm font-bold text-[#1D2B4F]">
                      Questions ({content.faqs.items?.length || 0})
                    </h2>
                    <p className="text-[11px] text-gray-500">
                      Shown on the main SaaS website FAQ section, in this order.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() =>
                      addListItem('faqs', 'items', {
                        question: 'New question?',
                        answer: 'Write the answer here…',
                      })
                    }
                    className="inline-flex items-center gap-1 px-3 py-1.5 rounded-full bg-[#1D2B4F] hover:bg-[#EE6330] text-white text-xs font-semibold transition"
                  >
                    <Plus className="w-3.5 h-3.5" /> Add FAQ
                  </button>
                </div>
                <div className="space-y-3">
                  {(content.faqs.items || []).map((faq, i) => (
                    <div
                      key={i}
                      className="grid grid-cols-1 sm:grid-cols-12 gap-2 p-3 rounded-xl bg-slate-50 border border-slate-200"
                    >
                      <input
                        type="text"
                        value={faq.question}
                        onChange={(e) => updateListItem('faqs', 'items', i, { question: e.target.value })}
                        placeholder="Question"
                        className="sm:col-span-5 px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white text-xs font-semibold text-[#1D2B4F]"
                      />
                      <textarea
                        rows={2}
                        value={faq.answer}
                        onChange={(e) => updateListItem('faqs', 'items', i, { answer: e.target.value })}
                        placeholder="Answer"
                        className="sm:col-span-5 px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white text-xs"
                      />
                      <div className="sm:col-span-2 flex items-center justify-end gap-1">
                        <button
                          type="button"
                          disabled={i === 0}
                          onClick={() => moveListItem('faqs', 'items', i, -1)}
                          className="p-1.5 text-slate-500 hover:bg-slate-200 rounded-lg disabled:opacity-30"
                        >
                          ↑
                        </button>
                        <button
                          type="button"
                          disabled={i === (content.faqs.items?.length || 0) - 1}
                          onClick={() => moveListItem('faqs', 'items', i, 1)}
                          className="p-1.5 text-slate-500 hover:bg-slate-200 rounded-lg disabled:opacity-30"
                        >
                          ↓
                        </button>
                        <button
                          type="button"
                          onClick={() => removeListItem('faqs', 'items', i)}
                          className="p-1.5 text-rose-500 hover:bg-rose-50 rounded-lg"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </>
          )}

          {/* CONTACT & DEMO LEADS TAB */}
          {activeTab === 'contact' && (
            <>
              <div className="bg-white border border-orange-100 rounded-2xl p-5 space-y-4 shadow-sm">
                <h2 className="text-sm font-bold text-[#1D2B4F]">Contact, Footer &amp; Demo Modal Details</h2>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <Input
                    label="Phone Number"
                    value={content.contact.phone}
                    onChange={(v) => setField('contact', 'phone', v)}
                  />
                  <Input
                    label="Office Address"
                    value={content.contact.address}
                    onChange={(v) => setField('contact', 'address', v)}
                  />
                  <Input
                    label="Contact Section Eyebrow"
                    value={content.contact.eyebrow}
                    onChange={(v) => setField('contact', 'eyebrow', v)}
                  />
                  <Input
                    label="Contact Section Heading"
                    value={content.contact.heading}
                    onChange={(v) => setField('contact', 'heading', v)}
                  />
                  <Input
                    label="Inline Form Title"
                    value={content.contact.form_title}
                    onChange={(v) => setField('contact', 'form_title', v)}
                  />
                  <Input
                    label="Footer Copyright Text"
                    value={content.contact.copyright_text}
                    onChange={(v) => setField('contact', 'copyright_text', v)}
                  />
                  <Input
                    label="Demo Modal Heading"
                    value={content.contact.modal_heading}
                    onChange={(v) => setField('contact', 'modal_heading', v)}
                  />
                  <Input
                    label="Demo Modal Highlight"
                    value={content.contact.modal_highlight}
                    onChange={(v) => setField('contact', 'modal_highlight', v)}
                  />
                  <Input
                    label="Demo Modal Side Title"
                    value={content.contact.modal_side_title}
                    onChange={(v) => setField('contact', 'modal_side_title', v)}
                  />
                </div>
                <TextArea
                  label="Demo Modal Side Description"
                  value={content.contact.modal_side_desc}
                  onChange={(v) => setField('contact', 'modal_side_desc', v)}
                />
              </div>

              <div className="bg-white border border-orange-100 rounded-2xl p-5 space-y-3 shadow-sm">
                <div className="flex items-center justify-between">
                  <h2 className="text-sm font-bold text-[#1D2B4F]">Contact Emails (Displayed in Contact &amp; Footer)</h2>
                  <button
                    type="button"
                    onClick={() => addListItem('contact', 'emails', 'hello@selectionaim.com')}
                    className="inline-flex items-center gap-1 px-3 py-1.5 rounded-full bg-[#1D2B4F] hover:bg-[#EE6330] text-white text-xs font-semibold transition"
                  >
                    <Plus className="w-3.5 h-3.5" /> Add Email
                  </button>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  {(content.contact.emails || []).map((email, i) => (
                    <div key={i} className="flex items-center gap-1.5">
                      <input
                        type="email"
                        value={email}
                        onChange={(e) => updateListItem('contact', 'emails', i, e.target.value)}
                        className="flex-1 px-3 py-2 rounded-lg border border-slate-200 text-xs"
                      />
                      <button
                        type="button"
                        onClick={() => removeListItem('contact', 'emails', i)}
                        className="p-2 text-rose-500 hover:bg-rose-50 rounded-lg"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  ))}
                </div>
              </div>

              {/* Received Demo Requests */}
              <div className="bg-white border border-orange-100 rounded-2xl p-5 space-y-3 shadow-sm">
                <div className="flex items-center justify-between">
                  <h2 className="text-sm font-bold text-[#1D2B4F] flex items-center gap-2">
                    <Inbox className="w-4 h-4 text-brand-600" />
                    Website Demo Enquiries ({leads.length})
                  </h2>
                </div>
                {leads.length === 0 ? (
                  <p className="text-xs text-slate-500 py-4 text-center">
                    No demo enquiries submitted yet from the main website.
                  </p>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-xs text-left">
                      <thead className="bg-slate-50 text-slate-600 uppercase text-[10px]">
                        <tr>
                          <th className="px-3 py-2">Name</th>
                          <th className="px-3 py-2">Business</th>
                          <th className="px-3 py-2">Contact</th>
                          <th className="px-3 py-2">Status</th>
                          <th className="px-3 py-2 text-right">Action</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {leads.map((lead) => (
                          <tr key={lead.id}>
                            <td className="px-3 py-2.5 font-semibold text-slate-900">{lead.name}</td>
                            <td className="px-3 py-2.5 text-slate-700">
                              <div className="font-semibold">{lead.school_name || '—'}</div>
                              {lead.category && (
                                <div className="text-[11px] text-slate-400">
                                  {CATEGORY_LABEL[lead.category] || lead.category}
                                  {lead.country ? ` · ${lead.country}` : ''}
                                </div>
                              )}
                            </td>
                            <td className="px-3 py-2.5 text-slate-600">
                              <div>{lead.phone}</div>
                              {lead.email && <div className="text-[11px] text-slate-400">{lead.email}</div>}
                            </td>
                            <td className="px-3 py-2.5">
                              <select
                                value={lead.status}
                                onChange={(e) => handleLeadStatus(lead.id, e.target.value)}
                                className="px-2 py-1 rounded-lg border border-slate-200 bg-white text-xs font-semibold"
                              >
                                {LEAD_STATUSES.map((st) => (
                                  <option key={st} value={st}>
                                    {st.replace('_', ' ')}
                                  </option>
                                ))}
                              </select>
                            </td>
                            <td className="px-3 py-2.5 text-right">
                              <button
                                type="button"
                                onClick={() => handleLeadDelete(lead.id)}
                                className="p-1.5 text-rose-500 hover:bg-rose-50 rounded-lg"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            </>
          )}
        </div>
      )}
    </div>
  );
}
