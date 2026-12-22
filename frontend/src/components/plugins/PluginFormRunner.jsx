import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ClipboardList,
  FlaskConical,
  Loader2,
  RefreshCw,
  RotateCcw,
  Save,
} from 'lucide-react';
import { toast } from 'sonner';
import { apiFetch } from '../../api/client';

/**
 * Generic plugin test bench.
 *
 * The Super Admin console never writes as itself: it mints a short-lived token
 * for this vertical's *sandbox* tenant and then calls the real tenant API, so
 * "fill the form and store data" exercises the exact code a client will run —
 * without touching any real client's rows.
 */
async function sandboxFetch(token, path, options = {}) {
  const res = await fetch(`/api/v1${path}`, {
    ...options,
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
      ...(options.headers || {}),
    },
  });
  if (!res.ok) {
    let msg = `Request failed (${res.status})`;
    try {
      const err = await res.json();
      const detail = err?.detail;
      msg = (detail && typeof detail === 'object' ? detail.message : detail) || err?.message || msg;
    } catch {
      /* non-JSON error body */
    }
    const error = new Error(msg);
    error.status = res.status;
    throw error;
  }
  if (res.status === 204) return null;
  return res.json();
}

function defaultsFor(fields) {
  const out = {};
  (fields || []).forEach((f) => {
    out[f.name] = f.default !== undefined && f.default !== null ? String(f.default) : '';
  });
  return out;
}

function FieldInput({ field, value, onChange, disabled }) {
  const common =
    'w-full rounded-xl border border-gray-200 px-2.5 py-2 text-xs text-[#1D2B4F] outline-none focus:border-[#EE6330] disabled:bg-gray-50';
  if (field.type === 'select') {
    return (
      <select value={value} onChange={(e) => onChange(e.target.value)} disabled={disabled} className={common}>
        {(field.options || []).map((opt) => (
          <option key={opt} value={opt}>
            {opt}
          </option>
        ))}
      </select>
    );
  }
  if (field.type === 'textarea') {
    return (
      <textarea
        value={value}
        onChange={(e) => onChange(e.target.value)}
        disabled={disabled}
        rows={field.rows || 2}
        placeholder={field.placeholder || ''}
        className={common}
      />
    );
  }
  return (
    <input
      type={field.type === 'tel' ? 'tel' : field.type === 'number' ? 'number' : field.type || 'text'}
      value={value}
      onChange={(e) => onChange(e.target.value)}
      disabled={disabled}
      min={field.min}
      max={field.max}
      step={field.step}
      placeholder={field.placeholder || ''}
      className={common}
    />
  );
}

