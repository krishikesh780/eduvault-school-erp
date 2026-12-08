import { useCallback, useEffect, useState } from 'react';
import { Loader2, Plus, Save, ShieldCheck, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import { apiFetch } from '../api/client';
import { SkeletonPanel } from './ui/Loading';

/** Custom roles for one tenant: a reusable bundle of permission codes. */
export default function RolesPanel({ onSaved }) {
  const [roles, setRoles] = useState([]);
  const [catalog, setCatalog] = useState([]);
  const [minimumRoles, setMinimumRoles] = useState([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [form, setForm] = useState(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await apiFetch('/school/roles');
      setRoles(res?.items || []);
      setCatalog(res?.catalog || []);
      setMinimumRoles(res?.minimum_roles || []);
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
    const group = row.group || 'General';
    acc[group] = acc[group] || [];
    acc[group].push(row);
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
      onSaved?.();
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
            <ShieldCheck className="h-4 w-4 text-brand-600" /> Roles
          </h2>
          <p className="text-xs text-slate-500">
            The minimum roles below are built in — add a custom one only when you need something extra.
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
            {Object.entries(grouped).map(([group, rows]) => (
              <div key={group}>
                <div className="text-[10px] font-bold uppercase tracking-wide text-slate-400">
                  {group}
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

      {minimumRoles.length ? (
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-4">
          {minimumRoles.map((role) => (
            <div key={role.key} className="rounded-lg border border-brand-100 bg-brand-50/40 p-2.5">
              <div className="text-xs font-bold text-slate-800">{role.label}</div>
              {role.job_title ? (
                <div className="text-[11px] text-slate-500">{role.job_title}</div>
              ) : null}
              <div className="mt-1 flex flex-wrap gap-1">
                {(role.caps || []).map((cap) => (
                  <span
                    key={cap}
                    className="rounded-full bg-white px-1.5 py-0.5 text-[10px] font-medium text-slate-600"
                  >
                    {cap}
                  </span>
                ))}
              </div>
            </div>
          ))}
        </div>
      ) : null}

      {loading ? (
        <div className="grid grid-cols-1 gap-2 md:grid-cols-2">
          <SkeletonPanel lines={2} />
          <SkeletonPanel lines={2} />
          <SkeletonPanel lines={2} />
          <SkeletonPanel lines={2} />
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
                    {typeof role.staff_count === 'number'
                      ? ` · ${role.staff_count} staff`
                      : ''}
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
