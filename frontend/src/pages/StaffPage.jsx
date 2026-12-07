import { useCallback, useEffect, useMemo, useState } from 'react';
import { Loader2, Plus, Save, Trash2, UserCog } from 'lucide-react';
import { toast } from 'sonner';
import { apiFetch } from '../api/client';
import { useAuth } from '../context/AuthContext';
import RolesPanel from '../components/RolesPanel';

const PERM_LABELS = {
  manage_students: 'Students & Admissions',
  manage_fees: 'Fee Register',
  manage_attendance: 'Attendance',
  manage_materials: 'Study Material',
  manage_diary: 'Diary',
  manage_website: 'Website & Notices',
  manage_staff: 'Staff & Roles',
};

const ROLE_LABELS = {
  principal: 'Principal',
  vice_principal: 'Vice Principal',
  coordinator: 'Coordinator',
  accountant: 'Accountant',
  teacher: 'Teacher',
  front_desk: 'Front Desk',
};

const EMPTY_FORM = {
  name: '',
  email: '',
  password: '',
  phone: '',
  subject: '',
  role_label: 'teacher',
  permissions: {},
  is_active: true,
};

/** Administration → Staff & Roles: owner invites staff and sets what each may do. */
export default function StaffPage() {
  const { school, hasPermission } = useAuth();
  const [rows, setRows] = useState([]);
  const [presets, setPresets] = useState({});
  const [permKeys, setPermKeys] = useState([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [form, setForm] = useState(null);
  const [editingId, setEditingId] = useState(null);

  const canWrite = hasPermission('staff.write') || Boolean(school?.permissions?.manage_staff);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await apiFetch('/staff');
      setRows(res?.items || []);
      setPresets(res?.presets || {});
      setPermKeys(res?.perms || Object.keys(PERM_LABELS));
    } catch (err) {
      toast.error(err.message || 'Could not load staff');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const roles = useMemo(() => (Object.keys(presets).length ? Object.keys(presets) : Object.keys(ROLE_LABELS)), [presets]);

  function startCreate() {
    const role = roles.includes('teacher') ? 'teacher' : roles[0];
    setForm({ ...EMPTY_FORM, role_label: role, permissions: { ...(presets[role] || {}) } });
    setEditingId(null);
  }

  function startEdit(row) {
    setForm({
      name: row.name,
      email: row.email,
      password: '',
      phone: row.phone || '',
      subject: row.subject || '',
      role_label: row.role_label,
      permissions: { ...(row.permissions || {}) },
      is_active: Boolean(row.is_active),
    });
    setEditingId(row.id);
  }

  function pickRole(role) {
    setForm((prev) => ({ ...prev, role_label: role, permissions: { ...(presets[role] || prev.permissions) } }));
  }

  async function submit(e) {
    e.preventDefault();
    if (!form) return;
    setBusy(true);
    try {
      if (editingId) {
        const body = {
          name: form.name,
          email: form.email,
          phone: form.phone,
          subject: form.subject,
          role_label: form.role_label,
          permissions: form.permissions,
          is_active: form.is_active,
        };
        if (form.password) body.password = form.password;
        await apiFetch(`/staff/${editingId}`, { method: 'PUT', body: JSON.stringify(body) });
        toast.success('Staff member updated');
      } else {
        await apiFetch('/staff', {
          method: 'POST',
          body: JSON.stringify({
            name: form.name,
            email: form.email,
            password: form.password,
            phone: form.phone,
            subject: form.subject,
            role_label: form.role_label,
            permissions: form.permissions,
            is_active: form.is_active,
          }),
        });
        toast.success('Staff member invited');
      }
      setForm(null);
      setEditingId(null);
      await load();
    } catch (err) {
      toast.error(err.message || 'Could not save staff member');
    } finally {
      setBusy(false);
    }
  }

  async function remove(row) {
    if (!window.confirm(`Remove ${row.name || row.email}? They lose access immediately.`)) return;
    setBusy(true);
    try {
      await apiFetch(`/staff/${row.id}`, { method: 'DELETE' });
      toast.success('Staff member removed');
      await load();
    } catch (err) {
      toast.error(err.message || 'Could not remove staff member');
    } finally {
      setBusy(false);
    }
  }

  if (!canWrite) {
    return (
      <div className="p-6 max-w-3xl mx-auto text-sm text-slate-600">
        You do not have permission to manage staff. Ask your school owner for the <b>Staff</b> permission.
      </div>
    );
  }

  return (
    <div className="p-6 max-w-6xl mx-auto space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-slate-900 flex items-center gap-2">
            <UserCog className="w-6 h-6 text-brand-600" />
            Staff &amp; Roles
          </h1>
          <p className="text-sm text-slate-500 mt-0.5">
            Invite teachers and office staff, then pick exactly what each one may open.
          </p>
        </div>
        <button
          type="button"
          onClick={startCreate}
          className="inline-flex items-center gap-1.5 rounded-lg bg-brand-600 px-3 py-2 text-xs font-semibold text-white hover:bg-brand-700"
        >
          <Plus className="h-4 w-4" /> Add staff
        </button>
      </div>

      {form && (
        <form onSubmit={submit} className="rounded-xl border border-slate-200 bg-white p-4 space-y-3">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
            <label className="text-xs font-semibold text-slate-600">
              Full name
              <input
                required
                value={form.name}
                onChange={(e) => setForm({ ...form, name: e.target.value })}
                className="mt-1 w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-sm"
              />
            </label>
            <label className="text-xs font-semibold text-slate-600">
              Email (login)
              <input
                required
                type="email"
                value={form.email}
                onChange={(e) => setForm({ ...form, email: e.target.value })}
                className="mt-1 w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-sm"
              />
            </label>
            <label className="text-xs font-semibold text-slate-600">
              {editingId ? 'New password (optional)' : 'Temporary password'}
              <input
                required={!editingId}
                type="password"
                minLength={6}
                value={form.password}
                onChange={(e) => setForm({ ...form, password: e.target.value })}
                className="mt-1 w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-sm"
              />
            </label>
            <label className="text-xs font-semibold text-slate-600">
              Phone
              <input
                value={form.phone}
                onChange={(e) => setForm({ ...form, phone: e.target.value })}
                className="mt-1 w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-sm"
              />
            </label>
            <label className="text-xs font-semibold text-slate-600">
              Subject / desk
              <input
                value={form.subject}
                onChange={(e) => setForm({ ...form, subject: e.target.value })}
                className="mt-1 w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-sm"
              />
            </label>
            <label className="text-xs font-semibold text-slate-600">
              Role preset
              <select
                value={form.role_label}
                onChange={(e) => pickRole(e.target.value)}
                className="mt-1 w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-sm"
              >
                {roles.map((role) => (
                  <option key={role} value={role}>
                    {ROLE_LABELS[role] || role.replace(/_/g, ' ')}
                  </option>
                ))}
              </select>
            </label>
          </div>

          <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2 lg:grid-cols-3">
            {permKeys.map((key) => (
              <label key={key} className="flex items-center gap-2 text-xs text-slate-700">
                <input
                  type="checkbox"
                  checked={Boolean(form.permissions?.[key])}
                  onChange={(e) =>
                    setForm({ ...form, permissions: { ...form.permissions, [key]: e.target.checked } })
                  }
                />
                {PERM_LABELS[key] || key.replace(/_/g, ' ')}
              </label>
            ))}
          </div>

          <div className="flex items-center justify-between gap-2 pt-1">
            <label className="flex items-center gap-2 text-xs text-slate-700">
              <input
                type="checkbox"
                checked={Boolean(form.is_active)}
                onChange={(e) => setForm({ ...form, is_active: e.target.checked })}
              />
              Account active
            </label>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  setForm(null);
                  setEditingId(null);
                }}
                className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-semibold text-slate-600"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={busy}
                className="inline-flex items-center gap-1.5 rounded-lg bg-brand-600 px-3 py-1.5 text-xs font-semibold text-white disabled:opacity-50"
              >
                {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Save className="h-3.5 w-3.5" />}
                {editingId ? 'Save changes' : 'Send invite'}
              </button>
            </div>
          </div>
        </form>
      )}

      <div className="overflow-hidden rounded-xl border border-slate-200 bg-white">
        {loading ? (
          <div className="flex items-center gap-2 p-6 text-sm text-slate-500">
            <Loader2 className="h-4 w-4 animate-spin" /> Loading staff…
          </div>
        ) : rows.length === 0 ? (
          <div className="p-6 text-sm text-slate-500">No staff yet. Add your first teacher or accountant.</div>
        ) : (
          <table className="min-w-full text-sm">
            <thead className="bg-slate-50 text-left text-[11px] uppercase tracking-wide text-slate-500">
              <tr>
                <th className="px-4 py-2 font-semibold">Name</th>
                <th className="px-4 py-2 font-semibold">Email</th>
                <th className="px-4 py-2 font-semibold">Role</th>
                <th className="px-4 py-2 font-semibold">Status</th>
                <th className="px-4 py-2 font-semibold text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {rows.map((row) => (
                <tr key={row.id}>
                  <td className="px-4 py-2 font-medium text-slate-800">
                    {row.name}
                    {row.subject ? <span className="block text-[11px] text-slate-400">{row.subject}</span> : null}
                  </td>
                  <td className="px-4 py-2 text-slate-600">{row.email}</td>
                  <td className="px-4 py-2 text-slate-600">{ROLE_LABELS[row.role_label] || row.role_label}</td>
                  <td className="px-4 py-2">
                    <span
                      className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${
                        row.is_active ? 'bg-emerald-50 text-emerald-700' : 'bg-slate-100 text-slate-500'
                      }`}
                    >
                      {row.is_active ? 'Active' : 'Disabled'}
                    </span>
                  </td>
                  <td className="px-4 py-2 text-right">
                    <button
                      type="button"
                      onClick={() => startEdit(row)}
                      className="mr-2 text-xs font-semibold text-brand-700 hover:underline"
                    >
                      Edit
                    </button>
                    <button
                      type="button"
                      onClick={() => remove(row)}
                      disabled={busy}
                      className="inline-flex items-center gap-1 text-xs font-semibold text-rose-600 hover:underline disabled:opacity-50"
                    >
                      <Trash2 className="h-3.5 w-3.5" /> Remove
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      <RolesPanel />
    </div>
  );
}
