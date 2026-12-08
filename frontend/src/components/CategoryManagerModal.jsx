// Website Themes → Categories: CRUD for the DB-backed business-vertical catalog.
//
// A new industry is a row here — no deploy, no code change. Modules assigned to
// a vertical flow straight into the client workspace and the access matrix.
import { useEffect, useMemo, useState } from 'react';
import { Layers, Loader2, Plus, Save, Trash2, X } from 'lucide-react';
import { apiFetch } from '../api/client';
import { SkeletonList } from './ui/Loading';

const BLANK = {
  key: '',
  label: '',
  short: '',
  blurb: '',
  emoji: '',
  edu: false,
  sort_order: 100,
  is_active: true,
  module_keys: [],
};

function toText(list) {
  return (list || []).join(', ');
}

function toList(text) {
  return String(text || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
}

const NOTICE_WORDING_FIELDS = [
  ['board_label', 'Board label', 'Announcements'],
  ['heading', 'Heading', 'News & Updates'],
  ['intro', 'Intro line', ''],
  ['search_placeholder', 'Search placeholder', 'Search announcements…'],
  ['empty', 'Empty state', 'No announcements yet.'],
];

/** Keep only the five editable wording keys (types/default_notice are derived). */
function wordingOf(copy) {
  const src = copy && typeof copy === 'object' ? copy : {};
  return Object.fromEntries(
    NOTICE_WORDING_FIELDS.map(([key]) => [key, src[key] ? String(src[key]) : '']),
  );
}

export default function CategoryManagerModal({ open, onClose, onSaved }) {
  const [items, setItems] = useState([]);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState('');
  const [error, setError] = useState('');
  const [form, setForm] = useState(null);
  const [modulesText, setModulesText] = useState('');
  // Per-category sidebar wording: { module_key: 'Members' } — the client
  // dashboard falls back to the Super Admin registry label once that is custom.
  const [labels, setLabels] = useState({});
  const [groups, setGroups] = useState({});
  // Notice Board vocabulary for this vertical (types + board wording).
  const [noticeTypesText, setNoticeTypesText] = useState('');
  const [noticeWording, setNoticeWording] = useState({});
  // Staff & Roles vocabulary for this vertical (role presets + permission wording).
  const [staffFieldLabel, setStaffFieldLabel] = useState('');
  const [staffRoles, setStaffRoles] = useState([]);
  const [staffPerms, setStaffPerms] = useState({});

  const reload = async () => {
    setLoading(true);
    setError('');
    try {
      const data = await apiFetch('/admin/catalog/categories');
      setItems(data?.items || []);
    } catch (e) {
      setError(e?.message || 'Could not load categories.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (open) reload();
  }, [open]);

  const knownModules = useMemo(() => {
    const set = new Set();
    items.forEach((c) => (c.module_keys || []).forEach((k) => set.add(k)));
    return [...set].sort();
  }, [items]);

  const startEdit = (row) => {
    setForm({ ...row });
    setModulesText(toText(row.module_keys));
    setLabels(row.module_labels || {});
    setGroups(row.module_groups || {});
    setNoticeTypesText(toText(row.notice_types));
    setNoticeWording(wordingOf(row.notice_copy));
    setStaffFieldLabel(row.staff_role_field_label || '');
    setStaffRoles(
      (row.staff_roles || []).map((r) => ({
        key: r.key || '',
        label: r.label || '',
        permissions: (r.permissions || []).join(', '),
        // Minimum role model metadata — round-trip it so a save never demotes
        // the four job cards to "more roles".
        tier: r.tier || '',
        job_title: r.job_title || '',
        caps: (r.caps || []).join(', '),
      })),
    );
    setStaffPerms(
      Object.fromEntries(
        Object.entries(row.staff_permissions || {}).map(([code, meta]) => [
          code,
          `${meta?.label || ''}${meta?.group ? ` | ${meta.group}` : ''}`,
        ]),
      ),
    );
    setError('');
  };

  const startCreate = () => {
    setForm({ ...BLANK, sort_order: (items.length + 1) * 10 });
    setModulesText('');
    setLabels({});
    setGroups({});
    setNoticeTypesText('');
    setNoticeWording({});
    setStaffFieldLabel('');
    setStaffRoles([]);
    setStaffPerms({});
    setError('');
  };

  const patch = (key, value) => setForm((f) => ({ ...f, [key]: value }));

  const cleanMap = (map) =>
    Object.fromEntries(
      Object.entries(map || {})
        .map(([k, v]) => [k, String(v || '').trim()])
        .filter(([, v]) => v)
    );

  const save = async () => {
    if (!form) return;
    const label = String(form.label || '').trim();
    const key = String(form.key || '').trim().toLowerCase().replace(/\s+/g, '_');
    if (!label || !key) {
      setError('Key and label are required.');
      return;
    }
    const payload = {
      label,
      short: form.short || label,
      blurb: form.blurb || '',
      emoji: form.emoji || '',
      edu: Boolean(form.edu),
      sort_order: Number(form.sort_order) || 100,
      is_active: Boolean(form.is_active),
      module_keys: toList(modulesText),
      module_labels: cleanMap(labels),
      module_groups: cleanMap(groups),
      notice_types: toList(noticeTypesText),
      notice_copy: cleanMap(noticeWording),
      staff_role_field_label: String(staffFieldLabel || '').trim(),
      staff_roles: staffRoles
        .filter((r) => String(r.label || '').trim())
        .map((r) => ({
          key: String(r.key || '').trim(),
          label: String(r.label || '').trim(),
          is_system: true,
          permissions: toList(r.permissions),
          tier: r.tier === 'essential' ? 'essential' : 'extra',
          job_title: String(r.job_title || '').trim(),
          caps: toList(r.caps),
        })),
      staff_permissions: Object.fromEntries(
        Object.entries(staffPerms)
          .map(([code, value]) => {
            const [label, group] = String(value || '').split('|');
            return [code, { label: String(label || '').trim(), group: String(group || '').trim() }];
          })
          .filter(([, meta]) => meta.label),
      ),
    };
    setSaving(key);
    setError('');
    try {
      if (form.id) {
        await apiFetch(`/admin/catalog/categories/${form.key}`, {
          method: 'PUT',
          body: JSON.stringify(payload),
        });
      } else {
        await apiFetch('/admin/catalog/categories', {
          method: 'POST',
          body: JSON.stringify({ ...payload, key }),
        });
      }
      await reload();
      setForm(null);
      onSaved?.();
    } catch (e) {
      setError(e?.message || 'Could not save the category.');
    } finally {
      setSaving('');
    }
  };

  const retire = async (row) => {
    if (!window.confirm(`Retire "${row.label}"? Existing clients keep working; it just stops being offered.`)) {
      return;
    }
    setSaving(row.key);
    try {
      await apiFetch(`/admin/catalog/categories/${row.key}`, { method: 'DELETE' });
      await reload();
      onSaved?.();
    } catch (e) {
      setError(e?.message || 'Could not retire the category.');
    } finally {
      setSaving('');
    }
  };

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-black/50 p-4">
      <div className="my-6 flex w-full max-w-4xl flex-col rounded-2xl bg-white shadow-xl">
        <div className="flex items-center justify-between border-b border-gray-100 px-5 py-3">
          <div className="flex items-center gap-2 text-sm font-bold text-[#1D2B4F]">
            <Layers className="h-4 w-4 text-[#EE6330]" /> Business Categories
            <span className="ml-1 text-[10px] font-semibold text-gray-400">
              {items.length} verticals · drives module sets &amp; access matrix
            </span>
          </div>
          <button type="button" onClick={onClose} className="rounded-md p-1 text-gray-400 hover:bg-gray-100">
            <X className="h-4 w-4" />
          </button>
        </div>

        {error && <div className="mx-5 mt-3 rounded-lg bg-red-50 px-3 py-2 text-[11px] font-semibold text-red-700">{error}</div>}

        <div className="grid gap-4 p-5 md:grid-cols-[1.1fr_1fr]">
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <p className="text-[10px] font-black uppercase tracking-wider text-gray-400">Catalog</p>
              <button
                type="button"
                onClick={startCreate}
                className="inline-flex items-center gap-1 rounded-lg bg-[#EE6330] px-2.5 py-1 text-[10px] font-bold text-white hover:bg-[#d9561f]"
              >
                <Plus className="h-3 w-3" /> New
              </button>
            </div>
            <div className="max-h-[420px] space-y-1.5 overflow-y-auto pr-1">
              {loading && (
                <SkeletonList rows={5} className="-mx-4" />
              )}
              {!loading && !items.length && <p className="py-6 text-xs text-gray-400">No categories yet.</p>}
              {items.map((row) => (
                <button
                  key={row.key}
                  type="button"
                  onClick={() => startEdit(row)}
                  className={`w-full rounded-xl border px-3 py-2 text-left transition ${
                    form?.key === row.key ? 'border-[#EE6330] bg-orange-50' : 'border-gray-100 hover:border-orange-200'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="truncate text-xs font-bold text-[#1D2B4F]">
                      {row.emoji ? `${row.emoji} ` : ''}
                      {row.label}
                    </span>
                    <span className="shrink-0 text-[9px] font-bold text-gray-400">
                      {(row.module_keys || []).length} mod · {row.theme_count || 0} themes
                    </span>
                  </div>
                  <div className="mt-0.5 flex items-center gap-1.5 text-[9px] font-semibold text-gray-400">
                    <code className="rounded bg-gray-100 px-1">{row.key}</code>
                    {row.edu && <span className="text-emerald-600">edu</span>}
                    {!row.is_active && <span className="text-red-500">retired</span>}
                  </div>
                </button>
              ))}
            </div>
          </div>

          <div className="space-y-2">
            {!form ? (
              <div className="rounded-xl border border-dashed border-gray-200 px-4 py-10 text-center text-[11px] text-gray-400">
                Pick a category to edit, or create a new vertical.
              </div>
            ) : (
              <>
                <div className="flex items-center justify-between">
                  <p className="text-[10px] font-black uppercase tracking-wider text-gray-400">
                    {form.id ? 'Edit category' : 'New category'}
                  </p>
                  <div className="flex items-center gap-1.5">
                    {form.id && (
                      <button
                        type="button"
                        onClick={() => retire(form)}
                        disabled={saving === form.key}
                        className="inline-flex items-center gap-1 rounded-lg border border-red-200 px-2 py-1 text-[10px] font-bold text-red-600 hover:bg-red-50 disabled:opacity-50"
                      >
                        <Trash2 className="h-3 w-3" /> Retire
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={save}
                      disabled={!!saving}
                      className="inline-flex items-center gap-1 rounded-lg bg-[#1D2B4F] px-2.5 py-1 text-[10px] font-bold text-white hover:bg-[#15203c] disabled:opacity-50"
                    >
                      {saving ? <Loader2 className="h-3 w-3 animate-spin" /> : <Save className="h-3 w-3" />} Save
                    </button>
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <label className="text-[10px] font-bold text-gray-500">
                    Key
                    <input
                      value={form.key}
                      disabled={Boolean(form.id)}
                      onChange={(e) => patch('key', e.target.value)}
                      placeholder="restaurant"
                      className="mt-1 w-full rounded-lg border border-gray-200 px-2 py-1.5 text-xs font-semibold text-[#1D2B4F] disabled:bg-gray-50 disabled:text-gray-400"
                    />
                  </label>
                  <label className="text-[10px] font-bold text-gray-500">
                    Label
                    <input
                      value={form.label}
                      onChange={(e) => patch('label', e.target.value)}
                      placeholder="Restaurant"
                      className="mt-1 w-full rounded-lg border border-gray-200 px-2 py-1.5 text-xs font-semibold text-[#1D2B4F]"
                    />
                  </label>
                  <label className="text-[10px] font-bold text-gray-500">
                    Short (hint)
                    <input
                      value={form.short || ''}
                      onChange={(e) => patch('short', e.target.value)}
                      className="mt-1 w-full rounded-lg border border-gray-200 px-2 py-1.5 text-xs text-[#1D2B4F]"
                    />
                  </label>
                  <label className="text-[10px] font-bold text-gray-500">
                    Emoji
                    <input
                      value={form.emoji || ''}
                      onChange={(e) => patch('emoji', e.target.value)}
                      placeholder="🍽️"
                      className="mt-1 w-full rounded-lg border border-gray-200 px-2 py-1.5 text-xs text-[#1D2B4F]"
                    />
                  </label>
                </div>

                <label className="block text-[10px] font-bold text-gray-500">
                  Modules (comma separated keys)
                  <input
                    value={modulesText}
                    onChange={(e) => setModulesText(e.target.value)}
                    placeholder="menu, reservations, orders"
                    className="mt-1 w-full rounded-lg border border-gray-200 px-2 py-1.5 font-mono text-[11px] text-[#1D2B4F]"
                  />
                </label>
                {knownModules.length > 0 && (
                  <div className="flex flex-wrap gap-1">
                    {knownModules.slice(0, 18).map((m) => (
                      <button
                        key={m}
                        type="button"
                        onClick={() => setModulesText((t) => (toList(t).includes(m) ? t : `${t ? `${t}, ` : ''}${m}`))}
                        className="rounded-md bg-gray-100 px-1.5 py-0.5 font-mono text-[9px] font-bold text-gray-500 hover:bg-orange-100 hover:text-[#1D2B4F]"
                      >
                        +{m}
                      </button>
                    ))}
                  </div>
                )}

                {toList(modulesText).length > 0 && (
                  <div className="space-y-1.5">
                    <p className="text-[10px] font-bold text-gray-500">
                      Wording per module
                      <span className="ml-1 font-normal text-gray-400">
                        (sidebar + dashboard label/group for this vertical)
                      </span>
                    </p>
                    <div className="max-h-44 space-y-1 overflow-y-auto pr-1">
                      {toList(modulesText).map((m) => (
                        <div key={m} className="grid grid-cols-[64px_1fr_1fr] items-center gap-1.5">
                          <code className="truncate rounded bg-gray-100 px-1 py-0.5 font-mono text-[9px] font-bold text-gray-500">
                            {m}
                          </code>
                          <input
                            value={labels[m] || ''}
                            onChange={(e) => setLabels((prev) => ({ ...prev, [m]: e.target.value }))}
                            placeholder="Label (Members)"
                            className="w-full rounded-lg border border-gray-200 px-2 py-1 text-[11px] font-semibold text-[#1D2B4F]"
                          />
                          <input
                            value={groups[m] || ''}
                            onChange={(e) => setGroups((prev) => ({ ...prev, [m]: e.target.value }))}
                            placeholder="Group (Campus)"
                            className="w-full rounded-lg border border-gray-200 px-2 py-1 text-[11px] text-[#1D2B4F]"
                          />
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                <div className="space-y-1.5 rounded-xl border border-orange-100 bg-orange-50/40 p-2.5">
                  <p className="text-[10px] font-bold text-gray-600">
                    Notice Board
                    <span className="ml-1 font-normal text-gray-400">
                      (types + wording this vertical sees in Communication → notices)
                    </span>
                  </p>
                  <input
                    value={noticeTypesText}
                    onChange={(e) => setNoticeTypesText(e.target.value)}
                    placeholder="Deadline, Compliance, Service Update, Circular"
                    className="w-full rounded-lg border border-gray-200 px-2 py-1.5 text-[11px] font-semibold text-[#1D2B4F]"
                  />
                  <p className="text-[9px] font-semibold uppercase tracking-wide text-gray-400">Board wording</p>
                  <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
                    {NOTICE_WORDING_FIELDS.map(([key, label, hint]) => (
                      <input
                        key={key}
                        value={noticeWording[key] || ''}
                        onChange={(e) => setNoticeWording((prev) => ({ ...prev, [key]: e.target.value }))}
                        placeholder={`${label} — ${hint || 'built-in'}`}
                        className="w-full rounded-lg border border-gray-200 px-2 py-1 text-[11px] text-[#1D2B4F]"
                      />
                    ))}
                  </div>
                  <p className="text-[9px] text-gray-400">Blank = built-in wording for this vertical.</p>
                </div>

                <div className="space-y-1.5 rounded-xl border border-blue-100 bg-blue-50/40 p-2.5">
                  <p className="text-[10px] font-bold text-gray-600">
                    Staff roles &amp; permissions
                    <span className="ml-1 font-normal text-gray-400">
                      (roles offered in Administration → Staff &amp; Roles, and the wording of each permission)
                    </span>
                  </p>
                  <input
                    value={staffFieldLabel}
                    onChange={(e) => setStaffFieldLabel(e.target.value)}
                    placeholder="Profile field label — Subject / Dept"
                    className="w-full rounded-lg border border-gray-200 px-2 py-1.5 text-[11px] font-semibold text-[#1D2B4F]"
                  />
                  <p className="text-[9px] font-semibold uppercase tracking-wide text-gray-400">Roles (label = codes, comma separated)</p>
                  <div className="max-h-44 space-y-1 overflow-y-auto pr-1">
                    {staffRoles.map((role, index) => (
                      <div key={`${role.key}-${index}`} className="grid grid-cols-[1fr_1.4fr] items-center gap-1.5">
                        <div className="flex items-center gap-1">
                          {role.tier === 'essential' ? (
                            <span className="shrink-0 rounded bg-amber-50 px-1 text-[8px] font-bold uppercase text-amber-700">
                              core
                            </span>
                          ) : null}
                          <input
                            value={role.label}
                            onChange={(e) =>
                              setStaffRoles((prev) =>
                                prev.map((r, i) => (i === index ? { ...r, label: e.target.value } : r)),
                              )
                            }
                            placeholder="Principal"
                            className="w-full rounded-lg border border-gray-200 px-2 py-1 text-[11px] font-semibold text-[#1D2B4F]"
                          />
                        </div>
                        <input
                          value={role.permissions}
                          onChange={(e) =>
                            setStaffRoles((prev) =>
                              prev.map((r, i) => (i === index ? { ...r, permissions: e.target.value } : r)),
                            )
                          }
                          placeholder="students.read, fees.collect"
                          className="w-full rounded-lg border border-gray-200 px-2 py-1 font-mono text-[10px] text-gray-600"
                        />
                      </div>
                    ))}
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setStaffRoles((prev) => [...prev, { key: '', label: '', permissions: '' }])}
                      className="rounded-md bg-white px-2 py-1 text-[10px] font-bold text-[#1D2B4F] ring-1 ring-gray-200 hover:bg-gray-50"
                    >
                      + Add role
                    </button>
                    <span className="text-[9px] text-gray-400">Key is derived from the label.</span>
                  </div>
                  <p className="text-[9px] font-semibold uppercase tracking-wide text-gray-400">Permission wording (label | group)</p>
                  <div className="max-h-44 space-y-1 overflow-y-auto pr-1">
                    {Object.keys(staffPerms).map((code) => (
                      <div key={code} className="grid grid-cols-[110px_1fr] items-center gap-1.5">
                        <code className="truncate rounded bg-white px-1 py-0.5 font-mono text-[9px] font-bold text-gray-500">
                          {code}
                        </code>
                        <input
                          value={staffPerms[code] || ''}
                          onChange={(e) => setStaffPerms((prev) => ({ ...prev, [code]: e.target.value }))}
                          placeholder="View students | Students"
                          className="w-full rounded-lg border border-gray-200 px-2 py-1 text-[11px] text-[#1D2B4F]"
                        />
                      </div>
                    ))}
                  </div>
                  <p className="text-[9px] text-gray-400">
                    Codes stay fixed (they are the security contract); only labels and groups change per vertical.
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-3 pt-1">
                  <label className="flex items-center gap-1.5 text-[10px] font-bold text-gray-500">
                    <input type="checkbox" checked={!!form.edu} onChange={(e) => patch('edu', e.target.checked)} /> Education vertical
                  </label>
                  <label className="flex items-center gap-1.5 text-[10px] font-bold text-gray-500">
                    <input
                      type="checkbox"
                      checked={form.is_active !== false}
                      onChange={(e) => patch('is_active', e.target.checked)}
                    />{' '}
                    Offered
                  </label>
                  <label className="ml-auto flex items-center gap-1.5 text-[10px] font-bold text-gray-500">
                    Order
                    <input
                      type="number"
                      value={form.sort_order ?? 100}
                      onChange={(e) => patch('sort_order', e.target.value)}
                      className="w-16 rounded-lg border border-gray-200 px-2 py-1 text-xs"
                    />
                  </label>
                </div>
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
