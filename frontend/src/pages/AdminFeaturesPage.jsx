import React, { useEffect, useMemo, useState } from 'react';
import {
  Blocks,
  Check,
  ChevronRight,
  Copy,
  GripVertical,
  LayoutGrid,
  Loader2,
  Lock,
  Plus,
  RefreshCw,
  Save,
  Search,
  Settings2,
  Share2,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import { toast } from 'sonner';
import { Link } from 'react-router-dom';
import { apiFetch } from '../api/client';
import { useAuth } from '../context/AuthContext';
import { SkeletonList } from '../components/ui/Loading';

const ICON_OPTIONS = [
  'LayoutDashboard',
  'ClipboardList',
  'Users',
  'CheckSquare',
  'IndianRupee',
  'BellRing',
  'Globe',
  'BookOpen',
  'Calendar',
  'GraduationCap',
  'MessageSquare',
  'BarChart3',
  'Settings',
  'FileText',
  'LayoutGrid',
  'Sparkles',
];

const PERM_OPTIONS = [
  { value: '', label: 'Everyone in school' },
  { value: 'manage_students', label: 'Students permission' },
  { value: 'manage_fees', label: 'Fees permission' },
  { value: 'manage_attendance', label: 'Attendance permission' },
  { value: 'manage_website', label: 'Website permission' },
  { value: 'manage_notices', label: 'Notice Board permission' },
  { value: 'manage_inquiries', label: 'Enquiries permission' },
  { value: 'manage_materials', label: 'Materials permission' },
  { value: 'manage_diary', label: 'Diary permission' },
  { value: 'manage_staff', label: 'Staff permission' },
];

const EMPTY_FORM = {
  module_key: '',
  label: '',
  group_label: 'Campus',
  icon: 'LayoutGrid',
  path: '',
  permission: '',
  description: '',
  is_active: true,
  default_enabled: true,
  sort_order: 100,
};

const AI_THEME_OPTIONS = [
  { id: 'royal', label: 'Royal Oxford', hex: '#1e3a8a', hint: 'Navy & gold' },
  { id: 'emerald', label: 'Emerald Cambridge', hex: '#0f5132', hint: 'Forest & cream' },
  { id: 'crimson', label: 'Crimson Harvard', hex: '#881337', hint: 'Burgundy & ivory' },
  { id: 'indigo', label: 'Indigo STEM', hex: '#312e81', hint: 'Slate indigo' },
];

const EMPTY_AI_CONFIG = {
  ai_lock: false,
  ai_daily_limit: '',
  lock_after_publish: true,
  themes: AI_THEME_OPTIONS.map((t) => t.id),
};

export default function AdminFeaturesPage({ embedded = false }) {
  const { school, hasPermission } = useAuth();
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [tab, setTab] = useState('modules'); // modules | schools
  const [search, setSearch] = useState('');
  const [editing, setEditing] = useState(null); // module object | 'new'
  const [form, setForm] = useState(EMPTY_FORM);
  const [saving, setSaving] = useState(false);
  const [target, setTarget] = useState(null); // school row
  const [draft, setDraft] = useState([]);
  const [savingSchool, setSavingSchool] = useState(false);
  const [assigning, setAssigning] = useState(null); // module being assigned
  const [assignForm, setAssignForm] = useState({ scope: 'all', school_ids: [], enabled: true, set_default: false });
  const [assignSaving, setAssignSaving] = useState(false);
  const [quickBusy, setQuickBusy] = useState(null);
  const [dragId, setDragId] = useState(null);
  const [dropId, setDropId] = useState(null);
  const [reordering, setReordering] = useState(false);
  const [cfgModule, setCfgModule] = useState(null);
  const [cfgDraft, setCfgDraft] = useState(EMPTY_AI_CONFIG);
  const [cfgSaving, setCfgSaving] = useState(false);
  const [themeOptions, setThemeOptions] = useState(AI_THEME_OPTIONS);

  useEffect(() => {
    apiFetch('/website/admin/themes')
      .then((res) => {
        const live = (res?.themes || [])
          .filter((t) => t.is_active)
          .map((t) => ({ id: t.key, label: t.label, hex: t.swatch, hint: t.tag || t.layout }));
        if (live.length) setThemeOptions(live);
      })
      .catch(() => {});
  }, []);

  function openConfig(mod) {
    setCfgModule(mod);
    const c = mod.config || {};
    setCfgDraft({
      ai_lock: Boolean(c.ai_lock),
      ai_daily_limit: c.ai_daily_limit ?? '',
      lock_after_publish: c.lock_after_publish !== false,
      themes:
        Array.isArray(c.themes) && c.themes.length
          ? c.themes
          : themeOptions.map((t) => t.id),
    });
  }

  function toggleCfgTheme(id) {
    setCfgDraft((prev) => {
      const has = prev.themes.includes(id);
      const next = has ? prev.themes.filter((t) => t !== id) : [...prev.themes, id];
      return { ...prev, themes: next.length ? next : prev.themes };
    });
  }

  async function saveConfig() {
    if (!cfgModule) return;
    if (!cfgDraft.themes.length) {
      toast.error('Keep at least one theme enabled');
      return;
    }
    setCfgSaving(true);
    try {
      const payload = {
        label: cfgModule.label,
        config: {
          ai_lock: Boolean(cfgDraft.ai_lock),
          ai_daily_limit:
            cfgDraft.ai_daily_limit === '' ? null : Number(cfgDraft.ai_daily_limit) || null,
          lock_after_publish: Boolean(cfgDraft.lock_after_publish),
          themes: cfgDraft.themes,
        },
      };
      const res = await apiFetch(`/features/admin/modules/${cfgModule.id}`, {
        method: 'PUT',
        body: JSON.stringify(payload),
      });
      toast.success(res.message || 'AI Website Builder controls saved');
      setCfgModule(null);
      load();
    } catch (err) {
      toast.error(err.message || 'Could not save AI controls');
    } finally {
      setCfgSaving(false);
    }
  }

  async function load() {
    setLoading(true);
    try {
      const res = await apiFetch('/features/admin/overview');
      setData(res);
    } catch (err) {
      toast.error(err.message || 'Could not load feature control');
    } finally {
      setLoading(false);
    }
  }

  // One-checkbox bulk control: tick to give this module to every client.
  async function bulkAllClients(mod, checked) {
    setQuickBusy(`${mod.id}:all`);
    try {
      await apiFetch(`/features/admin/modules/${mod.id}/assign`, {
        method: 'POST',
        body: JSON.stringify({ scope: 'all', school_ids: [], enabled: checked, set_default: false }),
      });
      toast.success(`${mod.label} ${checked ? 'enabled' : 'disabled'} for all clients`);
      await load();
    } catch (err) {
      toast.error(err.message || 'Could not update all clients');
    } finally {
      setQuickBusy(null);
    }
  }

  // Checkbox that decides what a brand-new client gets by default.
  async function setNewClientDefault(mod, checked) {
    setQuickBusy(`${mod.id}:new`);
    try {
      await apiFetch(`/features/admin/modules/${mod.id}`, {
        method: 'PUT',
        body: JSON.stringify({ default_enabled: checked }),
      });
      toast.success(`New clients ${checked ? 'will get' : 'will NOT get'} ${mod.label}`);
      await load();
    } catch (err) {
      toast.error(err.message || 'Could not update default');
    } finally {
      setQuickBusy(null);
    }
  }

  useEffect(() => {
    load();
  }, []);

  const modules = data?.modules || [];
  const schools = data?.schools || [];
  const stats = data?.stats || {};

  const filteredModules = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return modules;
    return modules.filter(
      (m) =>
        m.label.toLowerCase().includes(q) ||
        m.module_key.includes(q) ||
        (m.group_label || '').toLowerCase().includes(q)
    );
  }, [modules, search]);

  const filteredSchools = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return schools;
    return schools.filter(
      (s) => s.school_name.toLowerCase().includes(q) || (s.city || '').toLowerCase().includes(q)
    );
  }, [schools, search]);

  function openNew() {
    setEditing('new');
    const nextOrder = modules.length ? Math.max(...modules.map((m) => m.sort_order)) + 10 : 10;
    setForm({ ...EMPTY_FORM, sort_order: nextOrder });
  }

  function openEdit(mod) {
    setEditing(mod);
    setForm({
      module_key: mod.module_key,
      label: mod.label,
      group_label: mod.group_label,
      icon: mod.icon,
      path: mod.path,
      permission: mod.permission,
      description: mod.description,
      is_active: mod.is_active,
      default_enabled: mod.default_enabled,
      sort_order: mod.sort_order,
    });
  }

  async function handleSaveModule() {
    if (!form.label.trim()) {
      toast.error('Module label is required');
      return;
    }
    setSaving(true);
    try {
      if (editing === 'new') {
        const res = await apiFetch('/features/admin/modules', {
          method: 'POST',
          body: JSON.stringify(form),
        });
        toast.success(res.message || 'Module added');
      } else {
        const res = await apiFetch(`/features/admin/modules/${editing.id}`, {
          method: 'PUT',
          body: JSON.stringify(form),
        });
        toast.success(res.message || 'Module updated');
      }
      setEditing(null);
      load();
    } catch (err) {
      toast.error(err.message || 'Save failed');
    } finally {
      setSaving(false);
    }
  }

  async function toggleModule(mod) {
    try {
      await apiFetch(`/features/admin/modules/${mod.id}`, {
        method: 'PUT',
        body: JSON.stringify({
          label: mod.label,
          group_label: mod.group_label,
          icon: mod.icon,
          path: mod.path,
          permission: mod.permission,
          description: mod.description,
          is_active: !mod.is_active,
          default_enabled: mod.default_enabled,
          sort_order: mod.sort_order,
        }),
      });
      toast.success(`${mod.label} ${mod.is_active ? 'disabled' : 'enabled'} globally`);
      load();
    } catch (err) {
      toast.error(err.message || 'Update failed');
    }
  }

  async function removeModule(mod) {
    if (!window.confirm(`Remove "${mod.label}" from the registry and all client dashboards?`)) return;
    try {
      const res = await apiFetch(`/features/admin/modules/${mod.id}`, { method: 'DELETE' });
      toast.success(res.message || 'Module removed');
      load();
    } catch (err) {
      toast.error(err.message || 'Delete failed');
    }
  }

  function openSchool(row) {
    setTarget(row);
    setDraft([...row.enabled_keys]);
  }

  function toggleDraft(key) {
    setDraft((prev) => (prev.includes(key) ? prev.filter((k) => k !== key) : [...prev, key]));
  }

  async function saveSchool() {
    if (!target) return;
    setSavingSchool(true);
    try {
      const res = await apiFetch(`/features/admin/schools/${target.id}`, {
        method: 'PUT',
        body: JSON.stringify({ enabled_keys: draft }),
      });
      toast.success(res.message || 'Modules updated');
      setTarget(null);
      load();
    } catch (err) {
      toast.error(err.message || 'Update failed');
    } finally {
      setSavingSchool(false);
    }
  }

  async function resetSchool() {
    if (!target) return;
    try {
      const res = await apiFetch(`/features/admin/schools/${target.id}/reset`, { method: 'POST' });
      toast.success(res.message || 'Reset done');
      const row = data.schools.find((s) => s.id === target.id);
      setDraft(row?.enabled_keys || []);
      setTarget(null);
      load();
    } catch (err) {
      toast.error(err.message || 'Reset failed');
    }
  }

  async function moveModule(draggedId, targetId) {
    if (!draggedId || !targetId || draggedId === targetId) return;
    const full = [...modules];
    const from = full.findIndex((m) => m.id === draggedId);
    const to = full.findIndex((m) => m.id === targetId);
    if (from < 0 || to < 0) return;

    const next = [...full];
    const [moved] = next.splice(from, 1);
    next.splice(to, 0, moved);

    setData((prev) => (prev ? { ...prev, modules: next } : prev));
    setReordering(true);
    try {
      const res = await apiFetch('/features/admin/modules/reorder', {
        method: 'POST',
        body: JSON.stringify({ ordered_ids: next.map((m) => m.id) }),
      });
      if (Array.isArray(res?.modules)) {
        setData((prev) => (prev ? { ...prev, modules: res.modules } : prev));
      }
      toast.success('Sidebar order saved');
    } catch (err) {
      toast.error(err.message || 'Could not save order');
      load();
    } finally {
      setReordering(false);
      setDragId(null);
      setDropId(null);
    }
  }

  function openAssign(mod) {
    setAssigning(mod);
    setAssignForm({ scope: 'all', school_ids: [], enabled: true, set_default: false });
  }

  function toggleAssignSchool(id) {
    setAssignForm((prev) => ({
      ...prev,
      school_ids: prev.school_ids.includes(id)
        ? prev.school_ids.filter((x) => x !== id)
        : [...prev.school_ids, id],
    }));
  }

  async function saveAssign() {
    if (!assigning) return;
    if (assignForm.scope === 'selected' && assignForm.school_ids.length === 0) {
      toast.error('Pick at least one client school');
      return;
    }
    setAssignSaving(true);
    try {
      const res = await apiFetch(`/features/admin/modules/${assigning.id}/assign`, {
        method: 'POST',
        body: JSON.stringify({
          scope: assignForm.scope,
          school_ids: assignForm.school_ids,
          enabled: assignForm.enabled,
          set_default: assignForm.set_default,
        }),
      });
      toast.success(res.message || 'Assignment saved');
      setAssigning(null);
      load();
    } catch (err) {
      toast.error(err.message || 'Assignment failed');
    } finally {
      setAssignSaving(false);
    }
  }

  if (!hasPermission('platform.tenants.manage')) {
    return <div className="p-6 text-sm text-gray-500">Super Admin access required.</div>;
  }

  return (
    <div className={embedded ? 'space-y-4' : 'p-5 max-w-6xl mx-auto space-y-4'}>
      <div className="flex flex-wrap items-end justify-between gap-3">
        {!embedded && (
        <div>
          <h1 className="text-xl font-bold text-[#1D2B4F] flex items-center gap-2">
            <Blocks className="w-5 h-5 text-[#EE6330]" /> Feature Control
          </h1>
          <p className="text-xs text-gray-500 mt-0.5">
            Control every module in client dashboards — turn features on/off, or add brand-new ones in seconds.
          </p>
        </div>
        )}
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={load}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-orange-200 bg-white text-xs font-semibold text-[#1D2B4F] hover:bg-[#FFF7ED]"
          >
            <RefreshCw className="w-3.5 h-3.5" /> Refresh
          </button>
          <button
            type="button"
            onClick={openNew}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-gradient-to-r from-[#F59E0B] to-[#EE6330] text-white text-xs font-bold shadow-sm"
          >
            <Plus className="w-3.5 h-3.5" /> New Feature
          </button>
        </div>
      </div>

      {/* Stats */}
      <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
        {[
          { label: 'Total Modules', value: stats.total_modules ?? '—' },
          { label: 'Active', value: stats.active_modules ?? '—' },
          { label: 'Custom Features', value: stats.custom_modules ?? '—' },
          { label: 'Client Schools', value: stats.total_schools ?? '—' },
          { label: 'Pharmacy Clients', value: stats.pharmacy_clients ?? '—' },
        ].map((s) => (
          <div key={s.label} className="rounded-2xl border border-orange-100 bg-white p-4">
            <div className="text-[11px] font-semibold uppercase tracking-wide text-gray-400">{s.label}</div>
            <div className="text-xl font-bold text-[#1D2B4F] mt-0.5">{s.value}</div>
          </div>
        ))}
      </div>

      {/* Tabs + search */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="bg-white rounded-2xl border border-orange-100 p-1.5 flex items-center gap-1.5 w-fit">
          {[
            { id: 'modules', label: 'Modules', icon: Blocks },
            { id: 'schools', label: 'Per School', icon: Settings2 },
          ].map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setTab(t.id)}
              className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-semibold transition ${
                tab === t.id ? 'bg-[#1D2B4F] text-white' : 'text-gray-600 hover:bg-gray-50'
              }`}
            >
              <t.icon className="w-3.5 h-3.5" /> {t.label}
            </button>
          ))}
        </div>
        <div className="relative">
          <Search className="w-3.5 h-3.5 text-gray-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder={tab === 'modules' ? 'Search modules…' : 'Search schools…'}
            className="pl-8 pr-3 py-2 w-56 rounded-xl border border-orange-200/80 bg-white text-xs text-[#1D2B4F] focus:outline-none focus:border-[#F59E0B]"
          />
        </div>
      </div>

      {loading ? (
        <SkeletonList rows={6} />
      ) : tab === 'modules' ? (
        <div className="space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2 px-1">
            <p className="text-[10px] text-gray-500 inline-flex items-center gap-1">
              <GripVertical className="w-3 h-3 text-[#EE6330]" />
              Drag rows to set the sidebar order clients see. Order saves automatically.
            </p>
            <p className="text-[10px] text-gray-500">
              <span className="font-semibold text-gray-600">All clients</span> = access right now ·{' '}
              <span className="font-semibold text-gray-600">New clients</span> = what a freshly added
              school gets by default (keep only the minimum ticked).
            </p>
            {reordering && (
              <span className="text-[10px] font-semibold text-[#EE6330] inline-flex items-center gap-1">
                <Loader2 className="w-3 h-3 animate-spin" /> Saving order…
              </span>
            )}
          </div>
        <div className="bg-white border border-orange-100 rounded-2xl overflow-hidden">
          <div className="hidden md:grid grid-cols-12 gap-2 px-4 py-2.5 bg-slate-50 border-b border-gray-100 text-[10px] font-bold uppercase tracking-wide text-gray-400">
            <div className="col-span-4">Module</div>
            <div className="col-span-2">Route</div>
            <div className="col-span-2">Group</div>
            <div className="col-span-1">Permission</div>
            <div className="col-span-2 text-center">All clients · New</div>
            <div className="col-span-1 text-right">Actions</div>
          </div>
          {filteredModules.length === 0 ? (
            <div className="p-10 text-center text-xs text-gray-500">No modules found.</div>
          ) : (
            filteredModules.map((mod, idx) => {
              const canDrag = !search.trim() && !reordering;
              return (
              <div
                key={mod.id}
                draggable={canDrag}
                onDragStart={(e) => {
                  if (!canDrag) return;
                  setDragId(mod.id);
                  e.dataTransfer.effectAllowed = 'move';
                  e.dataTransfer.setData('text/plain', String(mod.id));
                }}
                onDragOver={(e) => {
                  if (!canDrag || dragId === null) return;
                  e.preventDefault();
                  e.dataTransfer.dropEffect = 'move';
                  if (dropId !== mod.id) setDropId(mod.id);
                }}
                onDragLeave={() => {
                  if (dropId === mod.id) setDropId(null);
                }}
                onDrop={(e) => {
                  e.preventDefault();
                  const source = dragId ?? Number(e.dataTransfer.getData('text/plain'));
                  moveModule(source, mod.id);
                }}
                onDragEnd={() => {
                  setDragId(null);
                  setDropId(null);
                }}
                className={`grid grid-cols-1 md:grid-cols-12 gap-2 px-4 py-3 border-b border-gray-50 last:border-0 items-center transition ${
                  dropId === mod.id
                    ? 'bg-[#FFF7ED] ring-2 ring-[#EE6330]/50 ring-inset'
                    : 'hover:bg-[#FFFDF9]'
                } ${dragId === mod.id ? 'opacity-50' : ''}`}
              >
                <div className="md:col-span-4 min-w-0">
                  <div className="flex items-center gap-2">
                    <span
                      title={canDrag ? 'Drag to reorder sidebar' : 'Clear search to reorder'}
                      className={`w-6 h-7 flex items-center justify-center shrink-0 rounded-md ${
                        canDrag ? 'cursor-grab active:cursor-grabbing text-gray-400 hover:bg-slate-100' : 'text-gray-200 cursor-not-allowed'
                      }`}
                    >
                      <GripVertical className="w-3.5 h-3.5" />
                    </span>
                    <span className="text-[10px] font-bold text-gray-400 w-5 shrink-0 tabular-nums">{idx + 1}</span>
                    <span className="w-7 h-7 rounded-lg bg-[#FFF7ED] text-[#EE6330] flex items-center justify-center shrink-0">
                      <LayoutGrid className="w-3.5 h-3.5" />
                    </span>
                    <div className="min-w-0">
                      <div className="text-xs font-bold text-[#1D2B4F] truncate flex items-center gap-1.5">
                        {mod.label}
                        {mod.is_core && (
                          <Lock className="w-3 h-3 text-gray-300" title="Core module" />
                        )}
                        {!mod.is_core && (
                          <span className="text-[9px] font-bold px-1.5 py-0.5 rounded bg-indigo-50 text-indigo-600">
                            CUSTOM
                          </span>
                        )}
                      </div>
                      <div className="text-[10px] text-gray-500 truncate">{mod.description || mod.module_key}</div>
                      <div className="text-[10px] font-semibold text-emerald-700 mt-0.5">
                        {mod.enabled_count ?? 0}/{schools.length} clients
                      </div>
                    </div>
                  </div>
                </div>
                <div className="md:col-span-2 text-[11px] font-mono text-gray-600 truncate">{mod.path}</div>
                <div className="md:col-span-2">
                  <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-slate-100 text-slate-600">
                    {mod.group_label}
                  </span>
                </div>
                <div className="md:col-span-1 text-[10px] text-gray-500">
                  {mod.permission || 'everyone'}
                </div>
                <div className="md:col-span-2 flex items-center justify-center gap-4">
                  <label
                    title="Tick = every client school can use this module right now"
                    className="flex flex-col items-center gap-1 cursor-pointer"
                  >
                    <input
                      type="checkbox"
                      disabled={quickBusy === `${mod.id}:all`}
                      checked={(mod.enabled_count ?? 0) >= schools.length && schools.length > 0}
                      onChange={(e) => bulkAllClients(mod, e.target.checked)}
                      className="h-4 w-4 rounded border-gray-300 text-[#EE6330] focus:ring-[#F59E0B]"
                    />
                    <span className="text-[9px] font-semibold text-gray-500">All clients</span>
                  </label>
                  <label
                    title="Tick = every brand-new client gets this module by default"
                    className="flex flex-col items-center gap-1 cursor-pointer"
                  >
                    <input
                      type="checkbox"
                      disabled={quickBusy === `${mod.id}:new`}
                      checked={Boolean(mod.default_enabled)}
                      onChange={(e) => setNewClientDefault(mod, e.target.checked)}
                      className="h-4 w-4 rounded border-gray-300 text-emerald-600 focus:ring-emerald-400"
                    />
                    <span className="text-[9px] font-semibold text-gray-500">New clients</span>
                  </label>
                </div>
                <div className="md:col-span-1 flex items-center justify-end gap-1">
                  {mod.module_key === 'website' && (
                    <button
                      type="button"
                      onClick={() => openConfig(mod)}
                      title="AI quota lock, daily limit, lock-after-publish & themes"
                      className="p-1.5 rounded-lg text-amber-600 hover:bg-amber-50"
                    >
                      <Sparkles className="w-3.5 h-3.5" />
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => openAssign(mod)}
                    title="Assign to all clients or selected clients"
                    className="p-1.5 rounded-lg text-[#EE6330] hover:bg-[#FFF7ED]"
                  >
                    <Share2 className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => toggleModule(mod)}
                    title="Global kill switch: turn this module off for every client"
                    className={`px-2 py-1 rounded-lg text-[10px] font-bold ${
                      mod.is_active
                        ? 'bg-emerald-50 text-emerald-700 hover:bg-emerald-100'
                        : 'bg-gray-100 text-gray-500 hover:bg-gray-200'
                    }`}
                  >
                    {mod.is_active ? 'ON' : 'OFF'}
                  </button>
                  <button
                    type="button"
                    onClick={() => openEdit(mod)}
                    className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100"
                  >
                    <Settings2 className="w-3.5 h-3.5" />
                  </button>
                  {!mod.is_core && (
                    <button
                      type="button"
                      onClick={() => removeModule(mod)}
                      className="p-1.5 rounded-lg text-rose-500 hover:bg-rose-50"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              </div>
              );
            })
          )}
        </div>
        </div>
      ) : (
        <div className="space-y-2">
          {filteredSchools.length === 0 ? (
            <div className="p-10 text-center text-xs text-gray-500 bg-white rounded-2xl border border-orange-100">
              No client schools yet.
            </div>
          ) : (
            filteredSchools.map((row) => (
              <div
                key={row.id}
                className="bg-white border border-orange-100 rounded-2xl px-4 py-3 flex flex-wrap items-center gap-3"
              >
                <div className="min-w-0 flex-1">
                  <div className="text-sm font-bold text-[#1D2B4F] truncate">{row.school_name}</div>
                  <div className="text-[11px] text-gray-500">
                    {row.board} · {row.city || 'India'} · {row.staff_count} staff
                  </div>
                </div>
                <div className="flex flex-wrap gap-1">
                  {row.enabled_keys.slice(0, 7).map((k) => (
                    <span
                      key={k}
                      className="text-[9px] font-semibold px-1.5 py-0.5 rounded bg-emerald-50 text-emerald-700"
                    >
                      {modules.find((m) => m.module_key === k)?.label || k}
                    </span>
                  ))}
                  {row.enabled_keys.length > 7 && (
                    <span className="text-[9px] font-semibold px-1.5 py-0.5 rounded bg-slate-100 text-slate-600">
                      +{row.enabled_keys.length - 7}
                    </span>
                  )}
                </div>
                <button
                  type="button"
                  onClick={() => openSchool(row)}
                  className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-[#1D2B4F] hover:bg-[#EE6330] text-white text-[11px] font-semibold"
                >
                  Manage <ChevronRight className="w-3 h-3" />
                </button>
              </div>
            ))
          )}
        </div>
      )}

      {/* MODULE EDITOR MODAL */}
      {editing && (
        <div className="fixed inset-0 z-50 bg-black/40 flex items-center justify-center p-4">
          <div className="w-full max-w-2xl bg-white rounded-2xl shadow-xl max-h-[90vh] overflow-y-auto">
            <div className="flex items-start justify-between gap-3 p-5 border-b border-gray-100">
              <div>
                <h3 className="text-sm font-bold text-[#1D2B4F] flex items-center gap-2">
                  <Sparkles className="w-4 h-4 text-[#EE6330]" />
                  {editing === 'new' ? 'Add New Client Feature' : `Edit ${editing.label}`}
                </h3>
                <p className="text-[11px] text-gray-500 mt-0.5">
                  New features appear in the client sidebar instantly once saved and enabled. Use the ⇄ Assign action to
                  roll it out to entire clients or only hand-picked schools.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setEditing(null)}
                className="p-1.5 rounded-lg text-gray-400 hover:bg-gray-100"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 grid grid-cols-1 sm:grid-cols-2 gap-3">
              <label className="block">
                <span className="text-xs font-semibold text-[#1D2B4F]">Feature Name *</span>
                <input
                  type="text"
                  value={form.label}
                  onChange={(e) => setForm((p) => ({ ...p, label: e.target.value }))}
                  placeholder="e.g. Transport Tracking"
                  className="mt-1 w-full px-3 py-2 rounded-xl border border-orange-200/80 text-sm"
                />
              </label>
              <label className="block">
                <span className="text-xs font-semibold text-[#1D2B4F]">Sidebar Group</span>
                <input
                  type="text"
                  value={form.group_label}
                  onChange={(e) => setForm((p) => ({ ...p, group_label: e.target.value }))}
                  placeholder="Campus / Finance / Growth"
                  className="mt-1 w-full px-3 py-2 rounded-xl border border-orange-200/80 text-sm"
                />
              </label>
              <label className="block">
                <span className="text-xs font-semibold text-[#1D2B4F]">Icon</span>
                <select
                  value={form.icon}
                  onChange={(e) => setForm((p) => ({ ...p, icon: e.target.value }))}
                  className="mt-1 w-full px-3 py-2 rounded-xl border border-orange-200/80 text-sm bg-white"
                >
                  {ICON_OPTIONS.map((ic) => (
                    <option key={ic} value={ic}>
                      {ic}
                    </option>
                  ))}
                </select>
              </label>
              <label className="block">
                <span className="text-xs font-semibold text-[#1D2B4F]">Permission Required</span>
                <select
                  value={form.permission}
                  onChange={(e) => setForm((p) => ({ ...p, permission: e.target.value }))}
                  className="mt-1 w-full px-3 py-2 rounded-xl border border-orange-200/80 text-sm bg-white"
                >
                  {PERM_OPTIONS.map((p) => (
                    <option key={p.value} value={p.value}>
                      {p.label}
                    </option>
                  ))}
                </select>
              </label>
              <label className="block sm:col-span-2">
                <span className="text-xs font-semibold text-[#1D2B4F]">Route Path</span>
                <input
                  type="text"
                  value={form.path}
                  onChange={(e) => setForm((p) => ({ ...p, path: e.target.value }))}
                  placeholder="/module/transport or /transport"
                  className="mt-1 w-full px-3 py-2 rounded-xl border border-orange-200/80 text-sm font-mono"
                />
                <span className="text-[10px] text-gray-500 mt-1 block">
                  Leave blank to auto-create `/module/&lt;key&gt;` — a ready placeholder page opens until the real page is built.
                </span>
              </label>
              <label className="block sm:col-span-2">
                <span className="text-xs font-semibold text-[#1D2B4F]">Short Description</span>
                <textarea
                  rows={2}
                  value={form.description}
                  onChange={(e) => setForm((p) => ({ ...p, description: e.target.value }))}
                  placeholder="What does this module do?"
                  className="mt-1 w-full px-3 py-2 rounded-xl border border-orange-200/80 text-sm"
                />
              </label>
              <label className="block">
                <span className="text-xs font-semibold text-[#1D2B4F]">Sort Order</span>
                <input
                  type="number"
                  value={form.sort_order}
                  onChange={(e) => setForm((p) => ({ ...p, sort_order: Number(e.target.value) }))}
                  className="mt-1 w-full px-3 py-2 rounded-xl border border-orange-200/80 text-sm"
                />
              </label>
              <div className="flex flex-col gap-1.5 justify-center pt-4">
                <label className="flex items-center gap-2">
                  <input
                    type="checkbox"
                    checked={Boolean(form.is_active)}
                    onChange={(e) => setForm((p) => ({ ...p, is_active: e.target.checked }))}
                    className="w-4 h-4 accent-[#EE6330]"
                  />
                  <span className="text-xs font-semibold text-[#1D2B4F]">Active globally</span>
                </label>
                <label className="flex items-center gap-2">
                  <input
                    type="checkbox"
                    checked={Boolean(form.default_enabled)}
                    onChange={(e) => setForm((p) => ({ ...p, default_enabled: e.target.checked }))}
                    className="w-4 h-4 accent-[#EE6330]"
                  />
                  <span className="text-xs font-semibold text-[#1D2B4F]">Assign to entire clients</span>
                </label>
              </div>
            </div>

            <div className="flex items-center justify-end gap-2 p-5 border-t border-gray-100">
              <button
                type="button"
                onClick={() => setEditing(null)}
                className="px-4 py-2 rounded-xl border border-gray-200 text-xs font-semibold text-gray-600 hover:bg-gray-50"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleSaveModule}
                disabled={saving}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#1D2B4F] hover:bg-[#EE6330] text-white text-xs font-bold disabled:opacity-60"
              >
                {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
                Save Feature
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ASSIGN FEATURE MODAL */}
      {assigning && (
        <div className="fixed inset-0 z-50 bg-black/40 flex items-center justify-center p-4">
          <div className="w-full max-w-xl bg-white rounded-2xl shadow-xl max-h-[90vh] overflow-y-auto">
            <div className="flex items-start justify-between gap-3 p-5 border-b border-gray-100">
              <div>
                <h3 className="text-sm font-bold text-[#1D2B4F] flex items-center gap-2">
                  <Share2 className="w-4 h-4 text-[#EE6330]" /> Assign “{assigning.label}”
                </h3>
                <p className="text-[11px] text-gray-500 mt-0.5">
                  Enable it for every client school at once, or hand-pick individual clients.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setAssigning(null)}
                className="p-1.5 rounded-lg text-gray-400 hover:bg-gray-100"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 space-y-4">
              <div className="grid grid-cols-2 gap-2">
                {[
                  { id: 'all', label: 'Entire clients', hint: `All ${schools.length} schools` },
                  { id: 'selected', label: 'Individual clients', hint: 'Pick specific schools' },
                ].map((s) => (
                  <button
                    key={s.id}
                    type="button"
                    onClick={() => setAssignForm((p) => ({ ...p, scope: s.id }))}
                    className={`px-3 py-2.5 rounded-xl border text-left ${
                      assignForm.scope === s.id
                        ? 'border-[#EE6330] bg-[#FFF7ED]'
                        : 'border-gray-200 hover:bg-gray-50'
                    }`}
                  >
                    <div className="text-xs font-bold text-[#1D2B4F]">{s.label}</div>
                    <div className="text-[10px] text-gray-500">{s.hint}</div>
                  </button>
                ))}
              </div>

              {assignForm.scope === 'selected' && (
                <div className="max-h-52 overflow-y-auto border border-gray-100 rounded-xl divide-y divide-gray-50">
                  {schools.length === 0 ? (
                    <div className="p-4 text-[11px] text-gray-500">No client schools yet.</div>
                  ) : (
                    schools.map((s) => {
                      const on = assignForm.school_ids.includes(s.id);
                      return (
                        <label key={s.id} className="flex items-center gap-2 px-3 py-2 cursor-pointer hover:bg-gray-50">
                          <input
                            type="checkbox"
                            checked={on}
                            onChange={() => toggleAssignSchool(s.id)}
                            className="accent-[#EE6330]"
                          />
                          <span className="text-[11px] font-semibold text-[#1D2B4F] truncate">
                            {s.school_name}
                          </span>
                          <span className="ml-auto text-[10px] text-gray-400">{s.board}</span>
                        </label>
                      );
                    })
                  )}
                </div>
              )}

              <div className="flex flex-wrap items-center gap-3">
                <label className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-[#1D2B4F]">
                  <input
                    type="checkbox"
                    checked={assignForm.enabled}
                    onChange={(e) => setAssignForm((p) => ({ ...p, enabled: e.target.checked }))}
                    className="accent-[#EE6330]"
                  />
                  Enable for these clients
                </label>
                {assignForm.scope === 'all' && (
                  <label className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-[#1D2B4F]">
                    <input
                      type="checkbox"
                      checked={assignForm.set_default}
                      onChange={(e) => setAssignForm((p) => ({ ...p, set_default: e.target.checked }))}
                      className="accent-[#EE6330]"
                    />
                    Also default for new clients
                  </label>
                )}
              </div>
            </div>

            <div className="px-5 py-4 border-t border-gray-100 flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setAssigning(null)}
                className="px-3.5 py-2 rounded-xl border border-gray-200 text-xs font-semibold text-gray-600"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={saveAssign}
                disabled={assignSaving}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#1D2B4F] hover:bg-[#EE6330] text-white text-xs font-bold disabled:opacity-60"
              >
                {assignSaving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
                {assignForm.enabled ? 'Assign Feature' : 'Remove Feature'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* SCHOOL MODULES MODAL */}
      {target && (
        <div className="fixed inset-0 z-50 bg-black/40 flex items-center justify-center p-4">
          <div className="w-full max-w-2xl bg-white rounded-2xl shadow-xl max-h-[90vh] overflow-y-auto">
            <div className="flex items-start justify-between gap-3 p-5 border-b border-gray-100">
              <div>
                <h3 className="text-sm font-bold text-[#1D2B4F]">{target.school_name}</h3>
                <p className="text-[11px] text-gray-500 mt-0.5">
                  Choose exactly which features this school sees in its sidebar.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setTarget(null)}
                className="p-1.5 rounded-lg text-gray-400 hover:bg-gray-100"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 space-y-2">
              {modules.map((mod) => {
                const on = draft.includes(mod.module_key);
                return (
                  <button
                    key={mod.id}
                    type="button"
                    onClick={() => toggleDraft(mod.module_key)}
                    className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-xl border text-left transition ${
                      on ? 'border-emerald-200 bg-emerald-50/60' : 'border-gray-200 bg-white hover:bg-gray-50'
                    }`}
                  >
                    <span
                      className={`w-5 h-5 rounded-md flex items-center justify-center border ${
                        on ? 'bg-emerald-600 border-emerald-600 text-white' : 'border-gray-300 text-transparent'
                      }`}
                    >
                      <Check className="w-3.5 h-3.5" />
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="text-xs font-bold text-[#1D2B4F] block truncate">{mod.label}</span>
                      <span className="text-[10px] text-gray-500 block truncate">
                        {mod.group_label} · {mod.path}
                        {!mod.is_active ? ' · globally OFF' : ''}
                      </span>
                    </span>
                    {mod.is_core && (
                      <span className="text-[9px] font-bold px-1.5 py-0.5 rounded bg-slate-100 text-slate-500">
                        CORE
                      </span>
                    )}
                  </button>
                );
              })}
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 p-5 border-t border-gray-100">
              <button
                type="button"
                onClick={resetSchool}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-gray-200 text-xs font-semibold text-gray-600 hover:bg-gray-50"
              >
                <Copy className="w-3.5 h-3.5" /> Reset to defaults
              </button>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setTarget(null)}
                  className="px-4 py-2 rounded-xl border border-gray-200 text-xs font-semibold text-gray-600 hover:bg-gray-50"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={saveSchool}
                  disabled={savingSchool}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#1D2B4F] hover:bg-[#EE6330] text-white text-xs font-bold disabled:opacity-60"
                >
                  {savingSchool ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
                  Save ({draft.length})
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {cfgModule && (
        <div className="fixed inset-0 z-50 bg-black/40 flex items-center justify-center p-4">
          <div className="w-full max-w-xl bg-white rounded-2xl shadow-xl max-h-[90vh] overflow-y-auto">
            <div className="flex items-start justify-between gap-3 p-5 border-b border-gray-100">
              <div>
                <h3 className="text-sm font-bold text-[#1D2B4F] flex items-center gap-2">
                  <Sparkles className="w-4 h-4 text-[#EE6330]" /> AI Website Builder · Platform Controls
                </h3>
                <p className="text-[11px] text-gray-500 mt-0.5">
                  Applies to every client using this module. Client dashboard picks these up on next load.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setCfgModule(null)}
                className="p-1.5 rounded-lg text-gray-400 hover:bg-gray-100"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 space-y-4">
              <div className="rounded-xl border border-orange-200/80 bg-[#FFFDF9] p-3.5 space-y-3">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <div className="text-xs font-bold text-[#1D2B4F]">1. AI quota lock</div>
                    <p className="text-[10px] text-gray-500 mt-0.5">
                      Turns OFF AI generation and section rewrite for all clients. Theme + manual editing stay usable.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setCfgDraft((p) => ({ ...p, ai_lock: !p.ai_lock }))}
                    className={`px-2.5 py-1 rounded-lg text-[10px] font-bold ${
                      cfgDraft.ai_lock ? 'bg-rose-100 text-rose-700' : 'bg-emerald-100 text-emerald-700'
                    }`}
                  >
                    {cfgDraft.ai_lock ? 'LOCKED' : 'OPEN'}
                  </button>
                </div>
              </div>

              <div className="rounded-xl border border-orange-200/80 bg-[#FFFDF9] p-3.5 space-y-2">
                <div className="text-xs font-bold text-[#1D2B4F]">2. AI quota limit</div>
                <p className="text-[10px] text-gray-500">
                  Generations per school per day. Leave blank to use the global AI Studio limit.
                </p>
                <input
                  type="number"
                  min={1}
                  max={50}
                  value={cfgDraft.ai_daily_limit}
                  onChange={(e) => setCfgDraft((p) => ({ ...p, ai_daily_limit: e.target.value }))}
                  placeholder="Global (AI Studio)"
                  className="w-32 px-3 py-2 rounded-lg border border-orange-200/80 bg-white text-xs text-[#1D2B4F] focus:outline-none focus:border-[#F59E0B]"
                />
              </div>

              <div className="rounded-xl border border-orange-200/80 bg-[#FFFDF9] p-3.5 space-y-2">
                <div className="text-xs font-bold text-[#1D2B4F]">3. Locked feature</div>
                <p className="text-[10px] text-gray-500">
                  When ON, a client website locks after publish and needs a Super Admin unlock to rebuild with AI.
                </p>
                <button
                  type="button"
                  onClick={() => setCfgDraft((p) => ({ ...p, lock_after_publish: !p.lock_after_publish }))}
                  className={`px-2.5 py-1 rounded-lg text-[10px] font-bold ${
                    cfgDraft.lock_after_publish ? 'bg-amber-100 text-amber-800' : 'bg-slate-100 text-slate-600'
                  }`}
                >
                  {cfgDraft.lock_after_publish ? 'LOCK AFTER PUBLISH' : 'KEEP EDITABLE'}
                </button>
              </div>

              <div className="rounded-xl border border-orange-200/80 bg-[#FFFDF9] p-3.5 space-y-2">
                <div className="flex items-center justify-between">
                  <div className="text-xs font-bold text-[#1D2B4F]">4. Website themes</div>
                  <span className="text-[10px] font-bold text-gray-500">{cfgDraft.themes.length} enabled</span>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <p className="text-[10px] text-gray-500">
                    Only enabled themes appear in the client&apos;s first step. Disabled themes fall back automatically.
                  </p>
                  <Link to="/admin/themes" className="text-[10px] font-bold text-[#EE6330] hover:underline whitespace-nowrap">
                    Manage themes →
                  </Link>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-1">
                  {themeOptions.map((t) => {
                    const on = cfgDraft.themes.includes(t.id);
                    return (
                      <button
                        key={t.id}
                        type="button"
                        onClick={() => toggleCfgTheme(t.id)}
                        className={`flex items-center gap-2 rounded-lg border px-2.5 py-2 text-left transition ${
                          on ? 'border-emerald-300 bg-emerald-50/60' : 'border-gray-200 bg-white hover:bg-gray-50'
                        }`}
                      >
                        <span className="w-4 h-4 rounded-full shrink-0" style={{ backgroundColor: t.hex }} />
                        <span className="min-w-0 flex-1">
                          <span className="block text-[11px] font-bold text-[#1D2B4F] truncate">{t.label}</span>
                          <span className="block text-[9px] text-gray-500">{t.hint}</span>
                        </span>
                        <span
                          className={`w-4 h-4 rounded-md flex items-center justify-center border ${
                            on ? 'bg-emerald-600 border-emerald-600 text-white' : 'border-gray-300 text-transparent'
                          }`}
                        >
                          <Check className="w-3 h-3" />
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>

            <div className="flex items-center justify-end gap-2 p-5 border-t border-gray-100">
              <button
                type="button"
                onClick={() => setCfgModule(null)}
                className="px-4 py-2 rounded-xl border border-gray-200 text-xs font-semibold text-gray-600 hover:bg-gray-50"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={saveConfig}
                disabled={cfgSaving}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#1D2B4F] hover:bg-[#EE6330] text-white text-xs font-bold disabled:opacity-60"
              >
                {cfgSaving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />} Save controls
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
