import React, { useCallback, useEffect, useState } from 'react';
import { Loader2, Plus, ReceiptIndianRupee, Search, ShoppingCart, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import { apiFetch } from '../../api/client';
import { SkeletonTable } from '../../components/ui/Loading';
import { Badge, Field, Modal, btnGhost, btnPrimary, dateLabel, inputCls, money } from './pharmacyUi';

function today() {
  return new Date().toISOString().slice(0, 10);
}

function emptyLine(batch) {
  return {
    batch_id: batch?.id || '',
    qty: '',
    rate: batch?.mrp || '',
    max: batch?.stock || 0,
    label: batch ? `${batch.product_name} · ${batch.batch_no || 'GEN'} · exp ${dateLabel(batch.expiry)}` : '',
  };
}

export default function SalesPage() {
  const [rows, setRows] = useState([]);
  const [batches, setBatches] = useState([]);
  const [loading, setLoading] = useState(true);
  const [q, setQ] = useState('');
  const [open, setOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [header, setHeader] = useState({ bill_no: '', bill_date: today(), customer_name: '', customer_phone: '', payment_mode: 'cash', discount: '' });
  const [lines, setLines] = useState([emptyLine(null)]);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const qs = new URLSearchParams({ page_size: '50' });
      if (q.trim()) qs.set('q', q.trim());
      const res = await apiFetch(`/pharmacy/sales?${qs.toString()}`);
      setRows(res.items || []);
    } catch (err) {
      toast.error(err.message || 'Could not load sales bills');
    } finally {
      setLoading(false);
    }
  }, [q]);

  useEffect(() => {
    const timer = setTimeout(load, 250);
    return () => clearTimeout(timer);
  }, [load]);

  async function openNew() {
    setHeader({ bill_no: '', bill_date: today(), customer_name: '', customer_phone: '', payment_mode: 'cash', discount: '' });
    setLines([emptyLine(null)]);
    setOpen(true);
    try {
      const res = await apiFetch('/pharmacy/batches');
      setBatches((res.batches || []).filter((b) => b.stock > 0));
    } catch {
      setBatches([]);
    }
  }

  function pickBatch(index, value) {
    const batch = batches.find((b) => String(b.id) === String(value));
    setLines((prev) => prev.map((line, i) => (i === index ? emptyLine(batch || null) : line)));
  }

  function setLine(index, patch) {
    setLines((prev) => prev.map((line, i) => (i === index ? { ...line, ...patch } : line)));
  }

  const subtotal = lines.reduce((sum, line) => sum + Number(line.qty || 0) * Number(line.rate || 0), 0);
  const taxEstimate = 0;
  const total = Math.max(0, subtotal - Number(header.discount || 0) + taxEstimate);

  async function saveSale(e) {
    e.preventDefault();
    const items = lines
      .filter((line) => line.batch_id && Number(line.qty || 0) > 0)
      .map((line) => ({ batch_id: Number(line.batch_id), qty: Number(line.qty || 0), rate: Number(line.rate || 0) }));
    if (!items.length) {
      toast.error('Add at least one batch and quantity');
      return;
    }
    setSaving(true);
    try {
      await apiFetch('/pharmacy/sales', {
        method: 'POST',
        body: JSON.stringify({ ...header, discount: Number(header.discount || 0), items }),
      });
      toast.success('Sale bill saved and stock updated');
      setOpen(false);
      load();
    } catch (err) {
      toast.error(err.message || 'Could not save sale');
    } finally {
      setSaving(false);
    }
  }

  async function remove(row) {
    if (!window.confirm(`Delete sale ${row.bill_no || `#${row.id}`}? Stock will be restored.`)) return;
    try {
      await apiFetch(`/pharmacy/sales/${row.id}`, { method: 'DELETE' });
      toast.success('Sale deleted');
      load();
    } catch (err) {
      toast.error(err.message || 'Could not delete sale');
    }
  }

  return (
    <div className="mx-auto max-w-6xl space-y-4 p-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="flex items-center gap-2 text-xl font-bold text-slate-900">
            <ShoppingCart className="h-5 w-5 text-brand-600" /> Sales Bills
          </h1>
          <p className="mt-0.5 text-xs text-slate-500">Counter billing from stock batches — sold quantity leaves the lot immediately.</p>
        </div>
        <button type="button" className={btnPrimary} onClick={openNew}>
          <Plus className="h-4 w-4" /> New Sale
        </button>
      </div>

      <div className="flex items-center gap-2 rounded-2xl border border-slate-200 bg-white p-3">
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute left-2.5 top-2.5 h-4 w-4 text-slate-400" />
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search bill, customer or phone…" className={`${inputCls} pl-8`} />
        </div>
      </div>

      <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white">
        <div className="hidden grid-cols-12 gap-2 border-b border-slate-100 bg-slate-50 px-4 py-2.5 text-[10px] font-bold uppercase tracking-wide text-slate-400 sm:grid">
          <div className="col-span-3">Bill</div>
          <div className="col-span-4">Customer</div>
          <div className="col-span-2">Date</div>
          <div className="col-span-2 text-right">Total</div>
          <div className="col-span-1" />
        </div>
        {loading ? (
          <SkeletonTable rows={5} cols={5} className="rounded-none border-0 shadow-none" />
        ) : rows.length === 0 ? (
          <div className="p-10 text-center text-xs text-slate-500">
            <ReceiptIndianRupee className="mx-auto mb-2 h-6 w-6 text-slate-300" />
            No sales bills yet.
          </div>
        ) : (
          rows.map((row) => (
            <div key={row.id} className="grid grid-cols-1 items-center gap-2 border-b border-slate-50 px-4 py-3 last:border-0 sm:grid-cols-12">
              <div className="sm:col-span-3">
                <div className="truncate text-xs font-bold text-slate-900">{row.bill_no || `Sale #${row.id}`}</div>
                <div className="text-[10px] text-slate-400">{row.item_count} item(s) · {row.payment_mode}</div>
              </div>
              <div className="text-[11px] text-slate-600 sm:col-span-4">
                {row.customer_name || 'Walk-in'}
                {row.customer_phone ? <span className="text-slate-400"> · {row.customer_phone}</span> : null}
              </div>
              <div className="text-[11px] text-slate-600 sm:col-span-2">{row.bill_date || '—'}</div>
              <div className="text-[11px] font-bold text-slate-900 sm:col-span-2 sm:text-right">{money(row.total)}</div>
              <div className="flex justify-end sm:col-span-1">
                <button type="button" onClick={() => remove(row)} className="rounded-lg p-1.5 text-slate-400 hover:bg-rose-50 hover:text-rose-600">
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>
          ))
        )}
      </div>

      {open ? (
        <Modal title="New sale bill" subtitle="Only batches with stock are listed. Rate defaults to MRP." onClose={() => setOpen(false)} wide>
          <form onSubmit={saveSale} className="space-y-3">
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-5">
              <Field label="Bill no">
                <input value={header.bill_no} onChange={(e) => setHeader({ ...header, bill_no: e.target.value })} placeholder="auto" className={inputCls} />
              </Field>
              <Field label="Date">
                <input type="date" value={header.bill_date} onChange={(e) => setHeader({ ...header, bill_date: e.target.value })} className={inputCls} />
              </Field>
              <Field label="Customer">
                <input value={header.customer_name} onChange={(e) => setHeader({ ...header, customer_name: e.target.value })} placeholder="Walk-in" className={inputCls} />
              </Field>
              <Field label="Phone">
                <input value={header.customer_phone} onChange={(e) => setHeader({ ...header, customer_phone: e.target.value })} className={inputCls} />
              </Field>
              <Field label="Payment">
                <select value={header.payment_mode} onChange={(e) => setHeader({ ...header, payment_mode: e.target.value })} className={inputCls}>
                  <option value="cash">Cash</option>
                  <option value="upi">UPI</option>
                  <option value="card">Card</option>
                  <option value="credit">Credit</option>
                </select>
              </Field>
            </div>

            <div className="space-y-2">
              {lines.map((line, index) => (
                <div key={index} className="grid grid-cols-12 items-center gap-2 rounded-xl border border-slate-200 p-2">
                  <div className="col-span-6">
                    <select value={line.batch_id || ''} onChange={(e) => pickBatch(index, e.target.value)} className={inputCls}>
                      <option value="">Select batch…</option>
                      {batches.map((b) => (
                        <option key={b.id} value={b.id}>
                          {b.product_name} · {b.batch_no || 'GEN'} · {dateLabel(b.expiry)} · {b.stock} left
                        </option>
                      ))}
                    </select>
                    {line.batch_id ? <div className="mt-1 text-[10px] text-slate-400">Available: {line.max}</div> : null}
                  </div>
                  <div className="col-span-2">
                    <input type="number" value={line.qty} onChange={(e) => setLine(index, { qty: e.target.value })} placeholder="Qty" className={inputCls} />
                  </div>
                  <div className="col-span-3">
                    <input type="number" step="0.01" value={line.rate} onChange={(e) => setLine(index, { rate: e.target.value })} placeholder="Rate ₹" className={inputCls} />
                  </div>
                  <div className="col-span-1 flex justify-end">
                    <button
                      type="button"
                      onClick={() => setLines((prev) => (prev.length === 1 ? prev : prev.filter((_, i) => i !== index)))}
                      className="rounded-lg p-1.5 text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              ))}
              <button type="button" className={btnGhost} onClick={() => setLines((prev) => [...prev, emptyLine(null)])}>
                <Plus className="h-3.5 w-3.5" /> Add line
              </button>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-slate-50 px-3 py-2">
              <div className="flex items-center gap-3 text-[11px] text-slate-600">
                <span>Subtotal {money(subtotal)}</span>
                <label className="flex items-center gap-1">
                  Discount ₹
                  <input
                    type="number"
                    step="0.01"
                    value={header.discount}
                    onChange={(e) => setHeader({ ...header, discount: e.target.value })}
                    className="w-20 rounded-lg border border-slate-200 px-2 py-1 text-[11px]"
                  />
                </label>
                <span className="font-bold text-slate-900">Total {money(total)}</span>
                <Badge tone="blue">GST added on save</Badge>
              </div>
              <div className="flex gap-2">
                <button type="button" className={btnGhost} onClick={() => setOpen(false)}>
                  Cancel
                </button>
                <button type="submit" className={btnPrimary} disabled={saving}>
                  {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : null} Save sale
                </button>
              </div>
            </div>
          </form>
        </Modal>
      ) : null}
    </div>
  );
}
