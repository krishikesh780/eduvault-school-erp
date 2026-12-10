import React, { useCallback, useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { ArrowLeft, CheckCircle2, FileWarning, Loader2, Plus, Save, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import { apiFetch, resolveMediaUrl } from '../../api/client';
import { Field, btnGhost, btnPrimary, inputCls, money } from './pharmacyUi';

const COLS = [
  { key: 'name', label: 'Product', cls: 'sm:col-span-3', placeholder: 'Product name' },
  { key: 'batch_no', label: 'Batch', cls: 'sm:col-span-1', placeholder: 'Batch' },
  { key: 'expiry', label: 'Expiry', cls: 'sm:col-span-1', type: 'month' },
  { key: 'qty', label: 'Qty', cls: 'sm:col-span-1', type: 'number' },
  { key: 'free_qty', label: 'Free', cls: 'sm:col-span-1', type: 'number' },
  { key: 'purchase_rate', label: 'Rate ₹', cls: 'sm:col-span-1', type: 'number', step: '0.01' },
  { key: 'mrp', label: 'MRP ₹', cls: 'sm:col-span-1', type: 'number', step: '0.01' },
  { key: 'gst_rate', label: 'GST%', cls: 'sm:col-span-1', type: 'number' },
];

const blankRow = {
  name: '',
  brand: '',
  pack_size: '',
  batch_no: '',
  expiry: '',
  qty: '',
  free_qty: '',
  purchase_rate: '',
  mrp: '',
  gst_rate: 12,
};

export default function ImportReviewPage() {
  const { jobId } = useParams();
  const navigate = useNavigate();
  const [job, setJob] = useState(null);
  const [rows, setRows] = useState([]);
  const [header, setHeader] = useState({ supplier_name: '', bill_no: '', bill_date: '' });
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await apiFetch(`/pharmacy/imports/${jobId}`);
      setJob(res.job || null);
      setRows((res.rows || []).map((row) => ({ ...blankRow, ...row })));
      setHeader({
        supplier_name: res.header?.supplier_name || '',
        bill_no: res.header?.bill_no || '',
        bill_date: res.header?.bill_date || '',
      });
    } catch (err) {
      toast.error(err.message || 'Could not load this import');
    } finally {
      setLoading(false);
    }
  }, [jobId]);

  useEffect(() => {
    load();
  }, [load]);

  function setCell(index, key, value) {
    setRows((prev) => prev.map((row, i) => (i === index ? { ...row, [key]: value } : row)));
  }

  const cleanRows = rows
    .filter((row) => (row.name || '').trim())
    .map((row) => ({
      ...row,
      qty: Number(row.qty || 0),
      free_qty: Number(row.free_qty || 0),
      purchase_rate: Number(row.purchase_rate || 0),
      mrp: Number(row.mrp || 0),
      gst_rate: Number(row.gst_rate || 0),
    }));

  const totals = cleanRows.reduce(
    (acc, row) => {
      const amount = row.qty * row.purchase_rate;
      acc.subtotal += amount;
      acc.tax += (amount * row.gst_rate) / 100;
      return acc;
    },
    { subtotal: 0, tax: 0 }
  );

  async function saveDraft() {
    setBusy('save');
    try {
      await apiFetch(`/pharmacy/imports/${jobId}`, {
        method: 'PUT',
        body: JSON.stringify({ rows: cleanRows, header }),
      });
      toast.success('Draft saved — you can finish it later');
    } catch (err) {
      toast.error(err.message || 'Could not save draft');
    } finally {
      setBusy('');
    }
  }

  async function commit() {
    if (!cleanRows.length) {
      toast.error('Add at least one product line');
      return;
    }
    setBusy('commit');
    try {
      const res = await apiFetch(`/pharmacy/imports/${jobId}/commit`, {
        method: 'POST',
        body: JSON.stringify({ ...header, rows: cleanRows }),
      });
      if (job?.kind === 'stock') {
        toast.success(`${res.rows_saved} stock row(s) saved`);
        navigate('/pharmacy/inventory');
      } else {
        toast.success(`Saved to stock — bill total ${money(res.purchase?.total || 0)}`);
        navigate('/pharmacy/purchases');
      }
    } catch (err) {
      toast.error(err.message || 'Could not save to stock');
    } finally {
      setBusy('');
    }
  }

  if (loading) {
    return (
      <div className="flex items-center gap-2 p-10 text-xs text-slate-500">
        <Loader2 className="h-4 w-4 animate-spin" /> Reading the bill…
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-6xl space-y-4 p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <button type="button" onClick={() => navigate(job?.kind === 'stock' ? '/pharmacy/inventory' : '/pharmacy/purchases')} className="mb-1 inline-flex items-center gap-1 text-[11px] font-semibold text-slate-500 hover:text-slate-800">
            <ArrowLeft className="h-3.5 w-3.5" /> {job?.kind === 'stock' ? 'Inventory' : 'Purchase bills'}
          </button>
          <h1 className="flex items-center gap-2 text-xl font-bold text-slate-900">
            <FileWarning className="h-5 w-5 text-brand-600" /> {job?.kind === 'stock' ? 'Review register rows' : 'Review extracted bill'}
          </h1>
          <p className="mt-0.5 text-xs text-slate-500">
            {job?.original_name} · {job?.provider === 'ai' ? 'AI extraction' : job?.provider === 'table' ? 'Table extraction' : 'Manual grid'} ·{' '}
            {cleanRows.length} of {job?.row_count || 0} rows
            {job?.pdf_url ? (
              <>
                {' · '}
                <a href={resolveMediaUrl(job.pdf_url)} target="_blank" rel="noreferrer" className="font-semibold text-brand-700 hover:underline">
                  open file
                </a>
              </>
            ) : null}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button type="button" className={btnGhost} onClick={saveDraft} disabled={!!busy}>
            {busy === 'save' ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />} Save draft
          </button>
          <button type="button" className={btnPrimary} onClick={commit} disabled={!!busy || job?.status === 'committed'}>
            {busy === 'commit' ? <Loader2 className="h-4 w-4 animate-spin" /> : <CheckCircle2 className="h-4 w-4" />} Save to stock
          </button>
        </div>
      </div>

      {job?.error ? (
        <div className="rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-[11px] text-amber-800">{job.error}</div>
      ) : null}

      {job?.kind !== 'stock' ? (
        <div className="grid grid-cols-2 gap-2 rounded-2xl border border-slate-200 bg-white p-3 sm:grid-cols-4">
          <Field label="Supplier">
            <input value={header.supplier_name} onChange={(e) => setHeader({ ...header, supplier_name: e.target.value })} className={inputCls} />
          </Field>
          <Field label="Bill no">
            <input value={header.bill_no} onChange={(e) => setHeader({ ...header, bill_no: e.target.value })} className={inputCls} />
          </Field>
          <Field label="Bill date">
            <input type="date" value={header.bill_date} onChange={(e) => setHeader({ ...header, bill_date: e.target.value })} className={inputCls} />
          </Field>
          <div className="flex items-end text-[11px] text-slate-600">
            <div>
              Subtotal {money(totals.subtotal)} · GST {money(totals.tax)}
              <div className="font-bold text-slate-900">Total {money(totals.subtotal + totals.tax)}</div>
            </div>
          </div>
        </div>
      ) : null}

      <div className="overflow-x-auto rounded-2xl border border-slate-200 bg-white">
        <div className="min-w-[860px]">
          <div className="grid grid-cols-12 gap-1 border-b border-slate-100 bg-slate-50 px-3 py-2 text-[10px] font-bold uppercase tracking-wide text-slate-400">
            {COLS.map((col) => (
              <div key={col.key} className={col.cls}>
                {col.label}
              </div>
            ))}
            <div className="col-span-1" />
          </div>
          {rows.length === 0 ? (
            <div className="p-8 text-center text-[11px] text-slate-500">No rows read from this PDF — add them manually below.</div>
          ) : (
            rows.map((row, index) => (
              <div key={index} className="grid grid-cols-12 items-center gap-1 border-b border-slate-50 px-3 py-1.5">
                {COLS.map((col) => (
                  <div key={col.key} className={col.cls}>
                    <input
                      type={col.type || 'text'}
                      step={col.step}
                      value={row[col.key] ?? ''}
                      onChange={(e) => setCell(index, col.key, e.target.value)}
                      placeholder={col.placeholder || ''}
                      className="w-full rounded-lg border border-slate-200 px-2 py-1.5 text-[11px] text-slate-800 outline-none focus:border-brand-400"
                    />
                  </div>
                ))}
                <div className="col-span-1 flex justify-end">
                  <button
                    type="button"
                    onClick={() => setRows((prev) => prev.filter((_, i) => i !== index))}
                    className="rounded-lg p-1.5 text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            ))
          )}
        </div>
      </div>

      <button type="button" className={btnGhost} onClick={() => setRows((prev) => [...prev, { ...blankRow }])}>
        <Plus className="h-3.5 w-3.5" /> Add row
      </button>
    </div>
  );
}
