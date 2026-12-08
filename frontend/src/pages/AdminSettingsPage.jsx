import React, { useEffect, useMemo, useState } from 'react';
import { Navigate } from 'react-router-dom';
import {
  Database,
  Download,
  KeyRound,
  Loader2,
  Lock,
  Plus,
  RefreshCw,
  Shield,
  ShieldCheck,
  Trash2,
  UserPlus,
  Users,
} from 'lucide-react';
import { toast } from 'sonner';
import { apiFetch } from '../api/client';
import RolesEditor from '../components/admin/RolesEditor';
import { useAuth } from '../context/AuthContext';
import { SkeletonLine, SkeletonList } from '../components/ui/Loading';

const PERM_LABELS = [
  { key: 'manage_schools', label: 'Clients & Schools' },
  { key: 'manage_saas_website', label: 'Platform Website' },
  { key: 'manage_billing', label: 'Billing & Subscriptions' },
  { key: 'manage_themes', label: 'Themes & Templates' },
  { key: 'manage_ai_studio', label: 'AI Studio' },
  { key: 'manage_automation', label: 'Automation & Emails' },
  { key: 'manage_domains', label: 'Domains & SSL' },
  { key: 'manage_leads', label: 'Demo Leads' },
  { key: 'manage_security', label: 'Security & Audit' },
  { key: 'manage_team', label: 'Team Access' },
  { key: 'manage_db', label: 'DB Backup' },
];

const ALL_KEYS = PERM_LABELS.map((p) => p.key);

function presetPerms(keys) {
  return Object.fromEntries(ALL_KEYS.map((k) => [k, keys.includes(k)]));
}

const ROLE_PRESETS = {
  manager: {
    label: 'Manager',
    perms: presetPerms(ALL_KEYS.filter((k) => !['manage_team', 'manage_db', 'manage_security'].includes(k))),
  },
  editor: {
    label: 'Editor',
    perms: presetPerms(['manage_saas_website', 'manage_leads', 'manage_themes', 'manage_ai_studio']),
  },
  support: { label: 'Support', perms: presetPerms(['manage_schools', 'manage_leads']) },
  viewer: { label: 'Viewer', perms: presetPerms(['manage_schools']) },
};

const inputClass =
  'px-3 py-2 rounded-xl border border-orange-200/80 text-xs text-[#1D2B4F] focus:outline-none focus:border-[#F59E0B]';

