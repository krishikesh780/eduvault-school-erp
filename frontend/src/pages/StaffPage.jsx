import { useCallback, useEffect, useMemo, useState } from 'react';
import { Check, ChevronDown, ChevronRight, Loader2, Plus, Save, Trash2, UserCog } from 'lucide-react';
import { toast } from 'sonner';
import { apiFetch } from '../api/client';
import { useAuth } from '../context/AuthContext';
import RolesPanel from '../components/RolesPanel';
import { SkeletonTable } from '../components/ui/Loading';

const EMPTY_FORM = {
  name: '',
  email: '',
  password: '',
  phone: '',
  subject: '',
  role_label: '',
  role_id: null,
  permission_codes: [],
  is_active: true,
};

const ESSENTIAL_KEYS = ['website_editor', 'notice_publisher', 'enquiry_desk', 'team_admin'];

/**
 * Administration → Staff & Roles.
 * Everything on this page (roles, role labels, permission wording, the profile
 * field label) comes from the tenant's business-category catalog — nothing is
 * hardcoded per vertical, and codes are the only security contract.
 */
export default function StaffPage() {
  const { school, hasPermission } = useAuth();
  const [rows, setRows] = useState([]);
  const [presets, setPresets] = useState({});
  const [roleDefs, setRoleDefs] = useState([]);
  const [minimumRoles, setMinimumRoles] = useState([]);
  const [dbRoles, setDbRoles] = useState([]);
  const [permRows, setPermRows] = useState([]);
  const [fieldLabel, setFieldLabel] = useState('Subject / Dept');
  const [defaultRole, setDefaultRole] = useState('');
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [form, setForm] = useState(null);
  const [editingId, setEditingId] = useState(null);
  const [showFineTune, setShowFineTune] = useState(false);
  const [showMoreRoles, setShowMoreRoles] = useState(false);

  const canWrite = hasPermission('staff.write') || Boolean(school?.permissions?.manage_staff);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await apiFetch('/staff');
      setRows(res?.items || []);
      setPresets(res?.presets || {});
      setDbRoles(res?.roles || []);
      setPermRows(res?.permissions || []);
      setFieldLabel(res?.role_field_label || 'Subject / Dept');
      setDefaultRole(res?.default_role || '');
      setRoleDefs(Array.isArray(res?.role_defs) ? res.role_defs : []);
      setMinimumRoles(Array.isArray(res?.minimum_roles) ? res.minimum_roles : []);
    } catch (err) {
      toast.error(err.message || 'Could not load staff');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  // Minimum role model: the four job cards come first, the category's domain
  // roles (Teacher, Trainer, Doctor ...) sit under "More roles".
  const essentialCards = useMemo(() => {
    const essentials = roleDefs.filter((r) => r.tier === 'essential');
    const source = (minimumRoles.length ? minimumRoles : essentials).length
      ? minimumRoles.length
        ? minimumRoles
        : essentials
      : roleDefs;
    const order = (key) => {
      const idx = ESSENTIAL_KEYS.indexOf(key);
      return idx === -1 ? 99 : idx;
    };
    return [...source]
      .filter((r) => r.key)
      .sort((a, b) => order(a.key) - order(b.key))
      .map((def) => ({
        key: def.key,
        label: def.label || labelFor(def.key),
        jobTitle: def.job_title || '',
        caps: def.caps || [],
      }));
  }, [minimumRoles, roleDefs]);

  const essentialKeySet = useMemo(() => new Set(essentialCards.map((c) => c.key)), [essentialCards]);

  const extraRoles = useMemo(
    () =>
      (roleDefs.length ? roleDefs : [])
        .filter((r) => r.key && !essentialKeySet.has(r.key))
        .map((def) => ({ key: def.key, label: def.label || labelFor(def.key), tier: def.tier || 'extra' })),
    [roleDefs, essentialKeySet],
  );

  // "This person can: ..." — plain wording, taken from the category catalog.
  const codeLabels = useMemo(() => {
    const map = {};
    permRows.forEach((row) => {
      map[row.code] = row.label || row.code;
    });
    return map;
  }, [permRows]);

  // Custom roles the tenant created — offered under "More roles".
  const customOptions = useMemo(
    () =>
      dbRoles
        .filter((r) => !r.is_system)
        .map((r) => ({
          value: `role:${r.id}`,
          label: `${r.name} (custom)`,
          codes: r.permissions || [],
          roleId: r.id,
        })),
    [dbRoles],
  );

  function labelFor(key) {
    const def = roleDefs.find((r) => r.key === key);
    if (def?.label) return def.label;
    return String(key || '').replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
  }

  function startCreate() {
    const fallback = essentialCards[0]?.key || Object.keys(presets)[0] || '';
    const role = presets[defaultRole] ? defaultRole : fallback;
    setForm({
      ...EMPTY_FORM,
      role_label: role,
      permission_codes: [...(presets[role] || [])],
    });
    setShowFineTune(false);
    setShowMoreRoles(false);
    setEditingId(null);
  }

  function startEdit(row) {
    const boundRole = row.role_id ? dbRoles.find((r) => r.id === row.role_id) : null;
    const boundIsSystem = Boolean(boundRole?.is_system);
    const presetKeys = new Set(roleDefs.map((r) => r.key));
    const systemKey = boundIsSystem && presetKeys.has(boundRole.slug) ? boundRole.slug : null;
    setForm({
      name: row.name,
      email: row.email,
      password: '',
      phone: row.phone || '',
      subject: row.subject || '',
      role_label: boundIsSystem
        ? systemKey || row.role_key || row.role_label || ''
        : row.role_id
          ? ''
          : row.role_key || row.role_label || '',
      role_id: boundIsSystem ? null : row.role_id || null,
      permission_codes: [...(row.permission_codes || [])],
      is_active: Boolean(row.is_active),
    });
    const boundKey = (row.role_key || row.role_label || '').trim();
    setShowFineTune(false);
    setShowMoreRoles(Boolean(row.role_id) || !essentialKeySet.has(boundKey));
    setEditingId(row.id);
  }

  function pickOption(value) {
    if (value.startsWith('role:')) {
      const role = dbRoles.find((r) => `role:${r.id}` === value);
      setForm((prev) => ({
        ...prev,
        role_id: role?.id ?? null,
        role_label: '',
        permission_codes: [...(role?.permissions || [])],
      }));
      return;
    }
    const key = value.replace('preset:', '');
    setForm((prev) => ({
      ...prev,
      role_id: null,
      role_label: key,
      permission_codes: [...(presets[key] || [])],
    }));
  }

  function toggleCode(code) {
    setForm((prev) => ({
      ...prev,
      permission_codes: prev.permission_codes.includes(code)
        ? prev.permission_codes.filter((c) => c !== code)
        : [...prev.permission_codes, code],
    }));
  }

  async function submit(e) {
    e.preventDefault();
    if (!form) return;
    setBusy(true);
    try {
      const body = {
        name: form.name,
        phone: form.phone,
        subject: form.subject,
        role_label: form.role_label,
        role_id: form.role_id,
        permission_codes: form.permission_codes,
        is_active: form.is_active,
      };
      if (editingId) {
        if (form.email) body.email = form.email;
        if (form.password) body.password = form.password;
        await apiFetch(`/staff/${editingId}`, { method: 'PUT', body: JSON.stringify(body) });
        toast.success('Staff member updated');
      } else {
        await apiFetch('/staff', {
          method: 'POST',
          body: JSON.stringify({ ...body, email: form.email, password: form.password }),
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

  // Grouped permission checkboxes, wording from the category catalog.
  const grouped = useMemo(() => {
    const out = [];
    permRows.forEach((row) => {
      const group = row.group || 'General';
      let bucket = out.find((b) => b.group === group);
      if (!bucket) {
        bucket = { group, rows: [] };
        out.push(bucket);
      }
      bucket.rows.push(row);
    });
    return out;
  }, [permRows]);

  const currentValue = form
    ? form.role_id
      ? `role:${form.role_id}`
      : `preset:${form.role_label || defaultRole}`
    : '';

  if (!canWrite) {
    return (
      <div className="p-6 max-w-3xl mx-auto text-sm text-slate-600">
        You do not have permission to manage staff. Ask your account owner for the <b>Staff</b> permission.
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
            Invite your team and pick exactly what each one may open.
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
              {fieldLabel}
              <input
                value={form.subject}
                onChange={(e) => setForm({ ...form, subject: e.target.value })}
                className="mt-1 w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-sm"
              />
            </label>
          </div>

          <div>
            <p className="text-xs font-semibold text-slate-600">What will they do?</p>
            <p className="mt-0.5 text-[11px] text-slate-400">
              Pick one card — we fill in the permissions for you.
            </p>
            <div className="mt-2 grid grid-cols-1 gap-2 sm:grid-cols-2">
              {essentialCards.map((card) => {
                const selected = !form.role_id && form.role_label === card.key;
                return (
                  <button
                    key={card.key}
                    type="button"
                    onClick={() => pickOption(`preset:${card.key}`)}
                    className={`rounded-lg border p-2.5 text-left transition ${
                      selected
                        ? 'border-brand-500 bg-brand-50 ring-1 ring-brand-400'
                        : 'border-slate-200 bg-white hover:border-brand-300'
                    }`}
                  >
                    <span className="flex items-start justify-between gap-2">
                      <span className="text-sm font-semibold text-slate-800">{card.label}</span>
                      {selected ? <Check className="mt-0.5 h-4 w-4 shrink-0 text-brand-600" /> : null}
                    </span>
                    {card.jobTitle ? (
                      <span className="mt-0.5 block text-[11px] text-slate-500">{card.jobTitle}</span>
                    ) : null}
                    {card.caps.length ? (
                      <span className="mt-1.5 flex flex-wrap gap-1">
                        {card.caps.map((cap) => (
                          <span
                            key={cap}
                            className="rounded-full bg-slate-100 px-1.5 py-0.5 text-[10px] font-medium text-slate-600"
                          >
                            {cap}
                          </span>
                        ))}
                      </span>
                    ) : null}
                  </button>
                );
              })}
            </div>
            <p className="mt-2 text-[11px] text-slate-500">
              This person can:{' '}
              {form.permission_codes.length === 0
                ? 'nothing yet — open fine-tune below'
                : [
                    ...form.permission_codes.slice(0, 4).map((code) => codeLabels[code] || code),
                    ...(form.permission_codes.length > 4
                      ? [`+${form.permission_codes.length - 4} more`]
                      : []),
                  ].join(' · ')}
            </p>
          </div>

          <div className="rounded-lg border border-slate-200">
            <button
              type="button"
              onClick={() => setShowFineTune((v) => !v)}
              className="flex w-full items-center justify-between px-3 py-2 text-xs font-semibold text-slate-600"
            >
              <span>Fine-tune permissions ({form.permission_codes.length})</span>
              {showFineTune ? <ChevronDown className="h-4 w-4" /> : <ChevronRight className="h-4 w-4" />}
            </button>
            {showFineTune ? (
              <div className="space-y-2 border-t border-slate-100 px-3 py-2">
                {grouped.length === 0 ? (
                  <p className="text-xs text-slate-500">No permissions are available for this plan.</p>
                ) : (
                  grouped.map((bucket) => (
                    <div key={bucket.group}>
                      <p className="text-[10px] font-bold uppercase tracking-wide text-slate-400">
                        {bucket.group}
                      </p>
                      <div className="mt-1 grid grid-cols-1 gap-1.5 sm:grid-cols-2 lg:grid-cols-3">
                        {bucket.rows.map((row) => (
                          <label key={row.code} className="flex items-center gap-2 text-xs text-slate-700">
                            <input
                              type="checkbox"
                              checked={form.permission_codes.includes(row.code)}
                              onChange={() => toggleCode(row.code)}
                            />
                            {row.label}
                          </label>
                        ))}
                      </div>
                    </div>
                  ))
                )}
              </div>
            ) : null}
          </div>

          {extraRoles.length || customOptions.length ? (
            <div className="rounded-lg border border-slate-200">
              <button
                type="button"
                onClick={() => setShowMoreRoles((v) => !v)}
                className="flex w-full items-center justify-between px-3 py-2 text-xs font-semibold text-slate-600"
              >
                <span>More roles for your business</span>
                {showMoreRoles ? <ChevronDown className="h-4 w-4" /> : <ChevronRight className="h-4 w-4" />}
              </button>
              {showMoreRoles ? (
                <div className="flex flex-wrap gap-1.5 border-t border-slate-100 px-3 py-2">
                  {extraRoles.map((role) => {
                    const selected =
                      !form.role_id && (form.role_label === role.key || currentValue === `preset:${role.key}`);
                    return (
                      <button
                        key={role.key}
                        type="button"
                        onClick={() => pickOption(`preset:${role.key}`)}
                        className={`rounded-full border px-2.5 py-1 text-[11px] font-semibold ${
                          selected
                            ? 'border-brand-500 bg-brand-50 text-brand-700'
                            : 'border-slate-200 text-slate-600 hover:border-brand-300'
                        }`}
                      >
                        {role.label}
                      </button>
                    );
                  })}
                  {customOptions.map((role) => {
                    const selected = String(form.role_id) === String(role.roleId);
                    return (
                      <button
                        key={role.value}
                        type="button"
                        onClick={() => pickOption(role.value)}
                        className={`rounded-full border px-2.5 py-1 text-[11px] font-semibold ${
                          selected
                            ? 'border-brand-500 bg-brand-50 text-brand-700'
                            : 'border-dashed border-slate-300 text-slate-600 hover:border-brand-300'
                        }`}
                      >
                        {role.label}
                      </button>
                    );
                  })}
                </div>
              ) : null}
            </div>
          ) : null}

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
          <SkeletonTable rows={6} cols={5} className="rounded-none border-0" />
        ) : rows.length === 0 ? (
          <div className="p-6 text-sm text-slate-500">No staff yet. Add your first team member.</div>
        ) : (
          <table className="min-w-full text-sm">
            <thead className="bg-slate-50 text-left text-[11px] uppercase tracking-wide text-slate-500">
              <tr>
                <th className="px-4 py-2 font-semibold">Name</th>
                <th className="px-4 py-2 font-semibold">Email</th>
                <th className="px-4 py-2 font-semibold">Role</th>
                <th className="px-4 py-2 font-semibold">Access</th>
                <th className="px-4 py-2 font-semibold">Status</th>
                <th className="px-4 py-2 font-semibold text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {rows.map((row) => {
                const custom = row.role_id ? dbRoles.find((r) => r.id === row.role_id) : null;
                const roleName = custom?.name || labelFor(row.role_label || row.role_key);
                return (
                  <tr key={row.id}>
                    <td className="px-4 py-2 font-medium text-slate-800">
                      {row.name}
                      {row.subject ? <span className="block text-[11px] text-slate-400">{row.subject}</span> : null}
                    </td>
                    <td className="px-4 py-2 text-slate-600">{row.email}</td>
                    <td className="px-4 py-2 text-slate-600">{roleName}</td>
                    <td className="px-4 py-2 text-slate-500">
                      {(row.permission_codes || []).length} permission
                      {(row.permission_codes || []).length === 1 ? '' : 's'}
                    </td>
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
                );
              })}
            </tbody>
          </table>
        )}
      </div>

      <RolesPanel onSaved={load} permissionRows={permRows} />
    </div>
  );
}
