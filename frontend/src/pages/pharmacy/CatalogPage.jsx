import React, { useCallback, useEffect, useState } from 'react';
import { Copy, Download, ExternalLink, Eye, EyeOff, Loader2, QrCode, RefreshCw, Send, Undo2 } from 'lucide-react';
import { toast } from 'sonner';
import { apiFetch } from '../../api/client';
import { Badge, Field, btnGhost, btnPrimary, dateLabel, inputCls, money } from './pharmacyUi';

const TOGGLES = [
  { key: 'mrp', label: 'MRP', hint: 'Printed maximum retail price' },
  { key: 'sale_rate', label: 'Selling rate', hint: 'What the counter charges' },
  { key: 'purchase_rate', label: 'Purchase rate', hint: 'Cost transparency — off by default' },
  { key: 'batch_no', label: 'Batch number', hint: 'Lot identity' },
  { key: 'expiry', label: 'Expiry', hint: 'Nearest batch expiry' },
  { key: 'stock_qty', label: 'Stock quantity', hint: 'Units available' },
  { key: 'show_out_of_stock', label: 'Show out-of-stock', hint: 'List zero-stock items too' },
];

export default function CatalogPage() {
  const [data, setData] = useState(null);
  const [settings, setSettings] = useState({});
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState('');
  const [qrUrl, setQrUrl] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await apiFetch('/pharmacy/catalog/draft');
      setData(res);
      setSettings(res.settings || {});
    } catch (err) {
      toast.error(err.message || 'Could not load the price list');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const loadQr = useCallback(async () => {
    try {
      const res = await apiFetch('/pharmacy/catalog/qr.png?size=512');
      const blob = await res.blob();
      setQrUrl((prev) => {
        if (prev) URL.revokeObjectURL(prev);
        return URL.createObjectURL(blob);
      });
    } catch {
      setQrUrl('');
    }
  }, []);

  useEffect(() => {
    if (data?.slug) loadQr();
  }, [data?.slug, data?.publication?.token, loadQr]);

  async function saveSettings() {
    setBusy('settings');
    try {
      const res = await apiFetch('/pharmacy/catalog/settings', {
        method: 'PUT',
        body: JSON.stringify({ settings }),
      });
      setSettings(res.settings || settings);
      toast.success('Visibility saved');
      load();
    } catch (err) {
      toast.error(err.message || 'Could not save visibility');
    } finally {
      setBusy('');
    }
  }

  async function publish() {
    setBusy('publish');
    try {
      await apiFetch('/pharmacy/catalog/publish', { method: 'POST' });
      toast.success('Price list published — the QR now serves this version');
      await load();
      loadQr();
    } catch (err) {
      toast.error(err.message || 'Could not publish');
    } finally {
      setBusy('');
    }
  }

  async function unpublish() {
    if (!window.confirm('Unpublish the price list? The QR page will stop serving data until you publish again.')) return;
    setBusy('unpublish');
    try {
      await apiFetch('/pharmacy/catalog/unpublish', { method: 'POST' });
      toast.success('Price list unpublished');
      await load();
    } catch (err) {
      toast.error(err.message || 'Could not unpublish');
    } finally {
      setBusy('');
    }
  }

  function copyLink() {
    const url = data?.public_path || '';
    if (!url) return;
    navigator.clipboard?.writeText(url).then(
      () => toast.success('Public link copied'),
      () => toast.error('Could not copy link')
    );
  }

  const rows = data?.rows || [];
  const published = !!data?.published;

  return (
    <div className="mx-auto max-w-6xl space-y-4 p-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="flex items-center gap-2 text-xl font-bold text-slate-900">
            <QrCode className="h-5 w-5 text-brand-600" /> Public Price List &amp; QR
          </h1>
          <p className="mt-0.5 text-xs text-slate-500">
            Draft stays private. Only a published version is visible to customers who scan the QR.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Badge tone={published ? 'green' : 'amber'}>{published ? `Published v${data?.publication?.version}` : 'Draft only'}</Badge>
          {published ? (
            <button type="button" className={btnGhost} onClick={unpublish} disabled={!!busy}>
              {busy === 'unpublish' ? <Loader2 className="h-4 w-4 animate-spin" /> : <Undo2 className="h-4 w-4" />} Unpublish
            </button>
          ) : null}
          <button type="button" className={btnPrimary} onClick={publish} disabled={!!busy || rows.length === 0}>
            {busy === 'publish' ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />} Publish
          </button>
        </div>
      </div>

      {loading ? (
        <div className="flex items-center gap-2 p-8 text-xs text-slate-500">
          <Loader2 className="h-4 w-4 animate-spin" /> Building the draft…
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
          <div className="space-y-4 lg:col-span-2">
            <div className="rounded-2xl border border-slate-200 bg-white p-4">
              <div className="mb-3 flex items-center justify-between gap-2">
                <div>
                  <h2 className="text-sm font-bold text-slate-900">What customers see</h2>
                  <p className="text-[11px] text-slate-500">Every toggle is enforced by the public API, not just this screen.</p>
                </div>
                <button type="button" className={btnGhost} onClick={saveSettings} disabled={!!busy}>
                  {busy === 'settings' ? <Loader2 className="h-4 w-4 animate-spin" /> : null} Save
                </button>
              </div>
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                {TOGGLES.map((toggle) => (
                  <label key={toggle.key} className="flex cursor-pointer items-start gap-2 rounded-xl border border-slate-200 px-3 py-2 hover:bg-slate-50">
                    <input
                      type="checkbox"
                      checked={!!settings[toggle.key]}
                      onChange={(e) => setSettings({ ...settings, [toggle.key]: e.target.checked })}
                      className="mt-0.5 h-3.5 w-3.5 rounded border-slate-300"
                    />
                    <span>
                      <span className="block text-[11px] font-semibold text-slate-800">{toggle.label}</span>
                      <span className="block text-[10px] text-slate-400">{toggle.hint}</span>
                    </span>
                  </label>
                ))}
              </div>
              <div className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-2">
                <Field label="Page title">
                  <input value={settings.title || ''} onChange={(e) => setSettings({ ...settings, title: e.target.value })} className={inputCls} />
                </Field>
                <Field label="Footer note">
                  <input value={settings.note || ''} onChange={(e) => setSettings({ ...settings, note: e.target.value })} className={inputCls} />
                </Field>
              </div>
            </div>

            <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white">
              <div className="flex items-center justify-between border-b border-slate-100 px-4 py-2.5">
                <div className="text-xs font-bold text-slate-900">Draft rows ({rows.length})</div>
                <button type="button" className="text-[11px] font-semibold text-brand-700 hover:underline" onClick={load}>
                  Refresh
                </button>
              </div>
              <div className="hidden grid-cols-12 gap-2 bg-slate-50 px-4 py-2 text-[10px] font-bold uppercase text-slate-400 sm:grid">
                <div className="col-span-5">Medicine</div>
                <div className="col-span-3">Form / Pack</div>
                <div className="col-span-2">Expiry</div>
                <div className="col-span-2 text-right">Rate</div>
              </div>
              {rows.length === 0 ? (
                <div className="p-8 text-center text-[11px] text-slate-500">
                  Nothing in stock to publish. Add products and batches first.
                </div>
              ) : (
                rows.slice(0, 50).map((row) => (
                  <div key={row.id} className="grid grid-cols-1 gap-1 border-b border-slate-50 px-4 py-2 text-[11px] last:border-0 sm:grid-cols-12">
                    <div className="sm:col-span-5">
                      <div className="truncate font-semibold text-slate-800">{row.name}</div>
                      <div className="truncate text-[10px] text-slate-400">{row.brand || '—'}</div>
                    </div>
                    <div className="text-slate-600 sm:col-span-3">{row.category || '—'} {row.pack_size ? `· ${row.pack_size}` : ''}</div>
                    <div className="text-slate-600 sm:col-span-2">{row.nearest_expiry ? dateLabel(row.nearest_expiry) : '—'}</div>
                    <div className="text-slate-900 sm:col-span-2 sm:text-right">
                      <span className="font-bold">{money(row.sale_rate)}</span>
                      {settings.purchase_rate && row.purchase_rate !== undefined ? (
                        <span className="ml-1 text-[10px] text-slate-400">cost {money(row.purchase_rate)}</span>
                      ) : null}
                    </div>
                  </div>
                ))
              )}
              {rows.length > 50 ? <div className="px-4 py-2 text-[10px] text-slate-400">Showing first 50 of {rows.length}.</div> : null}
            </div>
          </div>

          <div className="space-y-4">
            <div className="rounded-2xl border border-slate-200 bg-white p-4 text-center">
              <h2 className="mb-1 text-sm font-bold text-slate-900">Scan to view</h2>
              <p className="mb-3 text-[11px] text-slate-500">Print this at the counter. It always opens the latest published list.</p>
              {qrUrl ? (
                <img src={qrUrl} alt="Price list QR" className="mx-auto h-44 w-44 rounded-xl border border-slate-200 p-1" />
              ) : (
                <div className="mx-auto flex h-44 w-44 items-center justify-center rounded-xl border border-dashed border-slate-200 text-[11px] text-slate-400">
                  <QrCode className="mr-1 h-4 w-4" /> No QR yet
                </div>
              )}
              <div className="mt-3 flex flex-wrap justify-center gap-2">
                <a href={qrUrl || '#'} download={`price-list-${data?.slug || 'store'}.png`} className={`${btnGhost} ${qrUrl ? '' : 'pointer-events-none opacity-50'}`}>
                  <Download className="h-3.5 w-3.5" /> PNG
                </a>
                <button type="button" className={btnGhost} onClick={loadQr}>
                  <RefreshCw className="h-3.5 w-3.5" /> Refresh
                </button>
              </div>
              {!data?.slug ? <p className="mt-2 text-[10px] text-amber-600">Create your website to get a public URL.</p> : null}
            </div>

            <div className="rounded-2xl border border-slate-200 bg-white p-4">
              <h2 className="mb-2 text-sm font-bold text-slate-900">Public link</h2>
              <div className="break-all rounded-lg bg-slate-50 px-2 py-1.5 text-[10px] text-slate-600">{data?.public_path || '—'}</div>
              <div className="mt-2 flex flex-wrap gap-2">
                <button type="button" className={btnGhost} onClick={copyLink}>
                  <Copy className="h-3.5 w-3.5" /> Copy
                </button>
                <a href={data?.public_path || '#'} target="_blank" rel="noreferrer" className={`${btnGhost} ${data?.public_path ? '' : 'pointer-events-none opacity-50'}`}>
                  <ExternalLink className="h-3.5 w-3.5" /> Open
                </a>
              </div>
              <div className="mt-3 flex items-center gap-1.5 text-[10px] text-slate-500">
                {data?.site_live ? <Eye className="h-3 w-3 text-emerald-600" /> : <EyeOff className="h-3 w-3 text-amber-500" />}
                {data?.site_live ? 'Website is live' : 'Website is not published yet — the price list page still works'}
              </div>
            </div>

            {published ? (
              <div className="rounded-2xl border border-slate-200 bg-white p-4">
                <h2 className="mb-2 text-sm font-bold text-slate-900">Last published</h2>
                <div className="text-[11px] text-slate-600">
                  Version {data?.publication?.version}
                  <br />
                  {data?.publication?.published_at ? new Date(data.publication.published_at).toLocaleString('en-IN') : '—'}
                </div>
                <p className="mt-2 text-[10px] text-slate-400">
                  Edits after publishing stay in draft until you press Publish again.
                </p>
              </div>
            ) : null}
          </div>
        </div>
      )}
    </div>
  );
}
