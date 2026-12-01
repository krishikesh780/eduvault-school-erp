import React, { useEffect, useState } from 'react';
import { Navigate } from 'react-router-dom';
import {
  Database,
  Download,
  KeyRound,
  Plus,
  RefreshCw,
  Shield,
  Trash2,
  UserPlus,
  Users,
} from 'lucide-react';
import { toast } from 'sonner';
import { apiFetch } from '../api/client';
import { useAuth } from '../context/AuthContext';

const PERM_LABELS = [
  { key: 'manage_saas_website', label: 'My Website' },
  { key: 'manage_schools', label: 'Client Schools' },
  { key: 'manage_domains', label: 'Domains & SSL' },
  { key: 'manage_leads', label: 'Demo Leads' },
  { key: 'manage_team', label: 'Team Access' },
  { key: 'manage_db', label: 'DB Backup' },
];

const ROLE_PRESETS = {
  manager: {
    label: 'Manager',
    perms: {
      manage_saas_website: true,
      manage_schools: true,
      manage_domains: true,
      manage_leads: true,
      manage_team: false,
      manage_db: false,
    },
  },
  editor: {
    label: 'Editor',
    perms: {
      manage_saas_website: true,
      manage_schools: false,
      manage_domains: false,
      manage_leads: true,
      manage_team: false,
      manage_db: false,
    },
  },
  support: {
    label: 'Support',
    perms: {
      manage_saas_website: false,
      manage_schools: true,
      manage_domains: false,
      manage_leads: true,
      manage_team: false,
      manage_db: false,
    },
  },
  viewer: {
    label: 'Viewer',
    perms: {
      manage_saas_website: false,
      manage_schools: true,
      manage_domains: false,
      manage_leads: false,
      manage_team: false,
      manage_db: false,
    },
  },
};

