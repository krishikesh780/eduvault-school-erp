import React, { useEffect, useMemo, useState } from 'react';
import {
  Building2,
  CheckCircle2,
  ChevronRight,
  Filter,
  Globe,
  GraduationCap,
  Loader2,
  Lock,
  Pencil,
  Plus,
  Search,
  ShieldCheck,
  Trash2,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import { toast } from 'sonner';
import { apiFetch } from '../api/client';
import { useAuth } from '../context/AuthContext';

const DESIG_LABELS = {
  owner: 'Owner',
  school_admin: 'School Admin',
  coordinator: 'Coordinator',
  teacher: 'Teacher',
  accountant: 'Accountant',
  viewer: 'Viewer',
};

const PERM_LABELS = [
  { key: 'manage_students', label: 'Students' },
  { key: 'manage_fees', label: 'Fees' },
  { key: 'manage_website', label: 'Website' },
];

const ACCESS_CHIPS = [
  { key: 'can_read', label: 'Read', color: 'bg-sky-50 text-sky-700' },
  { key: 'can_write', label: 'Write', color: 'bg-emerald-50 text-emerald-700' },
  { key: 'can_update', label: 'Update', color: 'bg-amber-50 text-amber-700' },
  { key: 'can_delete', label: 'Delete', color: 'bg-rose-50 text-rose-700' },
];

export default function AdminClientAccessPage({ embedded = false }) {
  const { school } = useAuth();
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [view, setView] = useState('clients');
  const [busy, setBusy] = useState(null);
  const [detail, setDetail] = useState(null);
  const [editRow, setEditRow] = useState(null);
  const [addFor, setAddFor] = useState(null);
  const [pager, setPager] = useState({ page: 1, size: 10 });
  const [filters, setFilters] = useState({ q: '', client: '', design: '', status: '', access: '' });

  async function load() {
    setLoading(true);
    try {
      setData(await apiFetch('/website/admin/clients-access'));
    } catch (err) {
      toast.error(err.message || 'Failed to load client access');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    load();
  }, []);

  const clients = data?.clients || [];
  const allUsers = data?.users || [];
  const summary = data?.summary || {};
  const presets = data?.presets || {};

  function permFor(role) {
    return { ...(presets[role] || {}) };
  }

  const filteredClients = useMemo(() => {
    const needle = filters.q.trim().toLowerCase();
    return clients.filter((c) => {
      if (filters.client && String(c.school.id) !== filters.client) return false;
      if (needle) {
        const hay = `${c.school.school_name} ${c.school.city} ${c.school.email} ${c.users
          .map((u) => `${u.name} ${u.email}`)
          .join(' ')}`.toLowerCase();
        if (!hay.includes(needle)) return false;
      }
      if (filters.design) {
        const has = c.users.some(
          (u) => u.designation === filters.design && (filters.status !== 'active' || u.is_active),
        );
        if (!has) return false;
      }
      if (filters.status === 'active' && c.active_count === 0) return false;
      if (filters.status === 'disabled' && c.disabled_count === 0) return false;
      return true;
    });
  }, [clients, filters]);

  const filteredUsers = useMemo(() => {
    const needle = filters.q.trim().toLowerCase();
    return allUsers.filter((u) => {
      if (filters.client && String(u.school_id) !== filters.client) return false;
      if (filters.design && u.designation !== filters.design) return false;
      if (filters.status === 'active' && !u.is_active) return false;
      if (filters.status === 'disabled' && u.is_active) return false;
      if (filters.access && !u[filters.access]) return false;
      if (needle) {
        const hay = `${u.name} ${u.email} ${u.school_name} ${u.phone} ${DESIG_LABELS[u.designation] || ''} ${u.department}`.toLowerCase();
        if (!hay.includes(needle)) return false;
      }
      return true;
    });
  }, [allUsers, filters]);

  useEffect(() => {
    setPager((p) => ({ ...p, page: 1 }));
  }, [filters, view]);

  const source = view === 'clients' ? filteredClients : filteredUsers;
  const totalPages = Math.max(1, Math.ceil(source.length / pager.size));
  const page = Math.min(pager.page, totalPages);
  const pageItems = source.slice((page - 1) * pager.size, page * pager.size);

  function resetFilters() {
    setFilters({ q: '', client: '', design: '', status: '', access: '' });
  }

  async function toggleUser(u) {
    setBusy(u.user_key);
    try {
      if (u.is_owner) {
        await apiFetch(`/website/admin/clients/${u.school_id}/status`, {
          method: 'PUT',
          body: JSON.stringify({ is_active: !u.is_active }),
        });
      } else {
        await apiFetch(`/website/admin/clients-users/${u.user_id}`, {
          method: 'PUT',
          body: JSON.stringify({ is_active: !u.is_active }),
        });
      }
      toast.success(u.is_active ? 'Account disabled' : 'Account enabled');
      await load();
    } catch (err) {
      toast.error(err.message || 'Update failed');
    } finally {
      setBusy(null);
    }
  }

  async function removeUser(u) {
    if (!window.confirm(`Delete ${u.name} (${DESIG_LABELS[u.designation]}) from ${u.school_name}?`)) return;
    setBusy(u.user_key);
    try {
      await apiFetch(`/website/admin/clients-users/${u.user_id}`, { method: 'DELETE' });
      toast.success('User removed');
      await load();
    } catch (err) {
      toast.error(err.message || 'Delete failed');
    } finally {
      setBusy(null);
    }
  }

  async function saveEdit(e) {
    e.preventDefault();
    setBusy('save');
    try {
      await apiFetch(`/website/admin/clients-users/${editRow.user_id}`, {
        method: 'PUT',
        body: JSON.stringify({
          name: editRow.name,
          email: editRow.email,
          phone: editRow.phone,
          role_label: editRow.designation,
          subject: editRow.department,
          permissions: editRow.permissions,
          is_active: editRow.is_active,
          password: editRow.password || undefined,
        }),
      });
      toast.success('Access updated');
      setEditRow(null);
      await load();
    } catch (err) {
      toast.error(err.message || 'Update failed');
    } finally {
      setBusy(null);
    }
  }

  async function createUser(e) {
    e.preventDefault();
    setBusy('create');
    try {
      await apiFetch('/admin/school-staff', {
        method: 'POST',
        body: JSON.stringify({
          school_id: addFor.school_id,
          name: addFor.name,
          email: addFor.email,
          password: addFor.password,
          phone: addFor.phone,
          role_label: addFor.designation,
          subject: addFor.department,
          permissions: addFor.permissions,
          is_active: true,
        }),
      });
      toast.success('User added to client');
      setAddFor(null);
      await load();
    } catch (err) {
      toast.error(err.message || 'Could not add user');
    } finally {
      setBusy(null);
    }
  }

  const activeFilterCount = Object.values(filters).filter(Boolean).length;

  if (school?.role !== 'super_admin') {
    return <div className="p-6 text-sm text-gray-500">Super Admin access required.</div>;
  }

  return (
    <div className={embedded ? 'space-y-4' : 'p-5 max-w-6xl mx-auto space-y-4'}>
      <div className="flex flex-wrap items-end justify-between gap-3">
        {!embedded && (
        <div>
          <h1 className="text-xl font-bold text-[#1D2B4F] flex items-center gap-2">
            <ShieldCheck className="w-5 h-5 text-[#EE6330]" /> Client Access
          </h1>
          <p className="text-xs text-gray-500 mt-0.5">
            Every client, every user &amp; designation — read, write, update, disable.
          </p>
        </div>
        )}
        <div className="flex gap-1.5 bg-white border border-orange-100 rounded-full p-1 shadow-sm">
          {[
            { id: 'clients', label: 'By Client', icon: Building2 },
            { id: 'users', label: 'All Users', icon: Users },
          ].map(({ id, label, icon: Icon }) => (
            <button
              key={id}
              type="button"
              onClick={() => setView(id)}
              className={`inline-flex items-center gap-1.5 px-4 py-1.5 rounded-full text-xs font-semibold transition ${
                view === id
                  ? 'bg-gradient-to-r from-[#F59E0B] to-[#EE6330] text-white shadow-sm'
                  : 'text-[#1D2B4F] hover:bg-[#FFF7ED]'
              }`}
            >
              <Icon className="w-3.5 h-3.5" /> {label}
            </button>
          ))}
        </div>
      </div>

      <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-6 gap-2">
        {[
          { label: 'Clients', value: summary.total_clients },
          { label: 'Users', value: summary.total_users },
          { label: 'Active', value: summary.active_users, tone: 'text-emerald-600' },
          { label: 'Disabled', value: summary.disabled_users, tone: 'text-rose-600' },
          { label: 'School Admins', value: summary.school_admins },
          { label: 'Teachers', value: summary.teachers },
        ].map((k) => (
          <div key={k.label} className="bg-white border border-orange-100 rounded-xl px-3 py-2.5 shadow-sm">
            <div className="text-[10px] font-bold uppercase tracking-wide text-gray-400">{k.label}</div>
            <div className={`text-lg font-bold ${k.tone || 'text-[#1D2B4F]'}`}>{k.value ?? 0}</div>
          </div>
        ))}
      </div>

      <div className="bg-white border border-orange-100 rounded-2xl p-3 shadow-sm space-y-2">
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative flex-1 min-w-[180px]">
            <Search className="w-3.5 h-3.5 text-gray-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              value={filters.q}
              onChange={(e) => setFilters({ ...filters, q: e.target.value })}
              placeholder="Search client, user, email…"
              className="w-full pl-8 pr-3 py-2 rounded-xl border border-orange-200/80 text-xs focus:outline-none focus:ring-2 focus:ring-[#F59E0B]/30"
            />
          </div>
          <select
            value={filters.client}
            onChange={(e) => setFilters({ ...filters, client: e.target.value })}
            className="px-2.5 py-2 rounded-xl border border-orange-200/80 bg-white text-[11px] font-semibold text-[#1D2B4F] max-w-[200px]"
          >
            <option value="">All clients</option>
            {clients.map((c) => (
              <option key={c.school.id} value={c.school.id}>
                {c.school.school_name}
              </option>
            ))}
          </select>
          <select
            value={filters.design}
            onChange={(e) => setFilters({ ...filters, design: e.target.value })}
            className="px-2.5 py-2 rounded-xl border border-orange-200/80 bg-white text-[11px] font-semibold text-[#1D2B4F]"
          >
            <option value="">All designations</option>
            {Object.entries(DESIG_LABELS).map(([k, v]) => (
              <option key={k} value={k}>
                {v}
              </option>
            ))}
          </select>
          <select
            value={filters.status}
            onChange={(e) => setFilters({ ...filters, status: e.target.value })}
            className="px-2.5 py-2 rounded-xl border border-orange-200/80 bg-white text-[11px] font-semibold text-[#1D2B4F]"
          >
            <option value="">Any status</option>
            <option value="active">Active only</option>
            <option value="disabled">Disabled only</option>
          </select>
          <select
            value={filters.access}
            onChange={(e) => setFilters({ ...filters, access: e.target.value })}
            className="px-2.5 py-2 rounded-xl border border-orange-200/80 bg-white text-[11px] font-semibold text-[#1D2B4F]"
          >
            <option value="">Any access</option>
            <option value="can_read">Read</option>
            <option value="can_write">Write</option>
            <option value="can_update">Update</option>
            <option value="can_delete">Delete</option>
          </select>
          <button
            type="button"
            onClick={resetFilters}
            className="inline-flex items-center gap-1 px-3 py-2 rounded-xl border border-gray-200 text-[11px] font-semibold text-gray-600 hover:bg-gray-50"
          >
            <Filter className="w-3 h-3" /> Reset {activeFilterCount ? `(${activeFilterCount})` : ''}
          </button>
        </div>
        <div className="text-[11px] text-gray-500 font-medium">
          {source.length} {view === 'clients' ? 'clients' : 'users'} matched
        </div>
      </div>

      {loading ? (
        <div className="bg-white border border-orange-100 rounded-2xl p-10 flex items-center justify-center gap-2 text-xs text-gray-500">
          <Loader2 className="w-4 h-4 animate-spin" /> Loading client access…
        </div>
      ) : view === 'clients' ? (
        <div className="space-y-2">
          {pageItems.length === 0 && (
            <div className="bg-white border border-orange-100 rounded-2xl p-10 text-center text-xs text-gray-500">
              No client matched these filters.
            </div>
          )}
          {pageItems.map((c) => {
            const designCounts = c.users.reduce((acc, u) => {
              acc[u.designation] = (acc[u.designation] || 0) + 1;
              return acc;
            }, {});
            return (
              <div
                key={c.school.id}
                className="bg-white border border-orange-100 rounded-2xl px-4 py-3 shadow-sm hover:border-[#F59E0B]/50 transition"
              >
                <div className="flex flex-wrap items-center gap-3">
                  <div className="w-9 h-9 rounded-xl bg-[#FFF7ED] flex items-center justify-center shrink-0">
                    <Building2 className="w-4 h-4 text-[#EE6330]" />
                  </div>
                  <div className="flex-1 min-w-[180px]">
                    <div className="text-xs font-bold text-[#1D2B4F] flex items-center gap-1.5 flex-wrap">
                      {c.school.school_name}
                      <span className="text-[9px] font-bold px-1.5 py-0.5 rounded-full bg-orange-50 text-[#EE6330]">
                        {c.school.board}
                      </span>
                      {!c.school.is_active && (
                        <span className="text-[9px] font-bold px-1.5 py-0.5 rounded-full bg-rose-100 text-rose-700">
                          DISABLED
                        </span>
                      )}
                    </div>
                    <div className="text-[10px] text-gray-500">
                      {c.school.city || '—'} · {c.school.email} · {c.school.student_count} students
                    </div>
                  </div>
                  <div className="flex flex-wrap gap-1 max-w-[240px]">
                    {Object.entries(designCounts).map(([d, n]) => (
                      <span
                        key={d}
                        className="text-[9px] font-bold px-1.5 py-0.5 rounded-full bg-gray-100 text-gray-600"
                      >
                        {DESIG_LABELS[d] || d} {n}
                      </span>
                    ))}
                  </div>
                  <div className="text-[10px] font-semibold text-gray-500">
                    {c.active_count} active · {c.disabled_count} disabled
                  </div>
                  <button
                    type="button"
                    onClick={() => setDetail(c)}
                    className="inline-flex items-center gap-1 px-3 py-1.5 rounded-full bg-gradient-to-r from-[#F59E0B] to-[#EE6330] text-white text-[11px] font-semibold shadow-sm"
                  >
                    Manage <ChevronRight className="w-3 h-3" />
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      ) : (
        <div className="bg-white border border-orange-100 rounded-2xl shadow-sm overflow-hidden">
          {pageItems.length === 0 ? (
            <div className="p-10 text-center text-xs text-gray-500">No user matched these filters.</div>
          ) : (
            <div className="divide-y divide-orange-50">
              {pageItems.map((u) => (
                <div key={u.user_key} className="px-4 py-2.5 flex flex-wrap items-center gap-2.5">
                  <div
                    className={`w-8 h-8 rounded-full flex items-center justify-center shrink-0 ${
                      u.is_owner ? 'bg-amber-100' : 'bg-[#FFF7ED]'
                    }`}
                  >
                    {u.is_owner ? (
                      <Lock className="w-3.5 h-3.5 text-amber-600" />
                    ) : (
                      <GraduationCap className="w-3.5 h-3.5 text-[#EE6330]" />
                    )}
                  </div>
                  <div className="flex-1 min-w-[150px]">
                    <div className="text-xs font-bold text-[#1D2B4F]">
                      {u.name}
                      <span className="ml-1.5 text-[10px] font-bold text-[#EE6330]">
                        {DESIG_LABELS[u.designation] || u.designation}
                      </span>
                    </div>
                    <div className="text-[10px] text-gray-500">
                      {u.school_name} · {u.email || '—'}
                      {u.department ? ` · ${u.department}` : ''}
                    </div>
                  </div>
                  <div className="flex flex-wrap gap-1">
                    {ACCESS_CHIPS.filter((a) => u[a.key]).map((a) => (
                      <span key={a.key} className={`text-[9px] font-bold px-1.5 py-0.5 rounded-full ${a.color}`}>
                        {a.label}
                      </span>
                    ))}
                    {!ACCESS_CHIPS.some((a) => u[a.key]) && (
                      <span className="text-[9px] font-bold px-1.5 py-0.5 rounded-full bg-gray-100 text-gray-500">
                        No access
                      </span>
                    )}
                  </div>
                  <span
                    className={`text-[9px] font-bold px-2 py-0.5 rounded-full ${
                      u.is_active ? 'bg-emerald-100 text-emerald-700' : 'bg-gray-200 text-gray-600'
                    }`}
                  >
                    {u.is_active ? 'ACTIVE' : 'DISABLED'}
                  </span>
                  <div className="flex items-center gap-1">
                    {!u.is_owner && (
                      <>
                        <button
                          type="button"
                          onClick={() => setEditRow({ ...u, permissions: { ...u.permissions }, password: '' })}
                          className="p-1.5 rounded-lg border border-gray-200 hover:bg-gray-50 text-[#1D2B4F]"
                          title="Edit"
                        >
                          <Pencil className="w-3 h-3" />
                        </button>
                        <button
                          type="button"
                          disabled={busy === u.user_key}
                          onClick={() => toggleUser(u)}
                          className="px-2 py-1 rounded-lg border border-gray-200 hover:bg-gray-50 text-[10px] font-semibold text-gray-700"
                        >
                          {u.is_active ? 'Disable' : 'Enable'}
                        </button>
                        <button
                          type="button"
                          disabled={busy === u.user_key}
                          onClick={() => removeUser(u)}
                          className="p-1.5 rounded-lg text-rose-600 hover:bg-rose-50"
                          title="Delete"
                        >
                          <Trash2 className="w-3 h-3" />
                        </button>
                      </>
                    )}
                    {u.is_owner && (
                      <button
                        type="button"
                        disabled={busy === u.user_key}
                        onClick={() => toggleUser(u)}
                        className="px-2 py-1 rounded-lg border border-gray-200 hover:bg-gray-50 text-[10px] font-semibold text-gray-700"
                      >
                        {u.is_active ? 'Disable client' : 'Enable client'}
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {source.length > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-gray-600">
          <div className="flex items-center gap-1">
            Show
            {[10, 20, 50].map((n) => (
              <button
                key={n}
                type="button"
                onClick={() => setPager({ ...pager, size: n, page: 1 })}
                className={`px-2 py-0.5 rounded-md font-semibold border ${
                  pager.size === n ? 'bg-[#FFF7ED] border-[#F59E0B] text-[#EE6330]' : 'border-gray-200'
                }`}
              >
                {n}
              </button>
            ))}
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={page <= 1}
              onClick={() => setPager({ ...pager, page: page - 1 })}
              className="px-2.5 py-1 rounded-lg border border-gray-200 font-semibold disabled:opacity-40"
            >
              Prev
            </button>
            <span className="font-semibold">
              Page {page} / {totalPages}
            </span>
            <button
              type="button"
              disabled={page >= totalPages}
              onClick={() => setPager({ ...pager, page: page + 1 })}
              className="px-2.5 py-1 rounded-lg border border-gray-200 font-semibold disabled:opacity-40"
            >
              Next
            </button>
          </div>
        </div>
      )}

      {detail && (
        <div className="fixed inset-0 bg-black/40 z-50 flex justify-end" onClick={() => setDetail(null)}>
          <div
            className="bg-[#FFFDF9] w-full max-w-2xl h-full overflow-y-auto shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="sticky top-0 bg-white border-b border-orange-100 px-5 py-3 flex items-center justify-between">
              <div>
                <div className="text-sm font-bold text-[#1D2B4F]">{detail.school.school_name}</div>
                <div className="text-[10px] text-gray-500">
                  {detail.school.board} · {detail.school.city || '—'} · Owner: {detail.school.principal_name}
                </div>
              </div>
              <button type="button" onClick={() => setDetail(null)} className="text-gray-400 hover:text-gray-700">
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 space-y-4">
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                {[
                  { label: 'Students', value: detail.school.student_count },
                  { label: 'Admissions', value: detail.school.admission_count },
                  { label: 'Users', value: detail.user_count },
                  { label: 'Disabled', value: detail.disabled_count, tone: 'text-rose-600' },
                ].map((s) => (
                  <div key={s.label} className="bg-white border border-orange-100 rounded-xl px-3 py-2">
                    <div className="text-[9px] font-bold uppercase text-gray-400">{s.label}</div>
                    <div className={`text-base font-bold ${s.tone || 'text-[#1D2B4F]'}`}>{s.value}</div>
                  </div>
                ))}
              </div>

              <div className="bg-white border border-orange-100 rounded-xl px-3 py-2.5 text-[11px] text-gray-600 space-y-1">
                <div className="flex items-center gap-1.5">
                  <Building2 className="w-3 h-3 text-[#EE6330]" /> {detail.school.email} · {detail.school.phone || '—'}
                </div>
                <div className="flex items-center gap-1.5">
                  <Globe className="w-3 h-3 text-[#EE6330]" />
                  {detail.website.is_published ? (
                    <span className="text-emerald-700 font-semibold">Website live</span>
                  ) : (
                    <span className="text-gray-500">Website not published</span>
                  )}
                  {detail.website.slug ? <span className="text-gray-400">/ {detail.website.slug}</span> : null}
                  {detail.website.custom_domain ? (
                    <span className="text-gray-400">· {detail.website.custom_domain}</span>
                  ) : null}
                </div>
                <div className="flex items-center gap-1.5">
                  <ShieldCheck className="w-3 h-3 text-[#EE6330]" />
                  Client status:{' '}
                  <span className={detail.school.is_active ? 'text-emerald-700 font-bold' : 'text-rose-600 font-bold'}>
                    {detail.school.is_active ? 'Active' : 'Disabled'}
                  </span>
                </div>
              </div>

              <div className="flex items-center justify-between">
                <div className="text-xs font-bold text-[#1D2B4F] flex items-center gap-1.5">
                  <Users className="w-3.5 h-3.5 text-[#EE6330]" /> Users &amp; Designations ({detail.user_count})
                </div>
                <button
                  type="button"
                  onClick={() =>
                    setAddFor({
                      school_id: detail.school.id,
                      school_name: detail.school.school_name,
                      name: '',
                      email: '',
                      password: '',
                      phone: '',
                      designation: 'teacher',
                      department: '',
                      permissions: permFor('teacher'),
                    })
                  }
                  className="inline-flex items-center gap-1 px-3 py-1.5 rounded-full bg-[#1D2B4F] text-white text-[11px] font-semibold"
                >
                  <UserPlus className="w-3 h-3" /> Add User
                </button>
              </div>

              <div className="bg-white border border-orange-100 rounded-xl divide-y divide-orange-50 overflow-hidden">
                {detail.users.map((u) => (
                  <div key={u.user_key} className="px-3 py-2.5 flex flex-wrap items-center gap-2">
                    <div className="flex-1 min-w-[140px]">
                      <div className="text-xs font-bold text-[#1D2B4F]">
                        {u.name}
                        <span className="ml-1.5 text-[10px] font-bold text-[#EE6330]">
                          {DESIG_LABELS[u.designation] || u.designation}
                        </span>
                      </div>
                      <div className="text-[10px] text-gray-500">
                        {u.email || '—'}
                        {u.department ? ` · ${u.department}` : ''}
                      </div>
                    </div>
                    <div className="flex flex-wrap gap-1">
                      {ACCESS_CHIPS.filter((a) => u[a.key]).map((a) => (
                        <span key={a.key} className={`text-[9px] font-bold px-1.5 py-0.5 rounded-full ${a.color}`}>
                          {a.label}
                        </span>
                      ))}
                    </div>
                    <span
                      className={`text-[9px] font-bold px-2 py-0.5 rounded-full ${
                        u.is_active ? 'bg-emerald-100 text-emerald-700' : 'bg-gray-200 text-gray-600'
                      }`}
                    >
                      {u.is_active ? 'ACTIVE' : 'DISABLED'}
                    </span>
                    {!u.is_owner ? (
                      <div className="flex gap-1">
                        <button
                          type="button"
                          onClick={() => setEditRow({ ...u, permissions: { ...u.permissions }, password: '' })}
                          className="p-1.5 rounded-lg border border-gray-200 hover:bg-gray-50"
                        >
                          <Pencil className="w-3 h-3" />
                        </button>
                        <button
                          type="button"
                          onClick={() => toggleUser(u)}
                          className="px-2 py-1 rounded-lg border border-gray-200 text-[10px] font-semibold"
                        >
                          {u.is_active ? 'Disable' : 'Enable'}
                        </button>
                        <button
                          type="button"
                          onClick={() => removeUser(u)}
                          className="p-1.5 rounded-lg text-rose-600 hover:bg-rose-50"
                        >
                          <Trash2 className="w-3 h-3" />
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => toggleUser(u)}
                        className="px-2 py-1 rounded-lg border border-gray-200 text-[10px] font-semibold"
                      >
                        {u.is_active ? 'Disable client' : 'Enable client'}
                      </button>
                    )}
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}

      {editRow && (
        <div className="fixed inset-0 bg-black/40 z-[60] flex items-center justify-center p-4">
          <form
            onSubmit={saveEdit}
            className="bg-white rounded-2xl shadow-xl w-full max-w-lg p-5 space-y-3 max-h-[90vh] overflow-y-auto"
          >
            <div className="flex items-center justify-between">
              <div className="text-sm font-bold text-[#1D2B4F]">Edit Access — {editRow.name}</div>
              <button type="button" onClick={() => setEditRow(null)} className="text-gray-400 hover:text-gray-700">
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="text-[10px] text-gray-500">{editRow.school_name}</div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <input
                value={editRow.name}
                onChange={(e) => setEditRow({ ...editRow, name: e.target.value })}
                placeholder="Name"
                className="px-3 py-2 rounded-xl border border-orange-200/80 text-xs"
              />
              <input
                value={editRow.email}
                onChange={(e) => setEditRow({ ...editRow, email: e.target.value })}
                placeholder="Email"
                className="px-3 py-2 rounded-xl border border-orange-200/80 text-xs"
              />
              <input
                value={editRow.phone || ''}
                onChange={(e) => setEditRow({ ...editRow, phone: e.target.value })}
                placeholder="Phone"
                className="px-3 py-2 rounded-xl border border-orange-200/80 text-xs"
              />
              <input
                value={editRow.department || ''}
                onChange={(e) => setEditRow({ ...editRow, department: e.target.value })}
                placeholder="Subject / Department"
                className="px-3 py-2 rounded-xl border border-orange-200/80 text-xs"
              />
              <input
                type="password"
                value={editRow.password || ''}
                onChange={(e) => setEditRow({ ...editRow, password: e.target.value })}
                placeholder="New password (blank = unchanged)"
                className="px-3 py-2 rounded-xl border border-orange-200/80 text-xs sm:col-span-2"
              />
            </div>
            <div className="flex flex-wrap gap-1.5">
              {Object.keys(DESIG_LABELS)
                .filter((d) => d !== 'owner')
                .map((role) => (
                  <button
                    key={role}
                    type="button"
                    onClick={() =>
                      setEditRow({ ...editRow, designation: role, permissions: { ...permFor(role) } })
                    }
                    className={`px-3 py-1 rounded-full text-[11px] font-semibold border ${
                      editRow.designation === role
                        ? 'bg-[#FFF7ED] border-[#F59E0B] text-[#EE6330]'
                        : 'bg-gray-50 border-gray-200 text-gray-500'
                    }`}
                  >
                    {DESIG_LABELS[role]}
                  </button>
                ))}
            </div>
            <div className="flex flex-wrap gap-1.5">
              {PERM_LABELS.map((p) => (
                <button
                  key={p.key}
                  type="button"
                  onClick={() =>
                    setEditRow({
                      ...editRow,
                      permissions: { ...editRow.permissions, [p.key]: !editRow.permissions?.[p.key] },
                    })
                  }
                  className={`px-3 py-1 rounded-full text-[11px] font-semibold border ${
                    editRow.permissions?.[p.key]
                      ? 'bg-[#FFF7ED] border-[#F59E0B] text-[#EE6330]'
                      : 'bg-gray-50 border-gray-200 text-gray-500'
                  }`}
                >
                  {editRow.permissions?.[p.key] ? '✓ ' : '+ '}
                  {p.label}
                </button>
              ))}
            </div>
            <label className="flex items-center gap-2 text-xs font-semibold text-[#1D2B4F]">
              <input
                type="checkbox"
                checked={Boolean(editRow.is_active)}
                onChange={(e) => setEditRow({ ...editRow, is_active: e.target.checked })}
                className="accent-[#EE6330]"
              />
              Account active
            </label>
            <div className="flex justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setEditRow(null)}
                className="px-4 py-2 rounded-xl border border-gray-200 text-xs font-semibold"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={busy === 'save'}
                className="inline-flex items-center gap-1.5 px-5 py-2 rounded-xl bg-gradient-to-r from-[#F59E0B] to-[#EE6330] text-white text-xs font-semibold disabled:opacity-50"
              >
                {busy === 'save' ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <CheckCircle2 className="w-3.5 h-3.5" />
                )}
                Save Changes
              </button>
            </div>
          </form>
        </div>
      )}

      {addFor && (
        <div className="fixed inset-0 bg-black/40 z-[60] flex items-center justify-center p-4">
          <form
            onSubmit={createUser}
            className="bg-white rounded-2xl shadow-xl w-full max-w-lg p-5 space-y-3 max-h-[90vh] overflow-y-auto"
          >
            <div className="flex items-center justify-between">
              <div className="text-sm font-bold text-[#1D2B4F]">Add User — {addFor.school_name}</div>
              <button type="button" onClick={() => setAddFor(null)} className="text-gray-400 hover:text-gray-700">
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <input
                required
                value={addFor.name}
                onChange={(e) => setAddFor({ ...addFor, name: e.target.value })}
                placeholder="Full name*"
                className="px-3 py-2 rounded-xl border border-orange-200/80 text-xs"
              />
              <input
                required
                type="email"
                value={addFor.email}
                onChange={(e) => setAddFor({ ...addFor, email: e.target.value })}
                placeholder="Login email*"
                className="px-3 py-2 rounded-xl border border-orange-200/80 text-xs"
              />
              <input
                required
                type="password"
                minLength={6}
                value={addFor.password}
                onChange={(e) => setAddFor({ ...addFor, password: e.target.value })}
                placeholder="Password (6+ chars)*"
                className="px-3 py-2 rounded-xl border border-orange-200/80 text-xs"
              />
              <input
                value={addFor.phone}
                onChange={(e) => setAddFor({ ...addFor, phone: e.target.value })}
                placeholder="Phone"
                className="px-3 py-2 rounded-xl border border-orange-200/80 text-xs"
              />
              <input
                value={addFor.department}
                onChange={(e) => setAddFor({ ...addFor, department: e.target.value })}
                placeholder="Subject / Department"
                className="px-3 py-2 rounded-xl border border-orange-200/80 text-xs sm:col-span-2"
              />
            </div>
            <div className="flex flex-wrap gap-1.5">
              {Object.keys(DESIG_LABELS)
                .filter((d) => d !== 'owner')
                .map((role) => (
                  <button
                    key={role}
                    type="button"
                    onClick={() => setAddFor({ ...addFor, designation: role, permissions: { ...permFor(role) } })}
                    className={`px-3 py-1 rounded-full text-[11px] font-semibold border ${
                      addFor.designation === role
                        ? 'bg-[#FFF7ED] border-[#F59E0B] text-[#EE6330]'
                        : 'bg-gray-50 border-gray-200 text-gray-500'
                    }`}
                  >
                    {DESIG_LABELS[role]}
                  </button>
                ))}
            </div>
            <div className="flex flex-wrap gap-1.5">
              {PERM_LABELS.map((p) => (
                <button
                  key={p.key}
                  type="button"
                  onClick={() =>
                    setAddFor({
                      ...addFor,
                      permissions: { ...addFor.permissions, [p.key]: !addFor.permissions?.[p.key] },
                    })
                  }
                  className={`px-3 py-1 rounded-full text-[11px] font-semibold border ${
                    addFor.permissions?.[p.key]
                      ? 'bg-[#FFF7ED] border-[#F59E0B] text-[#EE6330]'
                      : 'bg-gray-50 border-gray-200 text-gray-500'
                  }`}
                >
                  {addFor.permissions?.[p.key] ? '✓ ' : '+ '}
                  {p.label}
                </button>
              ))}
            </div>
            <div className="flex justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setAddFor(null)}
                className="px-4 py-2 rounded-xl border border-gray-200 text-xs font-semibold"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={busy === 'create'}
                className="inline-flex items-center gap-1.5 px-5 py-2 rounded-xl bg-gradient-to-r from-[#F59E0B] to-[#EE6330] text-white text-xs font-semibold disabled:opacity-50"
              >
                {busy === 'create' ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Plus className="w-3.5 h-3.5" />}
                Create User
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
