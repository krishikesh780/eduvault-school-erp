import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Copy,
  KeyRound,
  Loader2,
  RefreshCw,
  Trash2,
  Upload,
} from 'lucide-react';
import { toast } from 'sonner';
import { apiFetch } from '../../api/client';
import { Badge, Field, Stat, btnGhost, btnPrimary, inputCls } from './pharmacyUi';

const SOURCES = [
  { key: 'marg', label: 'Marg ERP' },
  { key: 'vyapar', label: 'Vyapar' },
];

const STEPS = {
  marg: [
    'Marg → Reports → Stock → Batch-wise Stock',
    'Set the date to today and press Export (CSV or Excel)',
    'Upload the file below — same file twice is safe, it is skipped',
  ],
  vyapar: [
    'Vyapar → Reports → Stock Summary',
    'Pick Item-wise / Stock Quantity columns and Export to Excel',
    'Upload the file below — the closing quantity becomes the stock',
  ],
};

function timeLabel(value) {
  if (!value) return 'Never';
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return value;
  return d.toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' });
}

export default function SyncPage() {
  const [data, setData] = useState(null);
  const [settings, setSettings] = useState({ source: 'marg', auto_publish: true, zero_missing: true, show_out_of_stock: false });
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState('');
  const [force, setForce] = useState(false);
  const [label, setLabel] = useState('Counter PC');
  const [newKey, setNewKey] = useState('');
  const fileRef = useRef(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await apiFetch('/pharmacy/sync');
      setData(res);
      setSettings((prev) => ({ ...prev, ...(res.settings || {}) }));
    } catch (err) {
      toast.error(err.message || 'Could not load sync status');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const saveSettings = async (patch) => {
    const next = { ...settings, ...patch };
    setSettings(next);
    setBusy('settings');
    try {
      const res = await apiFetch('/pharmacy/sync/settings', { method: 'PUT', body: JSON.stringify(patch) });
      setData(res);
      setSettings((prev) => ({ ...prev, ...(res.settings || {}) }));
      toast.success('Saved');
    } catch (err) {
      toast.error(err.message || 'Could not save');
      load();
    } finally {
      setBusy('');
    }
  };

  const upload = async (file) => {
    if (!file) return;
    const form = new FormData();
    form.append('file', file);
    form.append('source', settings.source || 'marg');
    form.append('force', force ? 'true' : 'false');
    setBusy('upload');
    try {
      const res = await apiFetch('/pharmacy/sync/import', { method: 'POST', body: form });
      if (res.skipped) {
        toast.message('Already imported', { description: 'This file matches the last sync. Tick "force" to apply it again.' });
      } else {
        toast.success(`Synced ${res.rows_saved} rows`, {
          description: `${res.new} new · ${res.updated} updated · ${res.zeroed} marked out of stock`,
        });
      }
      await load();
    } catch (err) {
      toast.error(err.message || 'Import failed');
    } finally {
      setBusy('');
      if (fileRef.current) fileRef.current.value = '';
    }
  };

  const generateKey = async () => {
    setBusy('key');
    try {
      const res = await apiFetch('/pharmacy/sync/keys', { method: 'POST', body: JSON.stringify({ label }) });
      setNewKey(res.key || '');
      toast.success('Sync key created', { description: 'Copy it now — it is shown only once.' });
      await load();
    } catch (err) {
      toast.error(err.message || 'Could not create a key');
    } finally {
      setBusy('');
    }
  };

  const revokeKey = async (id) => {
    setBusy(`revoke-${id}`);
    try {
      await apiFetch(`/pharmacy/sync/keys/${id}`, { method: 'DELETE' });
      toast.success('Key revoked');
      await load();
    } catch (err) {
      toast.error(err.message || 'Could not revoke');
    } finally {
      setBusy('');
    }
  };

  const copyKey = async () => {
    try {
      await navigator.clipboard.writeText(newKey);
      toast.success('Copied');
    } catch {
      toast.error('Copy failed — select the key manually');
    }
  };

  const stale = Number(data?.stale_hours);
  const staleWarn = data?.last_sync_at && Number.isFinite(stale) && stale > 48;

  return (
    <div className="space-y-4 p-4 sm:p-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-lg font-bold text-slate-900">Stock Sync</h1>
          <p className="text-xs text-slate-500 mt-0.5">
            Marg or Vyapar keeps billing. Upload its closing-stock export here and this store&apos;s price list, QR and
            stock disclosure stay current.
          </p>
        </div>
        <button type="button" onClick={load} className={btnGhost} disabled={loading}>
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} /> Refresh
        </button>
      </div>

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Stat label="Last sync" value={data?.last_sync_at ? timeLabel(data.last_sync_at) : 'Never'} hint={staleWarn ? 'Older than 48 hours' : 'Export from the ERP daily'} tone={staleWarn ? 'amber' : 'slate'} />
        <Stat label="Rows last run" value={Number(data?.last_rows || 0)} hint="Items in the export" />
        <Stat label="Marked out of stock" value={Number(data?.last_zeroed || 0)} hint="Missing from that export" tone={Number(data?.last_zeroed || 0) ? 'amber' : 'slate'} />
        <Stat
          label="Status"
          value={data?.last_status === 'ok' ? 'Healthy' : data?.last_status === 'failed' ? 'Failed' : data?.last_status === 'skipped' ? 'Unchanged' : '—'}
          hint={data?.last_error || (data?.last_status === 'skipped' ? 'Same file as last time' : '')}
          tone={data?.last_status === 'failed' ? 'rose' : data?.last_status === 'ok' ? 'green' : 'slate'}
        />
      </div>

      {staleWarn ? (
        <div className="flex items-start gap-2 rounded-2xl border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-[11px] text-amber-800">
          <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
          <span>
            Last successful sync was {Math.round(stale)} hours ago. Customers may be seeing old stock on the QR price
            list — upload today&apos;s export.
          </span>
        </div>
      ) : null}

      <div className="grid gap-4 lg:grid-cols-2">
        <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
          <div className="flex items-center gap-2">
            <Upload className="h-4 w-4 text-brand-600" />
            <h2 className="text-sm font-bold text-slate-900">Upload an export</h2>
          </div>

          <div className="mt-3 grid gap-3 sm:grid-cols-2">
            <Field label="Billing software">
              <select
                className={inputCls}
                value={settings.source || 'marg'}
                onChange={(e) => saveSettings({ source: e.target.value })}
                disabled={busy === 'settings'}
              >
                {SOURCES.map((s) => (
                  <option key={s.key} value={s.key}>{s.label}</option>
                ))}
              </select>
            </Field>
            <Field label="File" hint="CSV or XLSX, under 15 MB">
              <input
                ref={fileRef}
                type="file"
                accept=".csv,.xlsx"
                className={inputCls}
                disabled={busy === 'upload'}
                onChange={(e) => upload(e.target.files?.[0])}
              />
            </Field>
          </div>

          <label className="mt-3 flex items-center gap-2 text-[11px] text-slate-600">
            <input type="checkbox" checked={force} onChange={(e) => setForce(e.target.checked)} />
            Force re-import even if this exact file was already applied
          </label>

          {busy === 'upload' ? (
            <div className="mt-3 flex items-center gap-2 text-[11px] text-slate-500">
              <Loader2 className="h-3.5 w-3.5 animate-spin" /> Reading the export and reconciling stock…
            </div>
          ) : null}

          <div className="mt-4 rounded-xl bg-slate-50 px-3 py-2.5">
            <div className="text-[10px] font-bold uppercase tracking-wide text-slate-400">
              {settings.source === 'vyapar' ? 'Vyapar export steps' : 'Marg export steps'}
            </div>
            <ol className="mt-1 list-decimal space-y-0.5 pl-4 text-[11px] text-slate-600">
              {(STEPS[settings.source] || STEPS.marg).map((step) => (
                <li key={step}>{step}</li>
              ))}
            </ol>
          </div>
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
          <div className="flex items-center gap-2">
            <CheckCircle2 className="h-4 w-4 text-emerald-600" />
            <h2 className="text-sm font-bold text-slate-900">How the sync behaves</h2>
          </div>
          <div className="mt-3 space-y-2">
            {[
              { key: 'auto_publish', label: 'Publish the price list after every sync', hint: 'Otherwise it stays a draft until you press Publish' },
              { key: 'zero_missing', label: 'Mark items missing from the export as out of stock', hint: 'Nothing is deleted — the item stays listed, just sold out' },
              { key: 'show_out_of_stock', label: 'Show out-of-stock items on the public price list', hint: 'Customers see "Out of stock" instead of a stale quantity' },
            ].map((row) => (
              <label key={row.key} className="flex items-start gap-2 rounded-xl border border-slate-100 px-3 py-2">
                <input
                  type="checkbox"
                  className="mt-0.5"
                  checked={Boolean(settings[row.key])}
                  disabled={busy === 'settings'}
                  onChange={(e) => saveSettings({ [row.key]: e.target.checked })}
                />
                <span>
                  <span className="block text-[11px] font-semibold text-slate-700">{row.label}</span>
                  <span className="block text-[10px] text-slate-400">{row.hint}</span>
                </span>
              </label>
            ))}
          </div>
          <p className="mt-3 text-[10px] text-slate-400">
            The export is a snapshot, not a bill: the quantity you send becomes the quantity shown. Uploading the same
            file twice changes nothing.
          </p>
        </div>
      </div>

      <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <KeyRound className="h-4 w-4 text-brand-600" />
            <h2 className="text-sm font-bold text-slate-900">Automatic sync key</h2>
          </div>
          <span className="text-[10px] text-slate-400">For the folder agent on the counter PC — no login needed</span>
        </div>

        <div className="mt-3 flex flex-wrap items-end gap-2">
          <div className="min-w-[180px] flex-1">
            <Field label="Label">
              <input className={inputCls} value={label} maxLength={120} onChange={(e) => setLabel(e.target.value)} />
            </Field>
          </div>
          <button type="button" className={btnPrimary} onClick={generateKey} disabled={busy === 'key'}>
            {busy === 'key' ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <KeyRound className="h-3.5 w-3.5" />}
            Generate key
          </button>
        </div>

        {newKey ? (
          <div className="mt-3 rounded-xl border border-emerald-200 bg-emerald-50 p-3">
            <div className="text-[10px] font-bold uppercase tracking-wide text-emerald-700">Copy this key now — shown once</div>
            <div className="mt-1 flex items-center gap-2">
              <code className="flex-1 break-all rounded-lg bg-white px-2 py-1.5 text-[11px] text-slate-800">{newKey}</code>
              <button type="button" className={btnGhost} onClick={copyKey}>
                <Copy className="h-3.5 w-3.5" /> Copy
              </button>
            </div>
          </div>
        ) : null}

        <div className="mt-3 overflow-x-auto">
          <table className="w-full text-left text-[11px]">
            <thead className="text-[10px] uppercase tracking-wide text-slate-400">
              <tr>
                <th className="py-1.5 pr-2">Label</th>
                <th className="py-1.5 pr-2">Key</th>
                <th className="py-1.5 pr-2">Last used</th>
                <th className="py-1.5 pr-2">State</th>
                <th className="py-1.5" />
              </tr>
            </thead>
            <tbody>
              {(data?.keys || []).length === 0 ? (
                <tr>
                  <td colSpan={5} className="py-3 text-slate-400">No key yet. Manual upload works without one.</td>
                </tr>
              ) : (
                (data?.keys || []).map((k) => (
                  <tr key={k.id} className="border-t border-slate-100">
                    <td className="py-1.5 pr-2 font-semibold text-slate-700">{k.label || 'Counter PC'}</td>
                    <td className="py-1.5 pr-2 font-mono text-slate-500">{k.prefix}…</td>
                    <td className="py-1.5 pr-2 text-slate-500">{k.last_used_at ? timeLabel(k.last_used_at) : 'Never'}</td>
                    <td className="py-1.5 pr-2">
                      <Badge tone={k.is_active ? 'green' : 'slate'}>{k.is_active ? 'Active' : 'Revoked'}</Badge>
                    </td>
                    <td className="py-1.5 text-right">
                      {k.is_active ? (
                        <button
                          type="button"
                          className="inline-flex items-center gap-1 text-rose-600 hover:underline"
                          onClick={() => revokeKey(k.id)}
                          disabled={busy === `revoke-${k.id}`}
                        >
                          <Trash2 className="h-3 w-3" /> Revoke
                        </button>
                      ) : null}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        <p className="mt-2 text-[10px] text-slate-400">
          Put the key in <span className="font-mono">agent.json</span> inside the <span className="font-mono">tools/pharmacy-sync</span>{' '}
          folder on the counter PC. The agent watches the export folder and pushes each new file on its own.
        </p>
      </div>
    </div>
  );
}