export default function AdminSettingsPage() {
  const { school } = useAuth();
  const perms = school?.permissions || {};
  const canTeam = school?.account_type === 'owner' || perms.manage_team;
  const canDb = school?.account_type === 'owner' || perms.manage_db;

  const [tab, setTab] = useState(canTeam ? 'team' : 'database');
  const [team, setTeam] = useState([]);
  const [dbInfo, setDbInfo] = useState(null);
  const [loading, setLoading] = useState(true);
  const [creating, setCreating] = useState(false);
  const [exporting, setExporting] = useState(false);

  const [form, setForm] = useState({
    name: '',
    email: '',
    password: '',
    role_label: 'manager',
    permissions: { ...ROLE_PRESETS.manager.perms },
  });

  const [pwd, setPwd] = useState({ current_password: '', new_password: '' });
  const [savingPwd, setSavingPwd] = useState(false);

  useEffect(() => {
    if (school?.role !== 'super_admin') return;
    loadData();
  }, [school?.role]);

  if (school?.role !== 'super_admin') {
    return <Navigate to="/dashboard" replace />;
  }

  async function loadData() {
    setLoading(true);
    try {
      const tasks = [];
      if (canTeam) tasks.push(apiFetch('/website/admin/team').then((r) => setTeam(r.items || [])));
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
        body: JSON.stringify(form),
      });
      setTeam((prev) => [created, ...prev]);
      setForm({
        name: '',
        email: '',
        password: '',
        role_label: 'manager',
        permissions: { ...ROLE_PRESETS.manager.perms },
      });
      toast.success(`${created.name} added to team`);
    } catch (err) {
      toast.error(err.message || 'Failed to add member');
    } finally {
      setCreating(false);
    }
  }

  async function handleToggleMemberPerm(member, permKey) {
    const updatedPerms = { ...member.permissions, [permKey]: !member.permissions[permKey] };
    try {
      const res = await apiFetch(`/website/admin/team/${member.id}`, {
        method: 'PUT',
        body: JSON.stringify({ permissions: updatedPerms }),
      });
      setTeam((prev) => prev.map((m) => (m.id === member.id ? res : m)));
      toast.success('Access updated');
    } catch (err) {
      toast.error(err.message || 'Update failed');
    }
  }

  async function handleToggleActive(member) {
    try {
      const res = await apiFetch(`/website/admin/team/${member.id}`, {
        method: 'PUT',
        body: JSON.stringify({ is_active: !member.is_active }),
      });
      setTeam((prev) => prev.map((m) => (m.id === member.id ? res : m)));
      toast.success(res.is_active ? 'Account enabled' : 'Account disabled');
    } catch (err) {
      toast.error(err.message || 'Update failed');
    }
  }

  async function handleDeleteMember(member) {
    if (!window.confirm(`Remove ${member.name} (${member.email})?`)) return;
    try {
      await apiFetch(`/website/admin/team/${member.id}`, { method: 'DELETE' });
      setTeam((prev) => prev.filter((m) => m.id !== member.id));
      toast.success('Member removed');
    } catch (err) {
      toast.error(err.message || 'Delete failed');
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

  return (
    <div className="p-6 max-w-6xl mx-auto space-y-5">
      {/* Minimal Header */}
      <div className="flex flex-wrap items-center justify-between gap-4 bg-white border border-orange-100 rounded-2xl p-5 shadow-sm">
        <div>
          <h1 className="text-xl font-bold text-[#1D2B4F]">Team &amp; Settings</h1>
          <p className="text-xs text-gray-500 mt-0.5">Roles · Permissions · Database · Security</p>
        </div>
        <button
          type="button"
          onClick={loadData}
          className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full border border-orange-200 bg-[#FFFDF9] text-xs font-semibold text-[#1D2B4F] hover:bg-[#FFF7ED] hover:text-[#EE6330] transition"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          Refresh
        </button>
      </div>

      {/* Tabs */}
      <div className="flex flex-wrap gap-2 bg-white border border-orange-100 rounded-2xl p-2 shadow-sm">
        {canTeam && (
          <button
            type="button"
            onClick={() => setTab('team')}
            className={`inline-flex items-center gap-2 px-4 py-2 rounded-full text-xs font-semibold transition ${
              tab === 'team'
                ? 'bg-gradient-to-r from-[#F59E0B] to-[#EE6330] text-white shadow-sm'
                : 'text-[#1D2B4F] hover:bg-[#FFF7ED] hover:text-[#EE6330]'
            }`}
          >
            <Users className="w-4 h-4" />
            Team &amp; Access
          </button>
        )}
        <button
          type="button"
          onClick={() => setTab('database')}
          className={`inline-flex items-center gap-2 px-4 py-2 rounded-full text-xs font-semibold transition ${
            tab === 'database'
              ? 'bg-gradient-to-r from-[#F59E0B] to-[#EE6330] text-white shadow-sm'
              : 'text-[#1D2B4F] hover:bg-[#FFF7ED] hover:text-[#EE6330]'
          }`}
        >
          <Database className="w-4 h-4" />
          Database &amp; Security
        </button>
      </div>

      {/* TEAM & RBAC TAB */}
      {tab === 'team' && canTeam && (
        <div className="space-y-5">
          {/* Add Team Member */}
          <form
            onSubmit={handleAddMember}
            className="bg-white border border-orange-100 rounded-2xl p-5 space-y-4 shadow-sm"
          >
            <div className="flex items-center gap-2 text-sm font-bold text-[#1D2B4F]">
              <UserPlus className="w-4 h-4 text-[#EE6330]" />
              Add Team Member
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
              <input
                type="text"
                required
                placeholder="Full Name*"
                value={form.name}
                onChange={(e) => setForm({ ...form, name: e.target.value })}
                className="px-3 py-2 rounded-xl border border-orange-200/80 text-xs focus:outline-none focus:border-[#F59E0B]"
              />
              <input
                type="email"
                required
                placeholder="Work Email*"
                value={form.email}
                onChange={(e) => setForm({ ...form, email: e.target.value })}
                className="px-3 py-2 rounded-xl border border-orange-200/80 text-xs focus:outline-none focus:border-[#F59E0B]"
              />
              <input
                type="password"
                required
                minLength={6}
                placeholder="Password (6+ chars)*"
                value={form.password}
                onChange={(e) => setForm({ ...form, password: e.target.value })}
                className="px-3 py-2 rounded-xl border border-orange-200/80 text-xs focus:outline-none focus:border-[#F59E0B]"
              />
              <select
                value={form.role_label}
                onChange={(e) => applyRolePreset(e.target.value)}
                className="px-3 py-2 rounded-xl border border-orange-200/80 bg-white text-xs font-semibold text-[#1D2B4F] focus:outline-none focus:border-[#F59E0B]"
              >
                {Object.entries(ROLE_PRESETS).map(([k, v]) => (
                  <option key={k} value={k}>
                    Role: {v.label}
                  </option>
                ))}
              </select>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
              <div className="flex flex-wrap items-center gap-1.5">
                {PERM_LABELS.map((p) => {
                  const on = Boolean(form.permissions[p.key]);
                  return (
                    <button
                      key={p.key}
                      type="button"
                      onClick={() => toggleFormPerm(p.key)}
                      className={`px-3 py-1 rounded-full text-[11px] font-semibold border transition ${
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
                <Plus className="w-3.5 h-3.5" />
                {creating ? 'Adding...' : 'Create Access'}
              </button>
            </div>
          </form>

          {/* Team List */}
          <div className="bg-white border border-orange-100 rounded-2xl shadow-sm overflow-hidden">
            <div className="px-5 py-3.5 border-b border-orange-100 flex items-center justify-between">
              <span className="text-sm font-bold text-[#1D2B4F] flex items-center gap-2">
                <Shield className="w-4 h-4 text-[#EE6330]" />
                Team Members ({team.length})
              </span>
              <span className="text-[11px] text-gray-500">Click chips to toggle permissions</span>
            </div>

            <div className="divide-y divide-orange-100/80">
              {team.length === 0 ? (
                <div className="px-5 py-8 text-center text-xs text-gray-500">
                  No team members added yet. Add a Manager, Editor, or Support user above.
                </div>
              ) : (
                team.map((m) => (
                  <div
                    key={m.id}
                    className="p-4 sm:px-5 flex flex-col lg:flex-row lg:items-center justify-between gap-3 hover:bg-[#FFFDF9]"
                  >
                    <div className="min-w-0 space-y-2">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-bold text-sm text-[#1D2B4F]">{m.name}</span>
                        <span className="px-2 py-0.5 rounded-full bg-[#FFF7ED] border border-[#FED7AA] text-[#EE6330] text-[10px] font-bold uppercase">
                          {m.role_label}
                        </span>
                        <span className="text-xs text-gray-500 font-mono">{m.email}</span>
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
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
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
                ))
              )}
            </div>
          </div>
        </div>
      )}

      {/* DATABASE & SECURITY TAB */}
      {tab === 'database' && (
        <div className="space-y-5">
          {canDb && dbInfo && (
            <div className="bg-white border border-orange-100 rounded-2xl p-5 space-y-4 shadow-sm">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 className="text-sm font-bold text-[#1D2B4F] flex items-center gap-2">
                    <Database className="w-4 h-4 text-[#EE6330]" />
                    Database Control
                  </h2>
                  <p className="text-xs text-gray-500 mt-0.5">
                    {dbInfo.engine} · {dbInfo.size_kb} KB
                  </p>
                </div>
                <button
                  type="button"
                  onClick={handleExportBackup}
                  disabled={exporting}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full bg-gradient-to-r from-[#F59E0B] to-[#EE6330] text-white text-xs font-semibold shadow-sm hover:opacity-95 disabled:opacity-50 transition"
                >
                  <Download className="w-3.5 h-3.5" />
                  {exporting ? 'Exporting...' : 'Export Backup (JSON)'}
                </button>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3">
                {Object.entries(dbInfo.tables || {}).map(([name, count]) => (
                  <div
                    key={name}
                    className="rounded-xl bg-[#FFFDF9] border border-orange-100 p-3 text-center"
                  >
                    <p className="text-lg font-bold text-[#1D2B4F]">{count}</p>
                    <p className="text-[11px] font-semibold text-gray-500 capitalize">
                      {name.replace('_', ' ')}
                    </p>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Change Password */}
          <form
            onSubmit={handlePasswordUpdate}
            className="bg-white border border-orange-100 rounded-2xl p-5 space-y-4 shadow-sm"
          >
            <div className="flex items-center gap-2 text-sm font-bold text-[#1D2B4F]">
              <KeyRound className="w-4 h-4 text-[#EE6330]" />
              Account Security · Change Password
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 items-end">
              <input
                type="password"
                required
                placeholder="Current Password*"
                value={pwd.current_password}
                onChange={(e) => setPwd({ ...pwd, current_password: e.target.value })}
                className="px-3 py-2 rounded-xl border border-orange-200/80 text-xs focus:outline-none focus:border-[#F59E0B]"
              />
              <input
                type="password"
                required
                minLength={6}
                placeholder="New Password (6+ chars)*"
                value={pwd.new_password}
                onChange={(e) => setPwd({ ...pwd, new_password: e.target.value })}
                className="px-3 py-2 rounded-xl border border-orange-200/80 text-xs focus:outline-none focus:border-[#F59E0B]"
              />
              <button
                type="submit"
                disabled={savingPwd}
                className="px-5 py-2 rounded-full bg-[#1D2B4F] hover:bg-[#EE6330] text-white text-xs font-semibold transition disabled:opacity-50"
              >
                {savingPwd ? 'Updating...' : 'Update Password'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
