import React, { useCallback, useEffect, useState } from 'react';
import { AlertTriangle, Boxes, Loader2, Package, Pencil, Plus, Search } from 'lucide-react';
import { toast } from 'sonner';
import { apiFetch } from '../../api/client';
import { SkeletonTable } from '../../components/ui/Loading';
import { Badge, Field, Modal, Stat, btnGhost, btnPrimary, dateLabel, inputCls, money } from './pharmacyUi';

const CATEGORIES = ['Tablet', 'Capsule', 'Syrup', 'Injection', 'Ointment', 'Drops', 'Sachet', 'Other'];

const emptyProduct = { name: '', brand: '', category: 'Tablet', pack_size: '', gst_rate: 12, mrp: '', hsn: '', barcode: '' };
const emptyBatch = { batch_no: '', expiry: '', qty: '', free_qty: '', purchase_rate: '', mrp: '' };

export default function InventoryPage() {
  const [rows, setRows] = useState([]);
  const [summary, setSummary] = useState(null);
  const [loading, setLoading] = useState(true);
  const [q, setQ] = useState('');
  const [category, setCategory] = useState('');
  const [lowOnly, setLowOnly] = useState(false);
  const [product, setProduct] = useState(null);
  const [productForm, setProductForm] = useState(emptyProduct);
  const [saving, setSaving] = useState(false);
  const [batchFor, setBatchFor] = useState(null);
  const [batches, setBatches] = useState([]);
  const [batchForm, setBatchForm] = useState(emptyBatch);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const qs = new URLSearchParams({ page_size: '100' });
      if (q.trim()) qs.set('q', q.trim());
      if (category) qs.set('category', category);
      if (lowOnly) qs.set('low_stock_only', 'true');
      const [list, stats] = await Promise.all([
        apiFetch(`/pharmacy/products?${qs.toString()}`),
        apiFetch('/pharmacy/stats/summary'),
      ]);
      setRows(list.items || []);
      setSummary(stats || null);
    } catch (err) {
      toast.error(err.message || 'Could not load stock');
    } finally {
      setLoading(false);
    }
  }, [q, category, lowOnly]);

  useEffect(() => {
    const timer = setTimeout(load, 250);
    return () => clearTimeout(timer);
  }, [load]);

  function openNew() {
    setProduct(null);
    setProductForm(emptyProduct);
  }

  function openEdit(row) {
    setProduct(row);
    setProductForm({
      name: row.name || '',
      brand: row.brand || '',
      category: row.category || 'Tablet',
      pack_size: row.pack_size || '',
      gst_rate: row.gst_rate ?? 12,
      mrp: row.mrp ?? '',
      hsn: row.hsn || '',
      barcode: row.barcode || '',
    });
  }

  async function saveProduct(e) {
    e.preventDefault();
    if (!productForm.name.trim()) {
      toast.error('Product name is required');
      return;
    }
    setSaving(true);
    try {
      const body = JSON.stringify({ ...productForm, gst_rate: Number(productForm.gst_rate || 12), mrp: Number(productForm.mrp || 0) });
      if (product) await apiFetch(`/pharmacy/products/${product.id}`, { method: 'PUT', body });
      else await apiFetch('/pharmacy/products', { method: 'POST', body });
      toast.success(product ? 'Product updated' : 'Product added');
      setProduct(null);
      setProductForm(emptyProduct);
      load();
    } catch (err) {
      toast.error(err.message || 'Could not save product');
    } finally {
      setSaving(false);
    }
  }

  async function openBatches(row) {
    setBatchFor(row);
    setBatchForm(emptyBatch);
    try {
      const res = await apiFetch(`/pharmacy/products/${row.id}/batches`);
      setBatches(res.batches || []);
    } catch (err) {
      toast.error(err.message || 'Could not load batches');
      setBatches([]);
    }
  }

  async function addBatch(e) {
    e.preventDefault();
    if (!batchFor) return;
    if (Number(batchForm.qty || 0) <= 0) {
      toast.error('Quantity must be greater than zero');
      return;
    }
    setSaving(true);
    try {
      await apiFetch(`/pharmacy/products/${batchFor.id}/batches`, {
        method: 'POST',
        body: JSON.stringify({
          ...batchForm,
          qty: Number(batchForm.qty || 0),
          free_qty: Number(batchForm.free_qty || 0),
          purchase_rate: Number(batchForm.purchase_rate || 0),
          mrp: Number(batchForm.mrp || 0),
        }),
      });
      toast.success('Batch added to stock');
      setBatchForm(emptyBatch);
      openBatches(batchFor);
      load();
    } catch (err) {
      toast.error(err.message || 'Could not add batch');
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="mx-auto max-w-6xl space-y-4 p-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="flex items-center gap-2 text-xl font-bold text-slate-900">
            <Package className="h-5 w-5 text-brand-600" /> Stock &amp; Batches
          </h1>
          <p className="mt-0.5 text-xs text-slate-500">
            Every medicine with its batch, expiry and live stock — sale bills draw from these lots.
          </p>
        </div>
        <button type="button" onClick={openNew} className={btnPrimary}>
          <Plus className="h-4 w-4" /> New Product
        </button>
      </div>

      {summary ? (
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-6">
          <Stat label="Products" value={summary.products} />
          <Stat label="Stock value" value={money(summary.stock_value)} hint="at purchase rate" />
          <Stat label="Retail value" value={money(summary.retail_value)} hint="at MRP" />
          <Stat label="Near expiry" value={summary.near_expiry_batches} hint="within 90 days" tone="amber" />
          <Stat label="Expired" value={summary.expired_batches} tone="rose" />
          <Stat label="Low / out" value={`${summary.low_stock} / ${summary.out_of_stock}`} tone="amber" />
        </div>
      ) : null}

      <div className="flex flex-wrap items-center gap-2 rounded-2xl border border-slate-200 bg-white p-3">
        <div className="relative min-w-[200px] flex-1">
          <Search className="pointer-events-none absolute left-2.5 top-2.5 h-4 w-4 text-slate-400" />
          <input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Search medicine, company, barcode…"
            className={`${inputCls} pl-8`}
          />
        </div>
        <select value={category} onChange={(e) => setCategory(e.target.value)} className={`${inputCls} max-w-[160px]`}>
          <option value="">All forms</option>
          {CATEGORIES.map((c) => (
            <option key={c} value={c}>
              {c}
            </option>
          ))}
        </select>
        <button
          type="button"
          onClick={() => setLowOnly((v) => !v)}
          className={`${btnGhost} ${lowOnly ? 'border-amber-300 bg-amber-50 text-amber-700' : ''}`}
        >
          <AlertTriangle className="h-3.5 w-3.5" /> Low stock
        </button>
      </div>

      <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white">
        <div className="hidden grid-cols-12 gap-2 border-b border-slate-100 bg-slate-50 px-4 py-2.5 text-[10px] font-bold uppercase tracking-wide text-slate-400 sm:grid">
          <div className="col-span-4">Medicine</div>
          <div className="col-span-2">Form / Pack</div>
          <div className="col-span-2">Batch · Expiry</div>
          <div className="col-span-2 text-right">MRP</div>
          <div className="col-span-2 text-right">Stock</div>
        </div>
        {loading ? (
          <SkeletonTable rows={6} cols={5} className="rounded-none border-0 shadow-none" />
        ) : rows.length === 0 ? (
          <div className="p-10 text-center text-xs text-slate-500">
            <Boxes className="mx-auto mb-2 h-6 w-6 text-slate-300" />
            No products yet. Add a product, or import a supplier PDF from Purchase Bills.
          </div>
        ) : (
          rows.map((row) => (
            <div
              key={row.id}
              className="grid grid-cols-1 items-center gap-2 border-b border-slate-50 px-4 py-3 last:border-0 sm:grid-cols-12"
            >
              <div className="sm:col-span-4">
                <div className="truncate text-xs font-bold text-slate-900">{row.name}</div>
                <div className="truncate text-[10px] text-slate-500">{row.brand || '—'}</div>
              </div>
              <div className="sm:col-span-2">
                <div className="text-[11px] text-slate-700">{row.category}</div>
                <div className="text-[10px] text-slate-400">{row.pack_size || '—'}</div>
              </div>
              <div className="sm:col-span-2">
                <button type="button" onClick={() => openBatches(row)} className="text-left text-[11px] font-semibold text-brand-700 hover:underline">
                  {row.batch_count ? `${row.batch_count} batch${row.batch_count > 1 ? 'es' : ''}` : 'Add batch'}
                </button>
                <div className="text-[10px] text-slate-400">
                  {row.nearest_expiry ? `Exp ${dateLabel(row.nearest_expiry)}` : 'No expiry'}
                </div>
              </div>
              <div className="text-[11px] font-semibold text-slate-700 sm:col-span-2 sm:text-right">{money(row.mrp)}</div>
              <div className="flex items-center justify-between gap-2 sm:col-span-2 sm:justify-end">
                <Badge tone={row.stock_status === 'out' ? 'rose' : row.stock_status === 'low' ? 'amber' : 'green'}>
                  {row.stock} in stock
                </Badge>
                <button type="button" onClick={() => openEdit(row)} className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100">
                  <Pencil className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>
          ))
        )}
      </div>

      {productForm && !batchFor ? (
        <Modal
          title={product ? 'Edit product' : 'New product'}
          subtitle="Brand + pack is the identity — same medicine with a different pack is a separate row."
          onClose={() => setProductForm(null)}
        >
          <form onSubmit={saveProduct} className="space-y-3">
            <Field label="Product name">
              <input
                value={productForm.name}
                onChange={(e) => setProductForm({ ...productForm, name: e.target.value })}
                className={inputCls}
                placeholder="e.g. Paracetamol 650mg"
                autoFocus
              />
            </Field>
            <div className="grid grid-cols-2 gap-2">
              <Field label="Company / brand">
                <input value={productForm.brand} onChange={(e) => setProductForm({ ...productForm, brand: e.target.value })} className={inputCls} />
              </Field>
              <Field label="Form">
                <select value={productForm.category} onChange={(e) => setProductForm({ ...productForm, category: e.target.value })} className={inputCls}>
                  {CATEGORIES.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
              </Field>
              <Field label="Pack size">
                <input value={productForm.pack_size} onChange={(e) => setProductForm({ ...productForm, pack_size: e.target.value })} className={inputCls} placeholder="10 tab" />
              </Field>
              <Field label="MRP (₹)">
                <input type="number" step="0.01" value={productForm.mrp} onChange={(e) => setProductForm({ ...productForm, mrp: e.target.value })} className={inputCls} />
              </Field>
              <Field label="GST %">
                <input type="number" value={productForm.gst_rate} onChange={(e) => setProductForm({ ...productForm, gst_rate: e.target.value })} className={inputCls} />
              </Field>
              <Field label="HSN">
                <input value={productForm.hsn} onChange={(e) => setProductForm({ ...productForm, hsn: e.target.value })} className={inputCls} />
              </Field>
            </div>
            <div className="flex justify-end gap-2 pt-1">
              <button type="button" className={btnGhost} onClick={() => setProductForm(null)}>
                Cancel
              </button>
              <button type="submit" className={btnPrimary} disabled={saving}>
                {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : null} Save
              </button>
            </div>
          </form>
        </Modal>
      ) : null}

      {batchFor ? (
        <Modal
          title={batchFor.name}
          subtitle="Batches and expiry. Stock = received − sold."
          onClose={() => setBatchFor(null)}
          wide
        >
          <div className="space-y-4">
            <form onSubmit={addBatch} className="grid grid-cols-2 gap-2 rounded-xl bg-slate-50 p-3 sm:grid-cols-7">
              <Field label="Batch no">
                <input value={batchForm.batch_no} onChange={(e) => setBatchForm({ ...batchForm, batch_no: e.target.value })} className={inputCls} />
              </Field>
              <Field label="Expiry">
                <input type="month" value={batchForm.expiry} onChange={(e) => setBatchForm({ ...batchForm, expiry: e.target.value })} className={inputCls} />
              </Field>
              <Field label="Qty">
                <input type="number" value={batchForm.qty} onChange={(e) => setBatchForm({ ...batchForm, qty: e.target.value })} className={inputCls} />
              </Field>
              <Field label="Free">
                <input type="number" value={batchForm.free_qty} onChange={(e) => setBatchForm({ ...batchForm, free_qty: e.target.value })} className={inputCls} />
              </Field>
              <Field label="Purchase ₹">
                <input type="number" step="0.01" value={batchForm.purchase_rate} onChange={(e) => setBatchForm({ ...batchForm, purchase_rate: e.target.value })} className={inputCls} />
              </Field>
              <Field label="MRP ₹">
                <input type="number" step="0.01" value={batchForm.mrp} onChange={(e) => setBatchForm({ ...batchForm, mrp: e.target.value })} className={inputCls} />
              </Field>
              <div className="flex items-end">
                <button type="submit" className={btnPrimary} disabled={saving}>
                  <Plus className="h-4 w-4" /> Add
                </button>
              </div>
            </form>

            <div className="overflow-hidden rounded-xl border border-slate-200">
              <div className="grid grid-cols-12 gap-2 bg-slate-50 px-3 py-2 text-[10px] font-bold uppercase text-slate-400">
                <div className="col-span-3">Batch</div>
                <div className="col-span-3">Expiry</div>
                <div className="col-span-3 text-right">Purchase / MRP</div>
                <div className="col-span-3 text-right">Stock</div>
              </div>
              {batches.length === 0 ? (
                <div className="p-6 text-center text-[11px] text-slate-400">No batches yet.</div>
              ) : (
                batches.map((b) => (
                  <div key={b.id} className="grid grid-cols-12 gap-2 border-t border-slate-50 px-3 py-2 text-[11px]">
                    <div className="col-span-3 font-semibold text-slate-800">{b.batch_no || 'GEN'}</div>
                    <div className="col-span-3 text-slate-600">
                      {dateLabel(b.expiry)}{' '}
                      {b.is_expired ? <Badge tone="rose">expired</Badge> : b.days_to_expiry !== null && b.days_to_expiry <= 90 ? <Badge tone="amber">{b.days_to_expiry}d</Badge> : null}
                    </div>
                    <div className="col-span-3 text-right text-slate-600">
                      {money(b.purchase_rate)} / {money(b.mrp)}
                    </div>
                    <div className="col-span-3 text-right font-bold text-slate-900">
                      {b.stock}
                      <span className="ml-1 text-[10px] font-normal text-slate-400">({b.qty_out} sold)</span>
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>
        </Modal>
      ) : null}
    </div>
  );
}
