import React, { useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  AlertCircle,
  Blocks,
  Building2,
  CheckCircle2,
  Copy,
  ExternalLink,
  Globe,
  KeyRound,
  Loader2,
  Mail,
  Pencil,
  Plus,
  Power,
  RefreshCw,
  Search,
  Trash2,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import { toast } from 'sonner';
import { apiFetch } from '../api/client';
import { useAuth } from '../context/AuthContext';
import { PRESET_THEME_HEX, resolveThemeHex } from '../lib/brandTheme';
import AdminFeaturesPage from './AdminFeaturesPage';

const BOARDS = ['CBSE', 'ICSE', 'IB', 'IB / Cambridge', 'Cambridge', 'State Board'];
const DOMAIN_STATUS = [
  { id: 'none', label: 'No custom domain' },
  { id: 'pending_dns', label: 'Pending DNS' },
  { id: 'verified_ssl', label: 'Verified & SSL' },
];
const ROLE_OPTIONS = [
  { id: 'school_admin', label: 'School Admin' },
  { id: 'coordinator', label: 'Coordinator' },
  { id: 'teacher', label: 'Teacher' },
  { id: 'accountant', label: 'Accountant' },
  { id: 'viewer', label: 'Viewer' },
];
const EMPTY_NEW = {
  school_name: '',
  owner_name: '',
  email: '',
  password: '',
  phone: '',
  city: '',
  board: 'CBSE',
};

function StatusPill({ active }) {
  return active ? (
    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-50 text-emerald-700 border border-emerald-200">
      <CheckCircle2 className="w-3 h-3" /> Active
    </span>
  ) : (
    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-rose-50 text-rose-700 border border-rose-200">
      <AlertCircle className="w-3 h-3" /> Suspended
    </span>
  );
}

export default function AdminClientsPage() {
  const { school } = useAuth();
  const [params, setParams] = useSearchParams();
  const [tab, setTab] = useState(params.get('tab') === 'modules' ? 'modules' : 'clients');

  const [rows, setRows] = useState([]);
  const [modules, setModules] = useState([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState('');
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const [selectedId, setSelectedId] = useState(null);
  const [pane, setPane] = useState('profile');

  const [profile, setProfile] = useState({});
  const [site, setSite] = useState({});
  const [dnsCheck, setDnsCheck] = useState(null);
  const [featDraft, setFeatDraft] = useState([]);

  const [newOpen, setNewOpen] = useState(false);
  const [newForm, setNewForm] = useState(EMPTY_NEW);
  const [credentials, setCredentials] = useState(null);

  const [userForm, setUserForm] = useState(null);
  const [editUser, setEditUser] = useState(null);

  const isAdmin = school?.role === 'super_admin';

  async function load(keepSelection = true) {
    setLoading(true);
    try {
      const [sites, access, feats] = await Promise.all([
        apiFetch('/website/admin/all'),
        apiFetch('/website/admin/clients-access').catch(() => null),
        apiFetch('/features/admin/overview').catch(() => null),
      ]);
      const accessById = new Map((access?.clients || []).map((c) => [c.school.id, c]));
      const featById = new Map((feats?.schools || []).map((s) => [s.id, s]));
      const mods = (feats?.modules || []).filter((m) => m.is_active !== false);
      setModules(mods);

      const merged = (sites?.items || []).map(({ school: s, website }) => {
        const ac = accessById.get(s.id);
        const f = featById.get(s.id);
        return {
          ...s,
          is_active: ac?.school?.is_active ?? s.is_active ?? true,
          affiliation_no: ac?.school?.affiliation_no ?? s.affiliation_no ?? '',
          school_code: ac?.school?.school_code ?? s.school_code ?? '',
          website: website || {},
          users: ac?.users || [],
          user_count: ac?.user_count ?? 0,
          enabled_keys:
            f?.enabled_keys || mods.filter((m) => m.default_enabled).map((m) => m.module_key),
        };
      });
      setRows(merged);
      setSelectedId((prev) => {
        if (keepSelection && prev && merged.some((r) => r.id === prev)) return prev;
        return merged[0]?.id ?? null;
      });
    } catch (err) {
      toast.error(err.message || 'Could not load clients');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    if (isAdmin) load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isAdmin]);

  const selected = useMemo(() => rows.find((r) => r.id === selectedId) || null, [rows, selectedId]);

  useEffect(() => {
    if (!selected) return;
    setProfile({
      school_name: selected.school_name || '',
      principal_name: selected.principal_name || '',
      email: selected.email || '',
      phone: selected.phone || '',
      city: selected.city || '',
      board: selected.board || 'CBSE',
      affiliation_no: selected.affiliation_no || '',
      school_code: selected.school_code || '',
    });
    const w = selected.website || {};
    setSite({
      is_published: !!w.is_published,
      slug: w.slug || '',
      custom_domain: w.custom_domain || w.requested_domain || '',
      domain_status: (w.custom_domain ? w.domain_status : 'none') || 'none',
      theme_color: w.theme_color || w.requested_theme || 'royal',
      dns_record_type: w.dns_record_type || 'CNAME',
      dns_host: w.dns_host || 'www',
      dns_target: w.dns_target || 'schools.eduvault.in',
      dns_verified_at: w.dns_verified_at || null,
    });
    setDnsCheck(w.dns_last_check && w.dns_last_check.checked_at ? w.dns_last_check : null);
    setFeatDraft([...(selected.enabled_keys || [])]);
  }, [selectedId, selected]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return rows.filter((r) => {
      if (statusFilter === 'active' && !r.is_active) return false;
      if (statusFilter === 'suspended' && r.is_active) return false;
      if (!q) return true;
      return (
        (r.school_name || '').toLowerCase().includes(q) ||
        (r.email || '').toLowerCase().includes(q) ||
        (r.city || '').toLowerCase().includes(q) ||
        (r.website?.slug || '').toLowerCase().includes(q)
      );
    });
  }, [rows, search, statusFilter]);

  const kpi = useMemo(
    () => ({
      clients: rows.length,
      active: rows.filter((r) => r.is_active).length,
      live: rows.filter((r) => r.website?.is_published).length,
      users: rows.reduce((acc, r) => acc + (r.user_count || 0), 0),
    }),
    [rows]
  );

  function changeTab(id) {
    setTab(id);
    const next = new URLSearchParams(params);
    next.set('tab', id);
    setParams(next, { replace: true });
  }

  function patchSelected(patch) {
    setRows((prev) => prev.map((r) => (r.id === selectedId ? { ...r, ...patch } : r)));
  }

  async function saveProfile() {
    if (!selected) return;
    setBusy('profile');
    try {
      const res = await apiFetch(`/website/admin/clients/${selected.id}/profile`, {
        method: 'PUT',
        body: JSON.stringify(profile),
      });
      toast.success(res.message || 'Profile updated');
      await load();
    } catch (err) {
      toast.error(err.message || 'Update failed');
    } finally {
      setBusy('');
    }
  }

  async function toggleStatus() {
    if (!selected) return;
    setBusy('status');
    try {
      const res = await apiFetch(`/website/admin/clients/${selected.id}/status`, {
        method: 'PUT',
        body: JSON.stringify({ is_active: !selected.is_active }),
      });
      patchSelected({ is_active: !!res.is_active });
      toast.success(res.is_active ? 'Client activated' : 'Client suspended');
    } catch (err) {
      toast.error(err.message || 'Status update failed');
    } finally {
      setBusy('');
    }
  }

  async function resetOwnerPassword() {
    if (!selected) return;
    setBusy('password');
    try {
      const res = await apiFetch(`/website/admin/clients/${selected.id}/reset-password`, {
        method: 'POST',
        body: JSON.stringify({}),
      });
      setCredentials({ title: 'Owner password reset', ...res });
    } catch (err) {
      toast.error(err.message || 'Reset failed');
    } finally {
      setBusy('');
    }
  }

  async function saveSite() {
    if (!selected) return;
    setBusy('site');
    try {
      const res = await apiFetch(`/website/admin/clients/${selected.id}/website`, {
        method: 'PUT',
        body: JSON.stringify({
          is_published: site.is_published,
          slug: site.slug,
          custom_domain: site.custom_domain,
          domain_status: site.domain_status,
          theme_color: site.theme_color,
        }),
      });
      patchSelected({ website: { ...(selected.website || {}), ...res } });
      toast.success(res.message || 'Website updated');
    } catch (err) {
      toast.error(err.message || 'Website update failed');
    } finally {
      setBusy('');
    }
  }

  async function saveDns() {
    if (!selected) return;
    setBusy('dns');
    try {
      const res = await apiFetch(`/website/admin/clients/${selected.id}/dns`, {
        method: 'PUT',
        body: JSON.stringify({
          custom_domain: site.custom_domain,
          dns_record_type: site.dns_record_type,
          dns_host: site.dns_host,
          dns_target: site.dns_target,
        }),
      });
      setSite((s) => ({ ...s, domain_status: res.domain_status }));
      patchSelected({
        website: {
          ...(selected.website || {}),
          ...res,
          dns_last_check: res.custom_domain ? selected.website?.dns_last_check || {} : {},
        },
      });
      if (!res.custom_domain) setDnsCheck(null);
      toast.success(res.message || 'DNS configuration saved');
    } catch (err) {
      toast.error(err.message || 'Could not save DNS');
    } finally {
      setBusy('');
    }
  }

  async function verifyDns() {
    if (!selected) return;
    if (!site.custom_domain) {
      toast.error('Add a custom domain first');
      return;
    }
    setBusy('verify');
    try {
      const res = await apiFetch(`/website/admin/clients/${selected.id}/dns/verify`, {
        method: 'POST',
        body: JSON.stringify({}),
      });
      setDnsCheck(res);
      setSite((s) => ({ ...s, domain_status: res.domain_status, dns_verified_at: res.ok ? res.checked_at : null }));
      patchSelected({
        website: {
          ...(selected.website || {}),
          domain_status: res.domain_status,
          dns_last_check: res,
          dns_verified_at: res.ok ? res.checked_at : null,
        },
      });
      if (res.ok) toast.success(res.message);
      else toast.error(res.message);
    } catch (err) {
      toast.error(err.message || 'DNS check failed');
    } finally {
      setBusy('');
    }
  }

  async function saveFeatures() {
    if (!selected) return;
    setBusy('features');
    try {
      const res = await apiFetch(`/features/admin/schools/${selected.id}`, {
        method: 'PUT',
        body: JSON.stringify({ enabled_keys: featDraft }),
      });
      patchSelected({ enabled_keys: [...featDraft] });
      toast.success(res.message || 'Modules updated');
    } catch (err) {
      toast.error(err.message || 'Module update failed');
    } finally {
      setBusy('');
    }
  }

  async function toggleUser(user) {
    if (!user.user_id) return;
    try {
      await apiFetch(`/website/admin/clients-users/${user.user_id}`, {
        method: 'PUT',
        body: JSON.stringify({ is_active: !user.is_active }),
      });
      toast.success(user.is_active ? 'User disabled' : 'User enabled');
      await load();
    } catch (err) {
      toast.error(err.message || 'User update failed');
    }
  }

  async function changeUserRole(user, role) {
    if (!user.user_id) return;
    try {
      await apiFetch(`/website/admin/clients-users/${user.user_id}`, {
        method: 'PUT',
        body: JSON.stringify({ role_label: role }),
      });
      toast.success('Designation updated');
      await load();
    } catch (err) {
      toast.error(err.message || 'Designation update failed');
    }
  }

  async function resetUserPassword(user) {
    if (!user.user_id) return;
    const pwd = window.prompt(`New password for ${user.name} (min 6 characters)`);
    if (!pwd) return;
    try {
      await apiFetch(`/website/admin/clients-users/${user.user_id}`, {
        method: 'PUT',
        body: JSON.stringify({ password: pwd }),
      });
      toast.success('Password updated');
    } catch (err) {
      toast.error(err.message || 'Password update failed');
    }
  }

  async function saveUserEdit(e) {
    e.preventDefault();
    if (!editUser?.user_id) return;
    setBusy('edituser');
    try {
      const payload = {
        name: editUser.name,
        phone: editUser.phone || '',
        subject: editUser.subject || '',
        role_label: editUser.designation,
      };
      if ((editUser.password || '').trim()) payload.password = editUser.password.trim();
      await apiFetch(`/website/admin/clients-users/${editUser.user_id}`, {
        method: 'PUT',
        body: JSON.stringify(payload),
      });
      toast.success('User updated');
      setEditUser(null);
      await load();
    } catch (err) {
      toast.error(err.message || 'Could not update user');
    } finally {
      setBusy('');
    }
  }

  async function deleteUser(user) {
    if (!user.user_id) return;
    if (!window.confirm(`Remove ${user.name} from ${selected?.school_name}?`)) return;
    try {
      await apiFetch(`/website/admin/clients-users/${user.user_id}`, { method: 'DELETE' });
      toast.success('User removed');
      await load();
    } catch (err) {
      toast.error(err.message || 'Delete failed');
    }
  }

  async function createUser(e) {
    e.preventDefault();
    if (!selected || !userForm) return;
    setBusy('user');
    try {
      await apiFetch('/admin/school-staff', {
        method: 'POST',
        body: JSON.stringify({ ...userForm, school_id: selected.id }),
      });
      toast.success('User added');
      setUserForm(null);
      await load();
    } catch (err) {
      toast.error(err.message || 'Could not add user');
    } finally {
      setBusy('');
    }
  }

  async function createClient(e) {
    e.preventDefault();
    setBusy('create');
    try {
      const res = await apiFetch('/website/admin/clients', {
        method: 'POST',
        body: JSON.stringify(newForm),
      });
      setNewOpen(false);
      setNewForm(EMPTY_NEW);
      setCredentials({ title: `${res.school?.school_name} created`, ...res });
      await load(false);
      if (res.school?.id) setSelectedId(res.school.id);
    } catch (err) {
      toast.error(err.message || 'Could not create client');
    } finally {
      setBusy('');
    }
  }

  function copyText(text) {
    navigator.clipboard.writeText(text);
    toast.success('Copied');
  }

  if (!isAdmin) {
    return <div className="p-6 text-sm text-gray-500">Super Admin access required.</div>;
  }

  const siteSlug = selected?.website?.slug || '';
  const customDomain = selected?.website?.custom_domain || '';
  const sitePublished = !!selected?.website?.is_published;
  const liveUrl =
    customDomain && sitePublished && selected?.website?.domain_status === 'verified_ssl'
      ? `https://${customDomain}`
      : siteSlug
        ? `/school/${siteSlug}`
        : '';

  return (
    <div className="p-5 max-w-7xl mx-auto space-y-4">
      {/* Header */}
      <div className="rounded-2xl border border-orange-100 bg-white p-5 shadow-sm space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h1 className="text-xl font-bold text-[#1D2B4F] flex items-center gap-2">
              <Building2 className="w-5 h-5 text-[#EE6330]" /> Client Control
            </h1>
            <p className="text-xs text-gray-500 mt-0.5">
              Provision schools, control their logins, website, dashboard features and staff — all from here.
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            {[
              { label: 'Clients', value: kpi.clients },
              { label: 'Active', value: kpi.active },
              { label: 'Live Sites', value: kpi.live },
              { label: 'Users', value: kpi.users },
            ].map((k) => (
              <div key={k.label} className="rounded-xl border border-orange-100 bg-[#FFFDF9] px-3 py-1.5 min-w-[70px]">
                <div className="text-[9px] font-bold uppercase tracking-wide text-gray-400">{k.label}</div>
                <div className="text-sm font-bold text-[#1D2B4F] leading-tight">{k.value}</div>
              </div>
            ))}
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-orange-100/70 pt-3">
          <div className="flex gap-1.5">
            {[
              { id: 'clients', label: 'Clients', icon: Building2 },
              { id: 'modules', label: 'Module Catalog', icon: Blocks },
            ].map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => changeTab(t.id)}
                className={`inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-semibold transition ${
                  tab === t.id
                    ? 'bg-gradient-to-r from-[#F59E0B] to-[#EE6330] text-white shadow-sm'
                    : 'text-[#1D2B4F] hover:bg-[#FFF7ED]'
                }`}
              >
                <t.icon className="w-3.5 h-3.5" /> {t.label}
              </button>
            ))}
          </div>
          {tab === 'clients' && (
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => load()}
                className="inline-flex items-center gap-1 px-3 py-2 rounded-xl border border-orange-200 bg-white text-[11px] font-semibold text-[#1D2B4F] hover:bg-[#FFF7ED]"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} /> Refresh
              </button>
              <button
                type="button"
                onClick={() => {
                  setNewForm(EMPTY_NEW);
                  setNewOpen(true);
                }}
                className="inline-flex items-center gap-1 px-3.5 py-2 rounded-xl bg-[#1D2B4F] hover:bg-[#2a3d6e] text-white text-[11px] font-semibold"
              >
                <Plus className="w-3.5 h-3.5" /> New Client
              </button>
            </div>
          )}
        </div>
      </div>

      {tab === 'modules' ? (
        <AdminFeaturesPage embedded />
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-[320px_1fr] gap-4 items-start">
          {/* Client list */}
          <div className="bg-white rounded-2xl border border-orange-100 shadow-sm overflow-hidden">
            <div className="p-3 space-y-2 border-b border-orange-100/70">
              <div className="relative">
                <Search className="w-3.5 h-3.5 text-gray-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Search school, email, city..."
                  className="w-full pl-8 pr-3 py-2 text-xs border border-orange-200/80 rounded-full focus:outline-none focus:border-[#F59E0B]"
                />
              </div>
              <div className="flex gap-1">
                {[
                  { id: 'all', label: 'All' },
                  { id: 'active', label: 'Active' },
                  { id: 'suspended', label: 'Suspended' },
                ].map((f) => (
                  <button
                    key={f.id}
                    type="button"
                    onClick={() => setStatusFilter(f.id)}
                    className={`flex-1 px-2 py-1.5 rounded-lg text-[10px] font-semibold ${
                      statusFilter === f.id
                        ? 'bg-[#FFF7ED] text-[#EE6330] border border-orange-200'
                        : 'text-gray-500 hover:bg-gray-50 border border-transparent'
                    }`}
                  >
                    {f.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="max-h-[560px] overflow-y-auto divide-y divide-orange-50">
              {loading ? (
                <div className="p-8 text-center text-xs text-gray-500 flex items-center justify-center gap-2">
                  <Loader2 className="w-4 h-4 animate-spin" /> Loading clients…
                </div>
              ) : filtered.length === 0 ? (
                <div className="p-8 text-center text-xs text-gray-500">
                  No clients found.
                </div>
              ) : (
                filtered.map((r) => (
                  <button
                    key={r.id}
                    type="button"
                    onClick={() => setSelectedId(r.id)}
                    className={`w-full text-left px-3.5 py-3 transition ${
                      r.id === selectedId ? 'bg-[#FFF7ED]' : 'hover:bg-[#FFFDF9]'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="text-xs font-bold text-[#1D2B4F] truncate">{r.school_name}</div>
                        <div className="text-[10px] text-gray-500 truncate">
                          {r.board} · {r.city || 'India'} · {r.user_count} users
                        </div>
                      </div>
                      <span
                        className={`w-2 h-2 rounded-full mt-1 shrink-0 ${
                          r.is_active ? 'bg-emerald-500' : 'bg-rose-500'
                        }`}
                      />
                    </div>
                    <div className="flex items-center gap-1 mt-1.5">
                      <span className="text-[9px] px-1.5 py-0.5 rounded bg-gray-100 text-gray-600 font-mono truncate max-w-[130px]">
                        {r.website?.custom_domain || `/school/${r.website?.slug || '—'}`}
                      </span>
                      {r.website?.is_published && (
                        <span className="text-[9px] px-1.5 py-0.5 rounded bg-emerald-50 text-emerald-700 font-semibold">
                          LIVE
                        </span>
                      )}
                    </div>
                  </button>
                ))
              )}
            </div>
          </div>

          {/* Workspace */}
          {!selected ? (
            <div className="bg-white rounded-2xl border border-orange-100 p-10 text-center text-xs text-gray-500">
              Select a client to manage.
            </div>
          ) : (
            <div className="bg-white rounded-2xl border border-orange-100 shadow-sm overflow-hidden">
              <div className="p-4 sm:p-5 border-b border-orange-100/70 space-y-3">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <div className="flex items-center gap-2 flex-wrap">
                      <h2 className="text-base font-bold text-[#1D2B4F]">{selected.school_name}</h2>
                      <StatusPill active={selected.is_active} />
                    </div>
                    <div className="text-[11px] text-gray-500 mt-0.5">
                      {selected.principal_name} · {selected.email} · {selected.board} · {selected.city || 'India'}
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5">
                    {liveUrl && (
                      <a
                        href={liveUrl}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-orange-200 text-[11px] font-semibold text-[#1D2B4F] hover:bg-[#FFF7ED]"
                      >
                        <ExternalLink className="w-3 h-3" /> {sitePublished ? 'View' : 'Preview'}
                      </a>
                    )}
                    <button
                      type="button"
                      onClick={resetOwnerPassword}
                      disabled={busy === 'password'}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-orange-200 text-[11px] font-semibold text-[#1D2B4F] hover:bg-[#FFF7ED] disabled:opacity-50"
                    >
                      <KeyRound className="w-3 h-3" /> Reset Password
                    </button>
                    <button
                      type="button"
                      onClick={toggleStatus}
                      disabled={busy === 'status'}
                      className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-[11px] font-semibold disabled:opacity-50 ${
                        selected.is_active
                          ? 'border border-rose-200 text-rose-700 hover:bg-rose-50'
                          : 'bg-emerald-600 text-white hover:bg-emerald-700'
                      }`}
                    >
                      <Power className="w-3 h-3" /> {selected.is_active ? 'Suspend' : 'Activate'}
                    </button>
                  </div>
                </div>

                <div className="flex gap-1 border-t border-orange-100/70 pt-3 overflow-x-auto">
                  {[
                    { id: 'profile', label: 'Profile & Login', icon: Building2 },
                    { id: 'website', label: 'Website & Domain', icon: Globe },
                    { id: 'features', label: 'Features & Sidebar', icon: Blocks },
                    { id: 'users', label: 'Users', icon: Users },
                  ].map((p) => (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() => setPane(p.id)}
                      className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-[11px] font-semibold whitespace-nowrap transition ${
                        pane === p.id
                          ? 'bg-[#1D2B4F] text-white'
                          : 'text-[#1D2B4F] hover:bg-[#FFF7ED]'
                      }`}
                    >
                      <p.icon className="w-3 h-3" /> {p.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="p-4 sm:p-5">
                {pane === 'profile' && (
                  <div className="space-y-3">
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      {[
                        ['school_name', 'School Name'],
                        ['principal_name', 'Owner / Principal'],
                        ['email', 'Owner Login Email'],
                        ['phone', 'Phone'],
                        ['city', 'City'],
                        ['affiliation_no', 'Affiliation No.'],
                        ['school_code', 'School Code'],
                      ].map(([key, label]) => (
                        <label key={key} className="block">
                          <span className="text-[10px] font-bold uppercase tracking-wide text-gray-500">{label}</span>
                          <input
                            value={profile[key] || ''}
                            onChange={(e) => setProfile((p) => ({ ...p, [key]: e.target.value }))}
                            className="mt-1 w-full px-3 py-2 text-xs border border-orange-200/80 rounded-lg focus:outline-none focus:border-[#F59E0B]"
                          />
                        </label>
                      ))}
                      <label className="block">
                        <span className="text-[10px] font-bold uppercase tracking-wide text-gray-500">Board</span>
                        <select
                          value={profile.board || 'CBSE'}
                          onChange={(e) => setProfile((p) => ({ ...p, board: e.target.value }))}
                          className="mt-1 w-full px-3 py-2 text-xs border border-orange-200/80 rounded-lg bg-white"
                        >
                          {BOARDS.map((b) => (
                            <option key={b} value={b}>
                              {b}
                            </option>
                          ))}
                          {profile.board && !BOARDS.includes(profile.board) && (
                            <option value={profile.board}>{profile.board}</option>
                          )}
                        </select>
                      </label>
                    </div>
                    <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                      <p className="text-[10px] text-gray-500">
                        These details appear across the client dashboard and public website.
                      </p>
                      <button
                        type="button"
                        onClick={saveProfile}
                        disabled={busy === 'profile'}
                        className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#1D2B4F] hover:bg-[#2a3d6e] text-white text-[11px] font-semibold disabled:opacity-50"
                      >
                        {busy === 'profile' ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : null}
                        Save Profile
                      </button>
                    </div>
                  </div>
                )}

                {pane === 'website' && (
                  <div className="space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-orange-100 bg-[#FFFDF9] p-3">
                      <div>
                        <div className="text-xs font-bold text-[#1D2B4F]">Website Status</div>
                        <div className="text-[10px] text-gray-500">
                          {site.is_published ? 'Live on the public internet' : 'Hidden from public'}
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => setSite((s) => ({ ...s, is_published: !s.is_published }))}
                        className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-[11px] font-semibold ${
                          site.is_published
                            ? 'bg-emerald-600 text-white'
                            : 'border border-gray-300 text-gray-600 bg-white'
                        }`}
                      >
                        <Power className="w-3 h-3" /> {site.is_published ? 'Published' : 'Unpublished'}
                      </button>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <label className="block">
                        <span className="text-[10px] font-bold uppercase tracking-wide text-gray-500">Website Slug</span>
                        <div className="mt-1 flex items-center border border-orange-200/80 rounded-lg overflow-hidden">
                          <span className="px-2 py-2 bg-gray-50 text-[11px] text-gray-500 font-mono border-r border-orange-100">/school/</span>
                          <input
                            value={site.slug || ''}
                            onChange={(e) => setSite((s) => ({ ...s, slug: e.target.value }))}
                            className="flex-1 px-2 py-2 text-xs font-mono focus:outline-none"
                          />
                        </div>
                      </label>
                      <label className="block">
                        <span className="text-[10px] font-bold uppercase tracking-wide text-gray-500">Custom Domain</span>
                        <input
                          value={site.custom_domain || ''}
                          onChange={(e) =>
                            setSite((s) => {
                              const val = e.target.value;
                              const clean = val.trim().toLowerCase().replace(/^https?:\/\//, '').split('/')[0];
                              const labels = clean.split('.').filter(Boolean);
                              const host = clean ? (labels.length > 2 ? labels[0] : '@') : s.dns_host;
                              return {
                                ...s,
                                custom_domain: val,
                                dns_host: clean ? host : s.dns_host,
                                dns_target:
                                  s.dns_record_type === 'CNAME' && !s.dns_target
                                    ? 'schools.eduvault.in'
                                    : s.dns_target,
                                domain_status: val ? (s.domain_status === 'none' ? 'pending_dns' : s.domain_status) : 'none',
                              };
                            })
                          }
                          placeholder="www.school.edu.in"
                          className="mt-1 w-full px-3 py-2 text-xs font-mono border border-orange-200/80 rounded-lg focus:outline-none focus:border-[#F59E0B]"
                        />
                      </label>
                      <label className="block">
                        <span className="text-[10px] font-bold uppercase tracking-wide text-gray-500">Domain / SSL Status</span>
                        <select
                          value={site.domain_status || 'none'}
                          onChange={(e) => setSite((s) => ({ ...s, domain_status: e.target.value }))}
                          disabled={!site.custom_domain}
                          className="mt-1 w-full px-3 py-2 text-xs border border-orange-200/80 rounded-lg bg-white disabled:opacity-50"
                        >
                          {DOMAIN_STATUS.map((d) => (
                            <option key={d.id} value={d.id}>
                              {d.label}
                            </option>
                          ))}
                        </select>
                      </label>
                      <label className="block">
                        <span className="text-[10px] font-bold uppercase tracking-wide text-gray-500">Brand Color</span>
                        <div className="mt-1 flex items-center gap-1">
                          {Object.entries(PRESET_THEME_HEX).map(([id, hex]) => (
                            <button
                              key={id}
                              type="button"
                              onClick={() => setSite((s) => ({ ...s, theme_color: id }))}
                              title={id}
                              className={`w-6 h-6 rounded-full border-2 ${
                                site.theme_color === id ? 'border-[#1D2B4F]' : 'border-transparent'
                              }`}
                              style={{ backgroundColor: hex }}
                            />
                          ))}
                          <input
                            type="color"
                            value={resolveThemeHex(site.theme_color)}
                            onChange={(e) => setSite((s) => ({ ...s, theme_color: e.target.value }))}
                            className="w-7 h-7 rounded cursor-pointer border border-orange-200 bg-transparent"
                          />
                        </div>
                      </label>
                    </div>

                    {/* ---- DNS / CNAME CONFIGURATION ---- */}
                    <div className="rounded-xl border border-orange-100 bg-[#FFFDF9] p-3 space-y-3">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div>
                          <div className="text-xs font-bold text-[#1D2B4F] flex items-center gap-1.5">
                            <Globe className="w-3.5 h-3.5 text-[#EE6330]" /> DNS / CNAME Mapping
                          </div>
                          <div className="text-[10px] text-gray-500">
                            Give these records to the school&apos;s domain provider, then verify here.
                          </div>
                        </div>
                        <span
                          className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold border ${
                            site.domain_status === 'verified_ssl'
                              ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                              : site.custom_domain
                                ? 'bg-amber-50 text-amber-700 border-amber-200'
                                : 'bg-gray-100 text-gray-500 border-gray-200'
                          }`}
                        >
                          {site.domain_status === 'verified_ssl'
                            ? 'DNS Verified'
                            : site.custom_domain
                              ? 'Pending DNS'
                              : 'No Domain'}
                        </span>
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                        <label className="block">
                          <span className="text-[10px] font-bold uppercase tracking-wide text-gray-500">Record Type</span>
                          <select
                            value={site.dns_record_type || 'CNAME'}
                            onChange={(e) => setSite((s) => ({ ...s, dns_record_type: e.target.value }))}
                            className="mt-1 w-full px-2 py-2 text-xs font-mono border border-orange-200/80 rounded-lg bg-white"
                          >
                            <option value="CNAME">CNAME</option>
                            <option value="A">A</option>
                          </select>
                        </label>
                        <label className="block">
                          <span className="text-[10px] font-bold uppercase tracking-wide text-gray-500">Host / Name</span>
                          <input
                            value={site.dns_host || ''}
                            onChange={(e) => setSite((s) => ({ ...s, dns_host: e.target.value }))}
                            placeholder="www"
                            className="mt-1 w-full px-2 py-2 text-xs font-mono border border-orange-200/80 rounded-lg focus:outline-none focus:border-[#F59E0B]"
                          />
                        </label>
                        <label className="block">
                          <span className="text-[10px] font-bold uppercase tracking-wide text-gray-500">
                            {site.dns_record_type === 'A' ? 'Target IP' : 'Target (Value)'}
                          </span>
                          <input
                            value={site.dns_target || ''}
                            onChange={(e) => setSite((s) => ({ ...s, dns_target: e.target.value }))}
                            placeholder={site.dns_record_type === 'A' ? '203.0.113.10' : 'schools.eduvault.in'}
                            className="mt-1 w-full px-2 py-2 text-xs font-mono border border-orange-200/80 rounded-lg focus:outline-none focus:border-[#F59E0B]"
                          />
                        </label>
                      </div>

                      {site.custom_domain && (
                        <div className="rounded-lg border border-orange-100 bg-white p-2.5 space-y-1">
                          <div className="text-[9px] font-bold uppercase tracking-wide text-gray-400">
                            Add this record at your domain provider
                          </div>
                          <div className="grid grid-cols-3 gap-1.5 text-[10px] font-mono">
                            {[
                              ['Type', site.dns_record_type || 'CNAME'],
                              ['Host', site.dns_host || 'www'],
                              ['Target', site.dns_target || 'schools.eduvault.in'],
                            ].map(([label, val]) => (
                              <div key={label} className="bg-gray-50 rounded px-1.5 py-1 min-w-0">
                                <div className="text-[8px] uppercase text-gray-400 font-sans font-bold">{label}</div>
                                <div className="flex items-center justify-between gap-1">
                                  <span className="truncate text-[#1D2B4F]">{val}</span>
                                  <button
                                    type="button"
                                    onClick={() => copyText(val)}
                                    className="text-gray-400 hover:text-[#EE6330] shrink-0"
                                  >
                                    <Copy className="w-2.5 h-2.5" />
                                  </button>
                                </div>
                              </div>
                            ))}
                          </div>
                        </div>
                      )}

                      {dnsCheck?.checked_at && (
                        <div
                          className={`rounded-lg border p-2.5 text-[10px] space-y-1 ${
                            dnsCheck.ok
                              ? 'border-emerald-200 bg-emerald-50'
                              : 'border-rose-200 bg-rose-50'
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className={`font-bold ${dnsCheck.ok ? 'text-emerald-700' : 'text-rose-700'}`}>
                              {dnsCheck.ok ? 'DNS correctly mapped' : 'DNS not resolved yet'}
                            </span>
                            <span className="text-gray-500">
                              {dnsCheck.elapsed_ms} ms
                              {dnsCheck.checked_at
                                ? ` · ${new Date(dnsCheck.checked_at).toLocaleString()}`
                                : ''}
                            </span>
                          </div>
                          <div className="font-mono text-gray-600 break-all">
                            {dnsCheck.domain_ips?.length
                              ? `school domain → ${dnsCheck.domain_ips.join(', ')}`
                              : 'school domain → no A record found'}
                          </div>
                          <div className="font-mono text-gray-600 break-all">
                            {dnsCheck.target_ips?.length
                              ? `${dnsCheck.target} → ${dnsCheck.target_ips.join(', ')}`
                              : `${dnsCheck.target} → not resolvable`}
                          </div>
                          {!dnsCheck.ok && (
                            <div className="text-gray-500">
                              DNS propagation can take up to 24 hours. Save the record, wait, then verify again.
                            </div>
                          )}
                        </div>
                      )}

                      <div className="flex flex-wrap items-center justify-end gap-1.5">
                        <button
                          type="button"
                          onClick={saveDns}
                          disabled={busy === 'dns'}
                          className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-orange-200 bg-white text-[10px] font-semibold text-[#1D2B4F] hover:bg-[#FFF7ED] disabled:opacity-50"
                        >
                          {busy === 'dns' ? <Loader2 className="w-3 h-3 animate-spin" /> : null}
                          Save DNS
                        </button>
                        <button
                          type="button"
                          onClick={verifyDns}
                          disabled={busy === 'verify' || !site.custom_domain}
                          className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-[#EE6330] hover:bg-[#d95526] text-white text-[10px] font-semibold disabled:opacity-50"
                        >
                          {busy === 'verify' ? (
                            <Loader2 className="w-3 h-3 animate-spin" />
                          ) : (
                            <RefreshCw className="w-3 h-3" />
                          )}
                          Verify DNS
                        </button>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                      <a
                        href={`/admin/websites?school=${selected.id}`}
                        className="text-[10px] font-semibold text-[#EE6330] hover:underline"
                      >
                        Open full page content editor →
                      </a>
                      <button
                        type="button"
                        onClick={saveSite}
                        disabled={busy === 'site'}
                        className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#1D2B4F] hover:bg-[#2a3d6e] text-white text-[11px] font-semibold disabled:opacity-50"
                      >
                        {busy === 'site' ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : null}
                        Save Website
                      </button>
                    </div>
                  </div>
                )}

                {pane === 'features' && (
                  <div className="space-y-3">
                    <p className="text-[10px] text-gray-500">
                      Choose which modules this client sees in its dashboard sidebar. Changes apply on the client&apos;s next page load.
                    </p>
                    <a
                      href="/admin/clients?tab=modules"
                      className="inline-flex items-center gap-1 text-[10px] font-semibold text-[#EE6330] hover:underline"
                    >
                      Assign to entire clients or individual clients →
                    </a>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      {modules.map((m) => {
                        const on = featDraft.includes(m.module_key);
                        return (
                          <button
                            key={m.module_key}
                            type="button"
                            onClick={() =>
                              setFeatDraft((prev) =>
                                prev.includes(m.module_key)
                                  ? prev.filter((k) => k !== m.module_key)
                                  : [...prev, m.module_key]
                              )
                            }
                            className={`flex items-center justify-between gap-2 px-3 py-2 rounded-lg border text-left ${
                              on ? 'border-emerald-300 bg-emerald-50' : 'border-orange-100 bg-white'
                            }`}
                          >
                            <div className="min-w-0">
                              <div className="text-xs font-semibold text-[#1D2B4F] truncate">{m.label}</div>
                              <div className="text-[9px] text-gray-500 truncate">
                                {m.group_label} · {m.path}
                              </div>
                            </div>
                            <span
                              className={`w-8 h-4 rounded-full relative shrink-0 transition ${
                                on ? 'bg-emerald-500' : 'bg-gray-300'
                              }`}
                            >
                              <span
                                className={`absolute top-0.5 w-3 h-3 rounded-full bg-white transition ${
                                  on ? 'left-4' : 'left-0.5'
                                }`}
                              />
                            </span>
                          </button>
                        );
                      })}
                    </div>
                    <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                      <div className="flex gap-1.5">
                        <button
                          type="button"
                          onClick={() => setFeatDraft(modules.map((m) => m.module_key))}
                          className="px-2.5 py-1.5 rounded-lg border border-orange-200 text-[10px] font-semibold text-[#1D2B4F] hover:bg-[#FFF7ED]"
                        >
                          Enable all
                        </button>
                        <button
                          type="button"
                          onClick={() => setFeatDraft(modules.filter((m) => m.default_enabled).map((m) => m.module_key))}
                          className="px-2.5 py-1.5 rounded-lg border border-orange-200 text-[10px] font-semibold text-[#1D2B4F] hover:bg-[#FFF7ED]"
                        >
                          Recommended
                        </button>
                      </div>
                      <button
                        type="button"
                        onClick={saveFeatures}
                        disabled={busy === 'features'}
                        className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#1D2B4F] hover:bg-[#2a3d6e] text-white text-[11px] font-semibold disabled:opacity-50"
                      >
                        {busy === 'features' ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : null}
                        Save Features ({featDraft.length})
                      </button>
                    </div>
                  </div>
                )}

                {pane === 'users' && (
                  <div className="space-y-3">
                    <div className="flex items-center justify-between">
                      <div className="text-[10px] text-gray-500">
                        {selected.users.length} accounts · owner login is the school email
                      </div>
                      <button
                        type="button"
                        onClick={() =>
                          setUserForm({
                            name: '',
                            email: '',
                            password: '',
                            phone: '',
                            subject: '',
                            role_label: 'teacher',
                          })
                        }
                        className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-[#1D2B4F] text-white text-[11px] font-semibold"
                      >
                        <UserPlus className="w-3 h-3" /> Add User
                      </button>
                    </div>

                    <div className="rounded-xl border border-orange-100 overflow-hidden divide-y divide-orange-50">
                      {selected.users.map((u) => (
                        <div key={u.user_key} className="px-3 py-2 flex flex-wrap items-center gap-2">
                          <div className="min-w-0 flex-1">
                            <div className="text-xs font-semibold text-[#1D2B4F] truncate">
                              {u.name}
                              {u.is_owner && (
                                <span className="ml-1 text-[9px] px-1 py-0.5 rounded bg-amber-50 text-amber-700 font-bold">
                                  OWNER
                                </span>
                              )}
                            </div>
                            <div className="text-[10px] text-gray-500 truncate">
                              {u.email}
                              {u.phone ? ` · ${u.phone}` : ''} · {u.department || 'General'}
                            </div>
                          </div>
                          {u.is_owner ? (
                            <span className="text-[10px] font-semibold text-gray-500">Owner</span>
                          ) : (
                            <>
                              <select
                                value={u.designation}
                                onChange={(e) => changeUserRole(u, e.target.value)}
                                className="px-2 py-1 text-[10px] border border-orange-200/80 rounded-lg bg-white"
                              >
                                {ROLE_OPTIONS.map((r) => (
                                  <option key={r.id} value={r.id}>
                                    {r.label}
                                  </option>
                                ))}
                              </select>
                              <button
                                type="button"
                                onClick={() => toggleUser(u)}
                                className={`px-2 py-1 rounded-lg text-[10px] font-semibold ${
                                  u.is_active
                                    ? 'bg-emerald-50 text-emerald-700'
                                    : 'bg-rose-50 text-rose-700'
                                }`}
                              >
                                {u.is_active ? 'Active' : 'Disabled'}
                              </button>
                              <button
                                type="button"
                                onClick={() => setEditUser({ ...u, subject: u.subject ?? u.department ?? '', password: '' })}
                                title="Edit name, phone, designation"
                                className="p-1 rounded-lg text-gray-400 hover:text-[#1D2B4F] hover:bg-[#FFF7ED]"
                              >
                                <Pencil className="w-3 h-3" />
                              </button>
                              <button
                                type="button"
                                onClick={() => resetUserPassword(u)}
                                title="Reset password"
                                className="p-1 rounded-lg text-gray-400 hover:text-[#EE6330] hover:bg-[#FFF7ED]"
                              >
                                <KeyRound className="w-3 h-3" />
                              </button>
                              <button
                                type="button"
                                onClick={() => deleteUser(u)}
                                className="p-1 rounded-lg text-gray-400 hover:text-rose-600 hover:bg-rose-50"
                              >
                                <Trash2 className="w-3 h-3" />
                              </button>
                            </>
                          )}
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      )}

      {/* New Client modal */}
      {newOpen && (
        <div className="fixed inset-0 z-[70] bg-black/40 flex items-center justify-center p-4">
          <form
            onSubmit={createClient}
            className="bg-white rounded-2xl shadow-xl w-full max-w-lg p-5 space-y-3 max-h-[90vh] overflow-y-auto"
          >
            <div className="flex items-center justify-between">
              <div>
                <div className="text-sm font-bold text-[#1D2B4F]">New Client School</div>
                <div className="text-[10px] text-gray-500">Creates the school and its owner login in one step.</div>
              </div>
              <button type="button" onClick={() => setNewOpen(false)} className="text-gray-400 hover:text-gray-700">
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              {[
                ['school_name', 'School Name *', 'Delhi Public School'],
                ['owner_name', 'Owner / Principal *', 'Dr. Meera Sharma'],
                ['email', 'Owner Login Email *', 'owner@school.edu.in'],
                ['phone', 'Phone', '9811004401'],
                ['city', 'City', 'New Delhi'],
                ['password', 'Password (optional)', 'auto-generated'],
              ].map(([key, label, ph]) => (
                <label key={key} className="block">
                  <span className="text-[10px] font-bold uppercase tracking-wide text-gray-500">{label}</span>
                  <input
                    value={newForm[key] || ''}
                    onChange={(e) => setNewForm((f) => ({ ...f, [key]: e.target.value }))}
                    placeholder={ph}
                    className="mt-1 w-full px-3 py-2 text-xs border border-orange-200/80 rounded-lg focus:outline-none focus:border-[#F59E0B]"
                  />
                </label>
              ))}
              <label className="block">
                <span className="text-[10px] font-bold uppercase tracking-wide text-gray-500">Board</span>
                <select
                  value={newForm.board}
                  onChange={(e) => setNewForm((f) => ({ ...f, board: e.target.value }))}
                  className="mt-1 w-full px-3 py-2 text-xs border border-orange-200/80 rounded-lg bg-white"
                >
                  {BOARDS.map((b) => (
                    <option key={b} value={b}>
                      {b}
                    </option>
                  ))}
                </select>
              </label>
            </div>
            <div className="flex justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setNewOpen(false)}
                className="px-3 py-2 rounded-lg border border-gray-200 text-xs font-semibold text-gray-600"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={busy === 'create'}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#EE6330] hover:bg-[#d95526] text-white text-xs font-semibold disabled:opacity-50"
              >
                {busy === 'create' ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Plus className="w-3.5 h-3.5" />}
                Create Client
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Add user modal */}
      {userForm && (
        <div className="fixed inset-0 z-[70] bg-black/40 flex items-center justify-center p-4">
          <form
            onSubmit={createUser}
            className="bg-white rounded-2xl shadow-xl w-full max-w-md p-5 space-y-3"
          >
            <div className="flex items-center justify-between">
              <div className="text-sm font-bold text-[#1D2B4F]">Add User — {selected?.school_name}</div>
              <button type="button" onClick={() => setUserForm(null)} className="text-gray-400 hover:text-gray-700">
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              {[
                ['name', 'Full Name *', 'Neha Gupta'],
                ['email', 'Login Email *', 'neha@school.in'],
                ['password', 'Password *', 'min 6 chars'],
                ['phone', 'Phone', '9811004402'],
                ['subject', 'Subject / Dept', 'Mathematics'],
              ].map(([key, label, ph]) => (
                <label key={key} className="block">
                  <span className="text-[10px] font-bold uppercase tracking-wide text-gray-500">{label}</span>
                  <input
                    value={userForm[key] || ''}
                    onChange={(e) => setUserForm((f) => ({ ...f, [key]: e.target.value }))}
                    placeholder={ph}
                    className="mt-1 w-full px-3 py-2 text-xs border border-orange-200/80 rounded-lg focus:outline-none focus:border-[#F59E0B]"
                  />
                </label>
              ))}
              <label className="block">
                <span className="text-[10px] font-bold uppercase tracking-wide text-gray-500">Designation</span>
                <select
                  value={userForm.role_label}
                  onChange={(e) => setUserForm((f) => ({ ...f, role_label: e.target.value }))}
                  className="mt-1 w-full px-3 py-2 text-xs border border-orange-200/80 rounded-lg bg-white"
                >
                  {ROLE_OPTIONS.map((r) => (
                    <option key={r.id} value={r.id}>
                      {r.label}
                    </option>
                  ))}
                </select>
              </label>
            </div>
            <div className="flex justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setUserForm(null)}
                className="px-3 py-2 rounded-lg border border-gray-200 text-xs font-semibold text-gray-600"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={busy === 'user'}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#1D2B4F] text-white text-xs font-semibold disabled:opacity-50"
              >
                {busy === 'user' ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <UserPlus className="w-3.5 h-3.5" />}
                Add User
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Edit user modal */}
      {editUser && (
        <div className="fixed inset-0 z-[70] bg-black/40 flex items-center justify-center p-4">
          <form
            onSubmit={saveUserEdit}
            className="bg-white rounded-2xl shadow-xl w-full max-w-md p-5 space-y-3"
          >
            <div className="flex items-center justify-between">
              <div>
                <div className="text-sm font-bold text-[#1D2B4F]">Edit User — {editUser.name}</div>
                <div className="text-[10px] text-gray-500">{editUser.email}</div>
              </div>
              <button type="button" onClick={() => setEditUser(null)} className="text-gray-400 hover:text-gray-700">
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              {[
                ['name', 'Full Name *', 'Neha Gupta'],
                ['phone', 'Phone', '9811004402'],
                ['subject', 'Subject / Dept', 'Mathematics'],
                ['password', 'New Password (optional)', 'leave blank to keep'],
              ].map(([key, label, ph]) => (
                <label key={key} className="block">
                  <span className="text-[10px] font-bold uppercase tracking-wide text-gray-500">{label}</span>
                  <input
                    value={editUser[key] || ''}
                    onChange={(e) => setEditUser((f) => ({ ...f, [key]: e.target.value }))}
                    placeholder={ph}
                    className="mt-1 w-full px-3 py-2 text-xs border border-orange-200/80 rounded-lg focus:outline-none focus:border-[#F59E0B]"
                  />
                </label>
              ))}
              <label className="block sm:col-span-2">
                <span className="text-[10px] font-bold uppercase tracking-wide text-gray-500">Designation</span>
                <select
                  value={editUser.designation}
                  onChange={(e) => setEditUser((f) => ({ ...f, designation: e.target.value }))}
                  className="mt-1 w-full px-3 py-2 text-xs border border-orange-200/80 rounded-lg bg-white"
                >
                  {ROLE_OPTIONS.filter((r) => r.id !== 'owner').map((r) => (
                    <option key={r.id} value={r.id}>
                      {r.label}
                    </option>
                  ))}
                </select>
              </label>
            </div>
            <div className="flex justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setEditUser(null)}
                className="px-3 py-2 rounded-lg border border-gray-200 text-xs font-semibold text-gray-600"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={busy === 'edituser'}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#1D2B4F] text-white text-xs font-semibold disabled:opacity-50"
              >
                {busy === 'edituser' ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Pencil className="w-3.5 h-3.5" />}
                Save Changes
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Credentials modal */}
      {credentials && (
        <div className="fixed inset-0 z-[80] bg-black/40 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl shadow-xl w-full max-w-md p-5 space-y-3">
            <div className="flex items-center justify-between">
              <div className="text-sm font-bold text-[#1D2B4F] flex items-center gap-1.5">
                <Mail className="w-4 h-4 text-[#EE6330]" /> {credentials.title}
              </div>
              <button type="button" onClick={() => setCredentials(null)} className="text-gray-400 hover:text-gray-700">
                <X className="w-4 h-4" />
              </button>
            </div>
            <p className="text-[11px] text-gray-600">{credentials.message}</p>
            <div className="rounded-xl border border-orange-100 bg-[#FFFDF9] p-3 space-y-2 text-xs">
              {[
                ['Login Email', credentials.login_email],
                ['Password', credentials.temp_password],
              ].map(([label, value]) => (
                <div key={label} className="flex items-center justify-between gap-2">
                  <span className="text-[10px] font-bold uppercase tracking-wide text-gray-500">{label}</span>
                  <div className="flex items-center gap-1">
                    <code className="font-mono text-[11px] text-[#1D2B4F]">{value || '—'}</code>
                    {value && (
                      <button
                        type="button"
                        onClick={() => copyText(value)}
                        className="text-gray-400 hover:text-[#EE6330]"
                      >
                        <Copy className="w-3 h-3" />
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
            <div className="flex justify-end">
              <button
                type="button"
                onClick={() => setCredentials(null)}
                className="px-4 py-2 rounded-lg bg-[#1D2B4F] text-white text-xs font-semibold"
              >
                Done
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