export default function AdminSettingsPage() {
  const { school, hasPermission } = useAuth();
  const perms = school?.permissions || {};
  const canTeam = school?.account_type === 'owner' || perms.manage_team;
  const canDb = school?.account_type === 'owner' || perms.manage_db;
  const allowed = hasPermission('platform.team.manage');

  const [tab, setTab] = useState(canTeam ? 'team' : 'database');
  const [team, setTeam] = useState([]);
  const [platformRoles, setPlatformRoles] = useState([]);
  const [dbInfo, setDbInfo] = useState(null);
  const [loading, setLoading] = useState(true);
  const [creating, setCreating] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [busyMember, setBusyMember] = useState('');
  const [resetFor, setResetFor] = useState(null);
  const [resetPassword, setResetPassword] = useState('');

  const [form, setForm] = useState({
    name: '',
    email: '',
    password: '',
    role_label: 'manager',
    role_id: '',
    permissions: { ...ROLE_PRESETS.manager.perms },
  });

  const [pwd, setPwd] = useState({ current_password: '', new_password: '' });
  const [savingPwd, setSavingPwd] = useState(false);

  useEffect(() => {
    if (!allowed) return;
    loadData();
  }, [allowed]);

  const activePermCount = useMemo(
    () => PERM_LABELS.filter((p) => form.permissions[p.key]).length,
    [form.permissions],
  );

  if (!allowed) {
    return <Navigate to="/dashboard" replace />;
  }

  async function loadData(silent = false) {
    if (!silent) setLoading(true);
    try {
      const tasks = [];
      if (canTeam) {
        tasks.push(
          apiFetch('/website/admin/team').then((r) => {
            setTeam(r.items || []);
            setPlatformRoles(r.roles || []);
          }),
        );
      }
      if (canDb) tasks.push(apiFetch('/website/admin/db-overview').then((r) => setDbInfo(r)));
      await Promise.all(tasks);
    } catch (err) {
      toast.error(err.message || 'Failed to load settings');
    } finally {
      setLoading(false);
    }
  }

  function applyRolePreset(roleKey) {
    setForm((prev) => ({
      ...prev,
      role_label: roleKey,
      permissions: { ...(ROLE_PRESETS[roleKey]?.perms || ROLE_PRESETS.manager.perms) },
    }));
  }

  function toggleFormPerm(key) {
    setForm((prev) => ({
      ...prev,
      permissions: { ...prev.permissions, [key]: !prev.permissions[key] },
    }));
  }

  async function handleAddMember(e) {
    e.preventDefault();
    if (!form.name.trim() || !form.email.trim() || form.password.length < 6) {
      toast.error('Enter name, valid email, and password (6+ chars).');
      return;
    }
    setCreating(true);
    try {
      const created = await apiFetch('/website/admin/team', {
        method: 'POST',
        body: JSON.stringify({
          name: form.name,
          email: form.email,
          password: form.password,
          role_label: form.role_label,
          role_id: form.role_id ? Number(form.role_id) : null,
          permissions: form.permissions,
        }),
      });
      setTeam((prev) => [created, ...prev]);
      setForm({
        name: '',
        email: '',
        password: '',
        role_label: 'manager',
        role_id: '',
        permissions: { ...ROLE_PRESETS.manager.perms },
      });
      toast.success(`${created.name} added to team`);
    } catch (err) {
      toast.error(err.message || 'Failed to add member');
    } finally {
      setCreating(false);
    }
  }

  async function patchMember(id, payload, successMessage) {
    setBusyMember(String(id));
    try {
      const res = await apiFetch(`/website/admin/team/${id}`, {
        method: 'PUT',
        body: JSON.stringify(payload),
      });
      setTeam((prev) => prev.map((m) => (m.id === id ? res : m)));
      if (successMessage) toast.success(successMessage);
      return res;
    } catch (err) {
      toast.error(err.message || 'Update failed');
      return null;
    } finally {
      setBusyMember('');
    }
  }

  function handleToggleMemberPerm(member, permKey) {
    patchMember(member.id, { permissions: { ...member.permissions, [permKey]: !member.permissions[permKey] } }, 'Access updated');
  }

  function handleToggleActive(member) {
    patchMember(member.id, { is_active: !member.is_active }, member.is_active ? 'Account disabled' : 'Account enabled');
  }

  function handleBindRole(member, roleId) {
    patchMember(member.id, { role_id: roleId ? Number(roleId) : null }, roleId ? 'Role bound' : 'Role unbound');
  }

  async function handleResetPassword(e) {
    e.preventDefault();
    if (!resetFor || resetPassword.length < 6) {
      toast.error('Password must be at least 6 characters.');
      return;
    }
    const res = await patchMember(resetFor.id, { password: resetPassword }, 'Password reset');
    if (res) {
      setResetFor(null);
      setResetPassword('');
    }
  }

  async function handleDeleteMember(member) {
    if (!window.confirm(`Remove ${member.name} (${member.email})?`)) return;
    setBusyMember(String(member.id));
    try {
      await apiFetch(`/website/admin/team/${member.id}`, { method: 'DELETE' });
      setTeam((prev) => prev.filter((m) => m.id !== member.id));
      toast.success('Member removed');
    } catch (err) {
      toast.error(err.message || 'Delete failed');
    } finally {
      setBusyMember('');
    }
  }

  async function handleExportBackup() {
    setExporting(true);
    try {
      const data = await apiFetch('/website/admin/db-backup');
      const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `eduvault-backup-${new Date().toISOString().slice(0, 10)}.json`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      toast.success('Database JSON backup downloaded');
    } catch (err) {
      toast.error(err.message || 'Backup failed');
    } finally {
      setExporting(false);
    }
  }

  async function handlePasswordUpdate(e) {
    e.preventDefault();
    if (pwd.new_password.length < 6) {
      toast.error('New password must be at least 6 characters.');
      return;
    }
    setSavingPwd(true);
    try {
      await apiFetch('/auth/change-password', {
        method: 'POST',
        body: JSON.stringify(pwd),
      });
      setPwd({ current_password: '', new_password: '' });
      toast.success('Password updated');
    } catch (err) {
      toast.error(err.message || 'Could not update password');
    } finally {
      setSavingPwd(false);
    }
  }

  const TABS = [
    canTeam && { id: 'team', label: 'Team & Access', icon: Users },
    canTeam && { id: 'roles', label: 'Roles & Permissions', icon: ShieldCheck },
    { id: 'account', label: 'Account Security', icon: KeyRound },
    canDb && { id: 'database', label: 'Database', icon: Database },
  ].filter(Boolean);

  return (
    <div className="p-6 max-w-6xl mx-auto">
      {/* Sticky console header with the connected sub-navigation */}
      <div className="sticky top-0 z-20 -mx-6 px-6 pt-1 pb-3 bg-[#FFFDF9]/95 backdrop-blur border-b border-orange-100">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-xl font-bold text-[#1D2B4F]">Team &amp; Settings</h1>
            <p className="text-[11px] text-gray-500">Access, roles, security and database in one console</p>
          </div>
          <button
            type="button"
            onClick={() => loadData()}
            className="inline-flex items-center gap-1.5 rounded-full border border-orange-200 bg-white px-3 py-1.5 text-xs font-semibold text-[#1D2B4F] hover:bg-[#FFF7ED] hover:text-[#EE6330] transition"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} /> Refresh
          </button>
        </div>

        <div className="mt-3 flex flex-wrap gap-1.5 rounded-2xl border border-orange-100 bg-white p-1.5 shadow-sm">
          {TABS.map((item) => {
            const Icon = item.icon;
            const isActive = tab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setTab(item.id)}
                className={`inline-flex flex-1 sm:flex-none items-center justify-center gap-2 rounded-xl px-3.5 py-2 text-xs font-semibold transition ${
                  isActive
                    ? 'bg-gradient-to-r from-[#F59E0B] to-[#EE6330] text-white shadow-sm'
                    : 'text-[#1D2B4F] hover:bg-[#FFF7ED] hover:text-[#EE6330]'
                }`}
              >
                <Icon className="w-4 h-4" />
                {item.label}
              </button>
            );
          })}
        </div>
      </div>

      <div className="mt-5 space-y-5">
        {tab === 'roles' && canTeam && <RolesEditor platformOnly />}

        {tab === 'team' && canTeam && (
          <>
            {/* Add Team Member */}
            <form
              onSubmit={handleAddMember}
              className="bg-white border border-orange-100 rounded-2xl p-5 space-y-4 shadow-sm"
            >
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2 text-sm font-bold text-[#1D2B4F]">
                  <UserPlus className="w-4 h-4 text-[#EE6330]" /> Add Team Member
                </div>
                <span className="text-[10px] font-semibold text-slate-400">
                  {activePermCount}/{PERM_LABELS.length} permissions
                </span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                <input
                  type="text"
                  required
                  placeholder="Full Name*"
                  value={form.name}
                  onChange={(e) => setForm({ ...form, name: e.target.value })}
                  className={inputClass}
                />
                <input
                  type="email"
                  required
                  placeholder="Work Email*"
                  value={form.email}
                  onChange={(e) => setForm({ ...form, email: e.target.value })}
                  className={inputClass}
                />
                <input
                  type="password"
                  required
                  minLength={6}
                  placeholder="Password (6+ chars)*"
                  value={form.password}
                  onChange={(e) => setForm({ ...form, password: e.target.value })}
                  className={inputClass}
                />
                <select
                  value={form.role_label}
                  onChange={(e) => applyRolePreset(e.target.value)}
                  className={`${inputClass} bg-white font-semibold`}
                >
                  {Object.entries(ROLE_PRESETS).map(([k, v]) => (
                    <option key={k} value={k}>
                      Preset: {v.label}
                    </option>
                  ))}
                </select>
              </div>

              {platformRoles.length > 0 && (
                <label className="block text-[11px] font-semibold text-slate-600">
                  Bind platform role (overrides the preset chips below)
                  <select
                    value={form.role_id}
                    onChange={(e) => setForm({ ...form, role_id: e.target.value })}
                    className={`${inputClass} mt-1 w-full bg-white`}
                  >
                    <option value="">No role binding · use preset chips</option>
                    {platformRoles.map((role) => (
                      <option key={role.id} value={role.id}>
                        {role.name} ({role.slug})
                      </option>
                    ))}
                  </select>
                </label>
              )}

              <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                <div className="flex flex-wrap items-center gap-1.5">
                  {PERM_LABELS.map((p) => {
                    const on = Boolean(form.permissions[p.key]);
                    return (
                      <button
                        key={p.key}
                        type="button"
                        onClick={() => toggleFormPerm(p.key)}
                        className={`px-2.5 py-1 rounded-full text-[11px] font-semibold border transition ${
                          on
                            ? 'bg-[#FFF7ED] border-[#F59E0B] text-[#EE6330]'
                            : 'bg-gray-50 border-gray-200 text-gray-500 hover:bg-gray-100'
                        }`}
                      >
                        {on ? '✓ ' : '+ '}
                        {p.label}
                      </button>
                    );
                  })}
                </div>

                <button
                  type="submit"
                  disabled={creating}
                  className="inline-flex items-center gap-1.5 px-5 py-2 rounded-full bg-gradient-to-r from-[#F59E0B] to-[#EE6330] text-white text-xs font-semibold shadow-sm hover:opacity-95 disabled:opacity-50 transition"
                >
                  {creating ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Plus className="w-3.5 h-3.5" />}
                  {creating ? 'Adding…' : 'Create Access'}
                </button>
              </div>
            </form>

            {/* Team List */}
            <div className="bg-white border border-orange-100 rounded-2xl shadow-sm overflow-hidden">
              <div className="px-5 py-3.5 border-b border-orange-100 flex items-center justify-between">
                <span className="text-sm font-bold text-[#1D2B4F] flex items-center gap-2">
                  <Shield className="w-4 h-4 text-[#EE6330]" /> Team Members ({team.length})
                </span>
                <span className="text-[11px] text-gray-500">Click chips to toggle permissions</span>
              </div>

              {loading && team.length === 0 ? (
                <SkeletonList rows={4} />
              ) : team.length === 0 ? (
                <div className="px-5 py-8 text-center text-xs text-gray-500">
                  No team members yet. Add a Manager, Editor or Support user above.
                </div>
              ) : (
                <div className="divide-y divide-orange-100/80">
                  {team.map((m) => (
                    <div
                      key={m.id}
                      className={`p-4 sm:px-5 flex flex-col lg:flex-row lg:items-start justify-between gap-3 ${
                        busyMember === String(m.id) ? 'opacity-60' : 'hover:bg-[#FFFDF9]'
                      }`}
                    >
                      <div className="min-w-0 space-y-2">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-bold text-sm text-[#1D2B4F]">{m.name}</span>
                          <span className="px-2 py-0.5 rounded-full bg-[#FFF7ED] border border-[#FED7AA] text-[#EE6330] text-[10px] font-bold uppercase">
                            {m.role?.name || m.role_label}
                          </span>
                          {m.role?.is_system && (
                            <span className="inline-flex items-center gap-1 rounded-full bg-slate-100 px-1.5 py-0.5 text-[9px] font-bold text-slate-500">
                              <Lock className="w-2.5 h-2.5" /> system
                            </span>
                          )}
                          <span className="text-xs text-gray-500 font-mono break-all">{m.email}</span>
                        </div>

                        <div className="flex flex-wrap gap-1.5">
                          {PERM_LABELS.map((p) => {
                            const on = Boolean(m.permissions?.[p.key]);
                            return (
                              <button
                                key={p.key}
                                type="button"
                                onClick={() => handleToggleMemberPerm(m, p.key)}
                                className={`px-2.5 py-0.5 rounded-full text-[10px] font-semibold border transition ${
                                  on
                                    ? 'bg-emerald-50 border-emerald-200 text-emerald-700'
                                    : 'bg-gray-50 border-gray-200 text-gray-400 hover:text-gray-600'
                                }`}
                              >
                                {on ? '✓ ' : ''}
                                {p.label}
                              </button>
                            );
                          })}
                        </div>

                        {platformRoles.length > 0 && (
                          <label className="flex items-center gap-1.5 text-[10px] font-semibold text-slate-500">
                            Role binding
                            <select
                              value={m.role_id || ''}
                              onChange={(e) => handleBindRole(m, e.target.value)}
                              className="rounded-md border border-orange-200/80 bg-white px-1.5 py-1 text-[10px] font-normal text-[#1D2B4F] focus:outline-none focus:border-[#F59E0B]"
                            >
                              <option value="">None (preset only)</option>
                              {platformRoles.map((role) => (
                                <option key={role.id} value={role.id}>
                                  {role.name}
                                </option>
                              ))}
                            </select>
                          </label>
                        )}
                      </div>

                      <div className="flex items-center gap-2 shrink-0">
                        <button
                          type="button"
                          onClick={() => {
                            setResetFor(m);
                            setResetPassword('');
                          }}
                          className="p-2 rounded-full text-slate-500 hover:bg-slate-100 transition"
                          title="Reset password"
                        >
                          <KeyRound className="w-4 h-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => handleToggleActive(m)}
                          className={`px-3 py-1.5 rounded-full text-xs font-semibold border transition ${
                            m.is_active
                              ? 'bg-emerald-50 border-emerald-200 text-emerald-700'
                              : 'bg-rose-50 border-rose-200 text-rose-600'
                          }`}
                        >
                          {m.is_active ? 'Active' : 'Disabled'}
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDeleteMember(m)}
                          className="p-2 rounded-full text-rose-500 hover:bg-rose-50 transition"
                          title="Remove Member"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </>
        )}

        {/* ACCOUNT SECURITY */}
        {tab === 'account' && (
          <form
            onSubmit={handlePasswordUpdate}
            className="bg-white border border-orange-100 rounded-2xl p-5 space-y-4 shadow-sm"
          >
            <div className="flex items-center gap-2 text-sm font-bold text-[#1D2B4F]">
              <KeyRound className="w-4 h-4 text-[#EE6330]" /> Change your password
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 items-end">
              <input
                type="password"
                required
                placeholder="Current Password*"
                value={pwd.current_password}
                onChange={(e) => setPwd({ ...pwd, current_password: e.target.value })}
                className={inputClass}
              />
              <input
                type="password"
                required
                minLength={6}
                placeholder="New Password (6+ chars)*"
                value={pwd.new_password}
                onChange={(e) => setPwd({ ...pwd, new_password: e.target.value })}
                className={inputClass}
              />
              <button
                type="submit"
                disabled={savingPwd}
                className="px-5 py-2 rounded-full bg-[#1D2B4F] hover:bg-[#EE6330] text-white text-xs font-semibold transition disabled:opacity-50"
              >
                {savingPwd ? 'Updating…' : 'Update Password'}
              </button>
            </div>
            <p className="text-[11px] text-slate-500">
              Signing keys, sessions and impersonation audit live in{' '}
              <a href="/admin/security" className="font-semibold text-[#EE6330] hover:underline">
                Security &amp; Audit
              </a>
              .
            </p>
          </form>
        )}

        {/* DATABASE */}
        {tab === 'database' && canDb && (
          <div className="bg-white border border-orange-100 rounded-2xl p-5 space-y-4 shadow-sm">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-sm font-bold text-[#1D2B4F] flex items-center gap-2">
                  <Database className="w-4 h-4 text-[#EE6330]" /> Database
                </h2>
                <p className="text-[11px] text-gray-500 mt-0.5">
                  {dbInfo ? (
                    `${dbInfo.engine} · ${dbInfo.size_kb} KB`
                  ) : (
                    <SkeletonLine as="span" w="w-24" h="h-2.5" className="mt-1 inline-block align-middle" />
                  )}
                </p>
              </div>
              <button
                type="button"
                onClick={handleExportBackup}
                disabled={exporting || !dbInfo}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full bg-gradient-to-r from-[#F59E0B] to-[#EE6330] text-white text-xs font-semibold shadow-sm hover:opacity-95 disabled:opacity-50 transition"
              >
                {exporting ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Download className="w-3.5 h-3.5" />}
                {exporting ? 'Exporting…' : 'Export Backup (JSON)'}
              </button>
            </div>

            {dbInfo && (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead>
                    <tr className="border-b border-gray-100 text-[10px] uppercase tracking-wider text-gray-400">
                      <th className="py-2 pr-3 font-bold">Table</th>
                      <th className="py-2 pl-3 font-bold text-right">Rows</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-gray-50">
                    {Object.entries(dbInfo.tables || {}).map(([name, count]) => (
                      <tr key={name}>
                        <td className="py-1.5 pr-3 capitalize text-gray-600">{name.replace('_', ' ')}</td>
                        <td className="py-1.5 pl-3 text-right font-semibold text-[#1D2B4F]">{count}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Password reset dialog */}
      {resetFor && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4">
          <form
            onSubmit={handleResetPassword}
            className="w-full max-w-sm rounded-2xl bg-white p-5 shadow-xl space-y-3"
          >
            <div className="text-sm font-bold text-[#1D2B4F] flex items-center gap-2">
              <KeyRound className="w-4 h-4 text-[#EE6330]" /> Reset password
            </div>
            <p className="text-[11px] text-slate-500">
              {resetFor.name} · <span className="font-mono">{resetFor.email}</span>
            </p>
            <input
              type="password"
              autoFocus
              minLength={6}
              placeholder="New password (6+ chars)"
              value={resetPassword}
              onChange={(e) => setResetPassword(e.target.value)}
              className={`${inputClass} w-full`}
            />
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => {
                  setResetFor(null);
                  setResetPassword('');
                }}
                className="rounded-full border border-slate-200 px-3 py-1.5 text-[11px] font-semibold text-slate-600 hover:bg-slate-50"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={busyMember === String(resetFor.id)}
                className="rounded-full bg-gradient-to-r from-[#F59E0B] to-[#EE6330] px-3.5 py-1.5 text-[11px] font-semibold text-white disabled:opacity-60"
              >
                {busyMember === String(resetFor.id) ? 'Saving…' : 'Set password'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
