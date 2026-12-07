import { useCallback, useEffect, useState } from 'react';
import { Loader2, Plus, Save, ShieldCheck, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import { apiFetch } from '../api/client';

const MODULE_LABELS = {
  students: 'Students',
  admissions: 'Admissions',
  attendance: 'Attendance',
  fees: 'Fees',
  notices: 'Notices',
  staff: 'Staff',
  website: 'Website',
  materials: 'Materials',
  diary: 'Diary',
  reports: 'Reports',
  audit: 'Audit',
};

/** Custom roles for one tenant: a reusable bundle of permission codes. */
export default function RolesPanel() {
  const [roles, setRoles] = useState([]);
  const [catalog, setCatalog] = useState([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [form, setForm] = useState(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await apiFetch('/school/roles');
      setRoles(res?.items || []);
      setCatalog(res?.catalog || []);
    } catch (err) {
      toast.error(err.message || 'Could not load roles');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const grouped = catalog.reduce((acc, row) => {
    acc[row.module] = acc[row.module] || [];
    acc[row.module].push(row);
    return acc;
  }, {});

  async function submit(e) {
    e.preventDefault();
    if (!form) return;
    setBusy(true);
    try {
      const body = JSON.stringify({
        slug: form.slug,
        name: form.name,
        permissions: Object.keys(form.permissions).filter((k) => form.permissions[k]),
      });
      if (form.id) await apiFetch(`/school/roles/${form.id}`, { method: 'PUT', body });
      else await apiFetch('/school/roles', { method: 'POST', body });
      toast.success(form.id ? 'Role updated' : 'Role created');
      setForm(null);
      await load();
    } catch (err) {
      toast.error(err.message || 'Could not save role');
    } finally {
      setBusy(false);
    }
  }

  async function remove(role) {
    if (!window.confirm(`Delete the "${role.name}" role?`)) return;
    setBusy(true);
    try {
      await apiFetch(`/school/roles/${role.id}`, { method: 'DELETE' });
      toast.success('Role deleted');
      await load();
    } catch (err) {
      toast.error(err.message || 'Could not delete role');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-3 rounded-xl border border-slate-200 bg-white p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="flex items-center gap-1.5 text-sm font-bold text-slate-800">
            <ShieldCheck className="h-4 w-4 text-brand-600" /> Custom roles
          </h2>
          <p className="text-xs text-slate-500">
            Bundle permission codes once, then reuse them. System roles stay read-only.
          </p>
        </div>
        <button
          type="button"
          onClick={() => setForm({ id: null, slug: '', name: '', permissions: {} })}
          className="inline-flex items-center gap-1.5 rounded-lg border border-brand-600 px-3 py-1.5 text-xs font-semibold text-brand-700"
        >
          <Plus className="h-3.5 w-3.5" /> New role
        </button>
      </div>

      {form && (
        <form onSubmit={submit} className="space-y-3 rounded-lg border border-slate-200 bg-slate-50 p-3">
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            <label className="text-xs font-semibold text-slate-600">
              Role name
              <input
                required
                minLength={2}
                value={form.name}
                onChange={(e) =>
                  setForm({
                    ...form,
                    name: e.target.value,
                    slug: form.id ? form.slug : e.target.value.toLowerCase().replace(/[^a-z0-9]+/g, '_'),
                  })
                }
                className="mt-1 w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-sm"
              />
            </label>
            <label className="text-xs font-semibold text-slate-600">
              Slug
              <input
                required
                minLength={2}
                value={form.slug}
                onChange={(e) => setForm({ ...form, slug: e.target.value })}
                className="mt-1 w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-sm"
              />
            </label>
          </div>
          <div className="space-y-2">
            {Object.entries(grouped).map(([module, rows]) => (
              <div key={module}>
                <div className="text-[10px] font-bold uppercase tracking-wide text-slate-400">
                  {MODULE_LABELS[module] || module}
                </div>
                <div className="grid grid-cols-1 gap-1 sm:grid-cols-2 lg:grid-cols-3">
                  {rows.map((row) => (
                    <label key={row.code} className="flex items-center gap-1.5 text-xs text-slate-700">
                      <input
                        type="checkbox"
                        checked={Boolean(form.permissions?.[row.code])}
                        onChange={(e) =>
                          setForm({ ...form, permissions: { ...form.permissions, [row.code]: e.target.checked } })
                        }
                      />
                      {row.label}
                    </label>
                  ))}
                </div>
              </div>
            ))}
          </div>
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setForm(null)}
              className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-semibold text-slate-600"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={busy}
              className="inline-flex items-center gap-1.5 rounded-lg bg-brand-600 px-3 py-1.5 text-xs font-semibold text-white disabled:opacity-50"
            >
              {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Save className="h-3.5 w-3.5" />} Save role
            </button>
          </div>
        </form>
      )}

      {loading ? (
        <div className="flex items-center gap-2 text-sm text-slate-500">
          <Loader2 className="h-4 w-4 animate-spin" /> Loading roles…
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-2 md:grid-cols-2">
          {roles.map((role) => (
            <div key={`${role.is_system ? 'sys' : 'own'}-${role.id}`} className="rounded-lg border border-slate-200 p-2.5">
              <div className="flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <div className="truncate text-xs font-bold text-slate-800">{role.name}</div>
                  <div className="truncate text-[11px] text-slate-400">
                    {role.permissions.length} permission{role.permissions.length === 1 ? '' : 's'}
                    {role.is_system ? ' · system (read-only)' : ''}
                  </div>
                </div>
                {!role.is_system && (
                  <div className="flex shrink-0 items-center gap-2">
                    <button
                      type="button"
                      onClick={() =>
                        setForm({
                          id: role.id,
                          slug: role.slug,
                          name: role.name,
                          permissions: Object.fromEntries(role.permissions.map((c) => [c, true])),
                        })
                      }
                      className="text-[11px] font-semibold text-brand-700 hover:underline"
                    >
                      Edit
                    </button>
                    <button
                      type="button"
                      onClick={() => remove(role)}
                      disabled={busy}
                      className="inline-flex items-center gap-1 text-[11px] font-semibold text-rose-600 hover:underline disabled:opacity-50"
                    >
                      <Trash2 className="h-3 w-3" /> Delete
                    </button>
                  </div>
                )}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