export default function PluginFormRunner({ moduleKey, form, onSaved, category = '' }) {
  const [preview, setPreview] = useState(null);
  const mintingRef = useRef(null);
  const [token, setToken] = useState('');
  const [minting, setMinting] = useState(true);
  const [tokenError, setTokenError] = useState('');
  const [values, setValues] = useState(() => defaultsFor(form?.fields));
  const [saving, setSaving] = useState(false);
  const [rows, setRows] = useState([]);
  const [listBusy, setListBusy] = useState(false);
  const [listError, setListError] = useState('');
  const [justSaved, setJustSaved] = useState(null);

  const mint = useCallback(async () => {
    // React dev double-mounts the effect; collapsing concurrent mints into one
    // request keeps the sandbox identity from being inserted twice.
    if (mintingRef.current) return mintingRef.current;
    setMinting(true);
    setTokenError('');
    const qs = category ? `?category=${encodeURIComponent(category)}` : '';
    const promise = apiFetch(`/plugins/admin/registry/${moduleKey}/sandbox/token${qs}`, { method: 'POST' })
      .then((res) => {
        setToken(res.access_token);
        setPreview(res);
        return res.access_token;
      })
      .catch((err) => {
        setTokenError(err.message || 'Could not open the sandbox.');
        return '';
      })
      .finally(() => {
        mintingRef.current = null;
        setMinting(false);
      });
    mintingRef.current = promise;
    return promise;
  }, [moduleKey, category]);

  useEffect(() => {
    setValues(defaultsFor(form?.fields));
    setRows([]);
    setJustSaved(null);
    mint();
  }, [mint, form]);

  const itemsKey = form?.items_key || 'items';
  const columns = form?.columns || [];

  const loadRows = useCallback(
    async (tok) => {
      const auth = tok || token;
      if (!auth || !form?.list) return;
      setListBusy(true);
      setListError('');
      try {
        const res = await sandboxFetch(auth, `${form.list}?page_size=10`);
        setRows(Array.isArray(res?.[itemsKey]) ? res[itemsKey] : []);
      } catch (err) {
        setListError(err.message || 'Could not read saved rows.');
        setRows([]);
      } finally {
        setListBusy(false);
      }
    },
    [token, form, itemsKey]
  );

  useEffect(() => {
    if (token) loadRows(token);
  }, [token, loadRows]);

  const requiredMissing = useMemo(
    () =>
      (form?.fields || [])
        .filter((f) => f.required && !String(values[f.name] ?? '').trim())
        .map((f) => f.label || f.name),
    [form, values]
  );

  async function submit(e) {
    e.preventDefault();
    if (requiredMissing.length) {
      toast.error(`Required: ${requiredMissing.join(', ')}`);
      return;
    }
    let auth = token;
    if (!auth) auth = await mint();
    if (!auth) return;

    const payload = {};
    (form?.fields || []).forEach((f) => {
      const raw = values[f.name];
      if (raw === '' || raw === undefined) return;
      payload[f.name] = f.type === 'number' ? Number(raw) : raw;
    });

    setSaving(true);
    try {
      const res = await sandboxFetch(auth, form.create, { method: 'POST', body: JSON.stringify(payload) });
      const label =
        res?.student_name || res?.product?.name || res?.application?.student_name || form?.title || 'Record';
      setJustSaved(String(label));
      toast.success(`${form?.title || 'Record'} saved in the sandbox.`);
      setValues(defaultsFor(form?.fields));
      await loadRows(auth);
      onSaved?.();
    } catch (err) {
      if (err.status === 401) {
        const fresh = await mint();
        if (fresh) toast.error('Preview token expired — press Save again.');
        else toast.error(err.message || 'Sandbox session expired.');
      } else {
        toast.error(err.message || 'Could not save the record.');
      }
    } finally {
      setSaving(false);
    }
  }

  if (!form) {
    return (
      <div className="rounded-2xl border border-dashed border-gray-200 bg-white p-8 text-center">
        <ClipboardList className="w-6 h-6 text-gray-300 mx-auto" />
        <p className="mt-2 text-xs font-semibold text-[#1D2B4F]">Form not configured yet</p>
        <p className="text-[11px] text-gray-500 mt-0.5">
          Add a <code>form</code> block to this module in <code>backend/app/core/plugin_registry.py</code> and this
          screen will render and save it automatically.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-3">
      {/* Sandbox context */}
      <div className="rounded-2xl border border-orange-100 bg-white p-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="min-w-0">
            <div className="text-[11px] font-bold text-[#1D2B4F] flex items-center gap-1.5">
              <FlaskConical className="w-3.5 h-3.5 text-[#EE6330]" /> Sandbox test bench
            </div>
            <p className="text-[10px] text-gray-500">
              Fills and saves through the real tenant API, scoped to{' '}
              <b>{preview?.category_label || 'this vertical'}</b> QA tenant only.
            </p>
          </div>
          <button
            type="button"
            onClick={async () => {
              const fresh = await mint();
              if (fresh) {
                toast.success('Fresh sandbox token issued');
              }
            }}
            disabled={minting}
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl border border-orange-200 bg-orange-50 text-[10px] font-bold text-[#B4501F] hover:bg-orange-100 disabled:opacity-60"
          >
            {minting ? <Loader2 className="w-3 h-3 animate-spin" /> : <RefreshCw className="w-3 h-3" />} Renew token
          </button>
        </div>
        {preview ? (
          <div className="mt-2 flex flex-wrap items-center gap-1.5 text-[10px]">
            <span className="px-1.5 py-0.5 rounded bg-emerald-50 text-emerald-700 font-semibold">
              {preview.email}
            </span>
            <span className="px-1.5 py-0.5 rounded bg-slate-100 text-slate-600">tenant #{preview.school_id}</span>
            <span className="px-1.5 py-0.5 rounded bg-slate-100 text-slate-600">
              token {Math.round((preview.expires_in || 0) / 60)} min
            </span>
            <span className="px-1.5 py-0.5 rounded bg-slate-100 text-slate-600">POST {form.create}</span>
          </div>
        ) : null}
        {tokenError ? (
          <div className="mt-2 inline-flex items-center gap-1.5 text-[10px] text-rose-600">
            <AlertTriangle className="w-3 h-3" /> {tokenError}
          </div>
        ) : null}
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-3 items-start">
        {/* Form */}
        <form onSubmit={submit} className="rounded-2xl border border-orange-100 bg-white p-4 space-y-2.5">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-bold text-[#1D2B4F]">{form.title}</h3>
            <button
              type="button"
              onClick={() => setValues(defaultsFor(form?.fields))}
              disabled={saving}
              className="inline-flex items-center gap-1 text-[10px] font-semibold text-gray-500 hover:text-[#1D2B4F]"
            >
              <RotateCcw className="w-3 h-3" /> Reset
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            {(form.fields || []).map((f) => (
              <div key={f.name} className={f.type === 'textarea' ? 'sm:col-span-2' : ''}>
                <label className="block text-[10px] font-semibold text-gray-500 mb-0.5">
                  {f.label || f.name}
                  {f.required ? <span className="text-rose-500"> *</span> : null}
                </label>
                <FieldInput
                  field={f}
                  value={values[f.name] ?? ''}
                  disabled={saving || minting}
                  onChange={(v) => setValues((prev) => ({ ...prev, [f.name]: v }))}
                />
                {f.help ? <p className="text-[9px] text-gray-400 mt-0.5">{f.help}</p> : null}
              </div>
            ))}
          </div>

          <div className="flex items-center justify-between gap-2 pt-1">
            <p className="text-[9px] text-gray-400">
              Saved as the sandbox tenant — real clients are never written to.
            </p>
            <button
              type="submit"
              disabled={saving || minting}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-gradient-to-r from-[#F59E0B] to-[#EE6330] text-white text-xs font-bold shadow-sm disabled:opacity-60"
            >
              {saving ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Save className="w-3.5 h-3.5" />}
              {form.submit_label || 'Save'}
            </button>
          </div>
        </form>

        {/* Saved rows */}
        <div className="rounded-2xl border border-orange-100 bg-white p-4">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-bold text-[#1D2B4F]">Saved in sandbox</h3>
            <button
              type="button"
              onClick={() => loadRows()}
              disabled={listBusy || !token}
              className="inline-flex items-center gap-1 text-[10px] font-semibold text-gray-500 hover:text-[#1D2B4F] disabled:opacity-50"
            >
              {listBusy ? <Loader2 className="w-3 h-3 animate-spin" /> : <RefreshCw className="w-3 h-3" />} Refresh
            </button>
          </div>

          {justSaved ? (
            <div className="mt-2 inline-flex items-center gap-1.5 rounded-lg bg-emerald-50 px-2 py-1 text-[10px] font-semibold text-emerald-700">
              <CheckCircle2 className="w-3 h-3" /> Saved {justSaved}
            </div>
          ) : null}

          {listError ? (
            <div className="mt-2 text-[10px] text-rose-600">{listError}</div>
          ) : rows.length === 0 ? (
            <div className="mt-3 rounded-xl bg-slate-50 px-3 py-6 text-center text-[11px] text-gray-500">
              {listBusy ? 'Reading sandbox rows…' : 'Nothing saved yet. Fill the form to create the first record.'}
            </div>
          ) : (
            <div className="mt-2 overflow-x-auto">
              <table className="w-full text-left">
                <thead>
                  <tr className="text-[9px] uppercase tracking-wide text-gray-400">
                    {columns.map((c) => (
                      <th key={c.key} className="py-1 pr-2 font-bold whitespace-nowrap">
                        {c.label}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-100">
                  {rows.map((row, idx) => (
                    <tr key={row.id || idx} className="text-[10px] text-[#1D2B4F]">
                      {columns.map((c) => (
                        <td key={c.key} className="py-1.5 pr-2 whitespace-nowrap">
                          {row[c.key] === null || row[c.key] === undefined || row[c.key] === ''
                            ? '—'
                            : String(row[c.key])}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          <p className="mt-2 text-[9px] text-gray-400">
            Showing the latest {rows.length} row(s) from the QA sandbox tenant.
          </p>
        </div>
      </div>
    </div>
  );
}
