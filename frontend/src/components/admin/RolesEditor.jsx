// Roles & Permissions editor (platform + tenant roles).
//
// Roles are DATA (`roles` + `role_permissions`), never code branches: the
// permission catalog comes from the API and system roles are read-only.
import { useEffect, useMemo, useState } from 'react';
import { Loader2, Plus, Save, ShieldCheck, Trash2 } from 'lucide-react';
import { apiFetch } from '../../api/client';

const inputClass =
  'w-full rounded-lg border border-orange-200/80 px-2.5 py-1.5 text-xs text-[#1D2B4F] focus:outline-none focus:border-[#EE6330]';

export default function RolesEditor({ platformOnly = false }) {
  const [catalog, setCatalog] = useState(null);
  const [roles, setRoles] = useState([]);
  const [selected, setSelected] = useState(null);
  const [codes, setCodes] = useState([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [draft, setDraft] = useState({ slug: '', name: '' });

  const isPlatformRole = (role) =>
    role.school_id == null &&
    ((role.slug || '').startsWith('platform_') ||
      (role.permissions || []).every((c) => !c || /^(platform|audit|settings)\./.test(c)));

  const isPlatformCode = (code) => /^(platform|audit|settings)\./.test(code || '');

  const load = async () => {
    setLoading(true);
    setError('');
    try {
      const [cat, list] = await Promise.all([
        apiFetch('/admin/access/catalog'),
        apiFetch('/admin/roles'),
      ]);
      setCatalog(cat);
      const rows = list?.items || [];
      const scoped = platformOnly ? rows.filter(isPlatformRole) : rows;
      setRoles(scoped);
      // Select the first role so the panel is never an empty placeholder.
      if (scoped.length && !scoped.some((r) => r.id === selected?.id)) {
        setSelected(scoped[0]);
        setCodes(scoped[0].permissions || []);
      }
    } catch (e) {
      setError(e?.message || 'Could not load roles.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, []);

  const pick = (role) => {
    setSelected(role);
    setCodes(role.permissions || []);
    setError('');
  };

  const toggle = (code) =>
    setCodes((prev) => (prev.includes(code) ? prev.filter((c) => c !== code) : [...prev, code]));

  const grouped = useMemo(() => {
    const map = new Map();
    (catalog?.permissions || [])
      .filter((p) => !platformOnly || isPlatformCode(p.code))
      .forEach((p) => {
        if (!map.has(p.module)) map.set(p.module, []);
        map.get(p.module).push(p);
      });
    return [...map.entries()];
  }, [catalog, platformOnly]);

  const save = async () => {
    if (!selected || selected.is_system) return;
    setBusy('save');
    setError('');
    try {
      await apiFetch(`/admin/roles/${selected.id}`, {
        method: 'PUT',
        body: JSON.stringify({ slug: selected.slug, name: selected.name, permissions: codes, school_id: selected.school_id }),
      });
      await load();
    } catch (e) {
      setError(e?.message || 'Could not save the role.');
    } finally {
      setBusy('');
    }
  };

  const create = async () => {
    if (!draft.slug || !draft.name) {
      setError('Role key and name are required.');
      return;
    }
    setBusy('create');
    setError('');
    try {
      await apiFetch('/admin/roles', {
        method: 'POST',
        body: JSON.stringify({ slug: draft.slug, name: draft.name, permissions: codes, school_id: null }),
      });
      setDraft({ slug: '', name: '' });
      await load();
    } catch (e) {
      setError(e?.message || 'Could not create the role.');
    } finally {
      setBusy('');
    }
  };

  const remove = async () => {
    if (!selected || selected.is_system) return;
    if (!window.confirm(`Delete role "${selected.name}"? Members lose these permissions.`)) return;
    setBusy('delete');
    try {
      await apiFetch(`/admin/roles/${selected.id}`, { method: 'DELETE' });
      setSelected(null);
      setCodes([]);
      await load();
    } catch (e) {
      setError(e?.message || 'Could not delete the role.');
    } finally {
      setBusy('');
    }
  };

  if (loading) {
    return (
      <div className="flex items-center gap-2 rounded-2xl border border-orange-100 bg-white p-5 text-xs text-gray-500">
        <Loader2 className="h-4 w-4 animate-spin" /> Loading roles…
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div className="rounded-2xl border border-orange-100 bg-white p-4 shadow-sm">
        <div className="mb-2 flex items-center gap-2 text-sm font-bold text-[#1D2B4F]">
          <ShieldCheck className="h-4 w-4 text-[#EE6330]" /> Roles &amp; Permissions
          <span className="ml-1 text-[10px] font-semibold text-gray-400">
            {roles.length} {platformOnly ? 'platform' : ''} roles · system roles are read-only
          </span>
        </div>
        <div className="flex flex-wrap items-end gap-2">
          <label className="text-[10px] font-bold text-gray-500">
            Role key
            <input
              value={draft.slug}
              onChange={(e) => setDraft((d) => ({ ...d, slug: e.target.value }))}
              placeholder="accountant"
              className={`${inputClass} mt-1 w-40 font-mono`}
            />
          </label>
          <label className="text-[10px] font-bold text-gray-500">
            Name
            <input
              value={draft.name}
              onChange={(e) => setDraft((d) => ({ ...d, name: e.target.value }))}
              placeholder="Accountant"
              className={`${inputClass} mt-1 w-44`}
            />
          </label>
          <button
            type="button"
            onClick={create}
            disabled={busy === 'create'}
            className="inline-flex items-center gap-1.5 rounded-lg bg-[#1D2B4F] px-3 py-2 text-[11px] font-bold text-white hover:bg-[#15203c] disabled:opacity-50"
          >
            {busy === 'create' ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Plus className="h-3.5 w-3.5" />} Create role
          </button>
        </div>
      </div>

      {error && <div className="rounded-lg bg-red-50 px-3 py-2 text-[11px] font-semibold text-red-700">{error}</div>}

      <div className="grid gap-4 lg:grid-cols-[240px_1fr]">
        <div className="space-y-1.5 rounded-2xl border border-orange-100 bg-white p-3 shadow-sm">
          {roles.map((role) => (
            <button
              key={`${role.school_id || 'platform'}-${role.slug}`}
              type="button"
              onClick={() => pick(role)}
              className={`w-full rounded-lg px-2.5 py-1.5 text-left text-[11px] font-semibold transition ${
                selected?.slug === role.slug && selected?.id === role.id
                  ? 'bg-[#1D2B4F] text-white'
                  : 'text-gray-600 hover:bg-[#FFF7ED]'
              }`}
            >
              <span className="flex items-center justify-between gap-2">
                <span className="truncate">{role.name}</span>
                <span className="shrink-0 text-[9px] font-bold opacity-70">
                  {role.is_system ? 'system' : `${(role.permissions || []).length}`}
                </span>
              </span>
              <code className="text-[9px] opacity-60">{role.slug}</code>
            </button>
          ))}
          {!roles.length && <p className="py-4 text-center text-[11px] text-gray-400">No roles yet.</p>}
        </div>

        <div className="rounded-2xl border border-orange-100 bg-white p-4 shadow-sm">
          {!selected ? (
            <p className="py-10 text-center text-[11px] text-gray-400">Pick a role to review its permissions.</p>
          ) : (
            <>
              <div className="mb-3 flex items-center justify-between">
                <div>
                  <p className="text-xs font-bold text-[#1D2B4F]">{selected.name}</p>
                  <p className="text-[10px] text-gray-400">
                    {selected.is_system ? 'System role · read-only' : `Custom role · ${codes.length} permissions`}
                  </p>
                </div>
                {!selected.is_system && (
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={remove}
                      disabled={!!busy}
                      className="inline-flex items-center gap-1 rounded-lg border border-red-200 px-2 py-1 text-[10px] font-bold text-red-600 hover:bg-red-50 disabled:opacity-50"
                    >
                      <Trash2 className="h-3 w-3" /> Delete
                    </button>
                    <button
                      type="button"
                      onClick={save}
                      disabled={!!busy}
                      className="inline-flex items-center gap-1 rounded-lg bg-[#EE6330] px-2.5 py-1 text-[10px] font-bold text-white hover:bg-[#d9561f] disabled:opacity-50"
                    >
                      {busy === 'save' ? <Loader2 className="h-3 w-3 animate-spin" /> : <Save className="h-3 w-3" />} Save
                    </button>
                  </div>
                )}
              </div>

              <div className="max-h-[420px] space-y-3 overflow-y-auto pr-1">
                {grouped.map(([module, perms]) => (
                  <div key={module}>
                    <p className="mb-1 text-[9px] font-black uppercase tracking-wider text-gray-400">{module}</p>
                    <div className="grid gap-1 sm:grid-cols-2">
                      {perms.map((p) => (
                        <label
                          key={p.code}
                          className={`flex items-center gap-1.5 rounded-md px-1.5 py-1 text-[10px] font-semibold ${
                            codes.includes(p.code) ? 'bg-emerald-50 text-emerald-800' : 'text-gray-600'
                          }`}
                        >
                          <input
                            type="checkbox"
                            checked={codes.includes(p.code)}
                            disabled={Boolean(selected.is_system)}
                            onChange={() => toggle(p.code)}
                          />
                          <span className="truncate">{p.label}</span>
                          <code className="ml-auto text-[8px] text-gray-400">{p.code}</code>
                        </label>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
