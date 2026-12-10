import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { FileSpreadsheet, FileUp, Loader2, Plus, ReceiptText, ScanLine, Search, Trash2, Truck } from 'lucide-react';
import { toast } from 'sonner';
import { apiFetch } from '../../api/client';
import { SkeletonTable } from '../../components/ui/Loading';
import { Field, Modal, btnGhost, btnPrimary, inputCls, money } from './pharmacyUi';

function emptyLine() {
  return {
    product_id: '',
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
}

function today() {
  return new Date().toISOString().slice(0, 10);
}

export default function PurchasesPage() {
  const navigate = useNavigate();
  const fileRef = useRef(null);
  const margRef = useRef(null);
  const registerRef = useRef(null);
  const [rows, setRows] = useState([]);
  const [products, setProducts] = useState([]);
  const [loading, setLoading] = useState(true);
  const [q, setQ] = useState('');
  const [open, setOpen] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [autoCommit, setAutoCommit] = useState(false);
  const [header, setHeader] = useState({ bill_no: '', supplier_name: '', bill_date: today(), notes: '' });
  const [lines, setLines] = useState([emptyLine()]);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const qs = new URLSearchParams({ page_size: '50' });
      if (q.trim()) qs.set('q', q.trim());
      const res = await apiFetch(`/pharmacy/purchases?${qs.toString()}`);
      setRows(res.items || []);
    } catch (err) {
      toast.error(err.message || 'Could not load purchase bills');
    } finally {
      setLoading(false);
    }
  }, [q]);

  useEffect(() => {
    const timer = setTimeout(load, 250);
    return () => clearTimeout(timer);
  }, [load]);

  async function openNew() {
    setHeader({ bill_no: '', supplier_name: '', bill_date: today(), notes: '' });
    setLines([emptyLine()]);
    setOpen(true);
    if (products.length === 0) {
      try {
        const res = await apiFetch('/pharmacy/products?page_size=100');
        setProducts(res.items || []);
      } catch {
        /* product picker stays empty — manual entry still works */
      }
    }
  }

  function setLine(index, patch) {
    setLines((prev) => prev.map((line, i) => (i === index ? { ...line, ...patch } : line)));
  }

  function pickProduct(index, value) {
    const found = products.find((p) => String(p.id) === String(value));
    if (!found) {
      setLine(index, { product_id: '', name: '', brand: '', pack_size: '', gst_rate: 12 });
      return;
    }
    setLine(index, {
      product_id: found.id,
      name: found.name,
      brand: found.brand || '',
      pack_size: found.pack_size || '',
      gst_rate: found.gst_rate ?? 12,
      mrp: found.mrp || '',
    });
  }

  const totals = lines.reduce(
    (acc, line) => {
      const amount = Number(line.qty || 0) * Number(line.purchase_rate || 0);
      acc.subtotal += amount;
      acc.tax += (amount * Number(line.gst_rate || 0)) / 100;
      return acc;
    },
    { subtotal: 0, tax: 0 }
  );

  async function saveBill(e) {
    e.preventDefault();
    const items = lines
      .filter((line) => (line.name || '').trim() && (Number(line.qty || 0) > 0 || Number(line.free_qty || 0) > 0))
      .map((line) => ({
        product_id: line.product_id ? Number(line.product_id) : null,
        name: line.name,
        brand: line.brand,
        pack_size: line.pack_size,
        batch_no: line.batch_no,
        expiry: line.expiry,
        qty: Number(line.qty || 0),
        free_qty: Number(line.free_qty || 0),
        purchase_rate: Number(line.purchase_rate || 0),
        mrp: Number(line.mrp || 0),
        gst_rate: Number(line.gst_rate || 0),
      }));
    if (!items.length) {
      toast.error('Add at least one product line');
      return;
    }
    setSaving(true);
    try {
      await apiFetch('/pharmacy/purchases', {
        method: 'POST',
        body: JSON.stringify({ ...header, items }),
      });
      toast.success('Purchase bill saved and stock updated');
      setOpen(false);
      load();
    } catch (err) {
      toast.error(err.message || 'Could not save bill');
    } finally {
      setSaving(false);
    }
  }

  async function uploadPdf(file) {
    if (!file) return;
    setUploading(true);
    const body = new FormData();
    body.append('file', file);
    if (autoCommit) body.append('auto', 'true');
    try {
      const res = await apiFetch('/pharmacy/imports', { method: 'POST', body });
      if (res.auto) {
        toast.success(`Imported — bill total ${money(res.purchase?.total || 0)}`);
        load();
      } else {
        toast.success(res.rows?.length ? `${res.rows.length} rows extracted — review before saving` : 'PDF uploaded — add rows manually');
        navigate(`/pharmacy/imports/${res.job.id}`);
      }
    } catch (err) {
      toast.error(err.message || 'Could not read this PDF');
    } finally {
      setUploading(false);
      if (fileRef.current) fileRef.current.value = '';
    }
  }

  async function uploadMarg(file) {
    if (!file) return;
    setUploading(true);
    const body = new FormData();
    body.append('file', file);
    try {
      const res = await apiFetch('/pharmacy/imports/marg', { method: 'POST', body });
      toast.success(`${res.rows_saved} medicine(s) imported from Marg`);
      load();
    } catch (err) {
      toast.error(err.message || 'Could not import the Marg file');
    } finally {
      setUploading(false);
      if (margRef.current) margRef.current.value = '';
    }
  }

  async function uploadRegister(file) {
    if (!file) return;
    setUploading(true);
    const body = new FormData();
    body.append('file', file);
    body.append('kind', 'stock');
    if (autoCommit) body.append('auto', 'true');
    try {
      const res = await apiFetch('/pharmacy/imports', { method: 'POST', body });
      if (res.auto) {
        toast.success(`${res.rows_saved} stock row(s) imported from the register`);
        load();
      } else {
        toast.success(res.warning || 'Register uploaded — add or confirm the stock rows');
        navigate(`/pharmacy/imports/${res.job.id}`);
      }
    } catch (err) {
      toast.error(err.message || 'Could not read the register');
    } finally {
      setUploading(false);
      if (registerRef.current) registerRef.current.value = '';
    }
  }

  async function remove(row) {
    if (!window.confirm(`Delete purchase bill ${row.bill_no || `#${row.id}`}? Stock will be reversed.`)) return;
    try {
      await apiFetch(`/pharmacy/purchases/${row.id}`, { method: 'DELETE' });
      toast.success('Bill deleted');
      load();
    } catch (err) {
      toast.error(err.message || 'Could not delete bill');
    }
  }

  return (
    <div className="mx-auto max-w-6xl space-y-4 p-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="flex items-center gap-2 text-xl font-bold text-slate-900">
            <Truck className="h-5 w-5 text-brand-600" /> Purchase Bills
          </h1>
          <p className="mt-0.5 text-xs text-slate-500">
            Upload a supplier PDF (AI reads the table), a Marg CSV/Excel export, or a register page — then confirm or auto-import.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <input
            ref={fileRef}
            type="file"
            accept="application/pdf"
            className="hidden"
            onChange={(e) => uploadPdf(e.target.files?.[0])}
          />
          <input
            ref={margRef}
            type="file"
            accept=".csv,.xlsx"
            className="hidden"
            onChange={(e) => uploadMarg(e.target.files?.[0])}
          />
          <input
            ref={registerRef}
            type="file"
            accept=".pdf,.jpg,.jpeg,.png,.webp"
            className="hidden"
            onChange={(e) => uploadRegister(e.target.files?.[0])}
          />
          <button type="button" className={btnGhost} onClick={() => fileRef.current?.click()} disabled={uploading}>
            {uploading ? <Loader2 className="h-4 w-4 animate-spin" /> : <FileUp className="h-4 w-4" />} Upload PDF
          </button>
          <button type="button" className={btnGhost} onClick={() => margRef.current?.click()} disabled={uploading}>
            <FileSpreadsheet className="h-4 w-4" /> Marg CSV/Excel
          </button>
          <button type="button" className={btnGhost} onClick={() => registerRef.current?.click()} disabled={uploading}>
            <ScanLine className="h-4 w-4" /> Register
          </button>
          <button type="button" className={btnPrimary} onClick={openNew}>
            <Plus className="h-4 w-4" /> New Bill
          </button>
        </div>
      </div>

      <label className="flex items-center gap-2 rounded-2xl border border-slate-200 bg-white px-4 py-2.5 text-[11px] text-slate-600">
        <input type="checkbox" checked={autoCommit} onChange={(e) => setAutoCommit(e.target.checked)} className="h-3.5 w-3.5 rounded border-slate-300" />
        <span>
          Auto-import (skip review) — extracted rows are saved straight to stock. Leave off to review before saving.
        </span>
      </label>

      <div className="flex items-center gap-2 rounded-2xl border border-slate-200 bg-white p-3">
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute left-2.5 top-2.5 h-4 w-4 text-slate-400" />
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search bill no or supplier…" className={`${inputCls} pl-8`} />
        </div>
      </div>

      <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white">
        <div className="hidden grid-cols-12 gap-2 border-b border-slate-100 bg-slate-50 px-4 py-2.5 text-[10px] font-bold uppercase tracking-wide text-slate-400 sm:grid">
          <div className="col-span-3">Bill</div>
          <div className="col-span-4">Supplier</div>
          <div className="col-span-2">Date</div>
          <div className="col-span-2 text-right">Total</div>
          <div className="col-span-1" />
        </div>
        {loading ? (
          <SkeletonTable rows={5} cols={5} className="rounded-none border-0 shadow-none" />
        ) : rows.length === 0 ? (
          <div className="p-10 text-center text-xs text-slate-500">
            <ReceiptText className="mx-auto mb-2 h-6 w-6 text-slate-300" />
            No purchase bills yet.
          </div>
        ) : (
          rows.map((row) => (
            <div key={row.id} className="grid grid-cols-1 items-center gap-2 border-b border-slate-50 px-4 py-3 last:border-0 sm:grid-cols-12">
              <div className="sm:col-span-3">
                <div className="truncate text-xs font-bold text-slate-900">{row.bill_no || `Bill #${row.id}`}</div>
                <div className="text-[10px] text-slate-400">{row.item_count} item(s)</div>
              </div>
              <div className="text-[11px] text-slate-600 sm:col-span-4">{row.supplier_name || '—'}</div>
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
        <Modal title="New purchase bill" subtitle="Saving updates stock and the purchase rate for each batch." onClose={() => setOpen(false)} wide>
          <form onSubmit={saveBill} className="space-y-3">
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
              <Field label="Bill no">
                <input value={header.bill_no} onChange={(e) => setHeader({ ...header, bill_no: e.target.value })} className={inputCls} />
              </Field>
              <Field label="Supplier">
                <input value={header.supplier_name} onChange={(e) => setHeader({ ...header, supplier_name: e.target.value })} className={inputCls} />
              </Field>
              <Field label="Bill date">
                <input type="date" value={header.bill_date} onChange={(e) => setHeader({ ...header, bill_date: e.target.value })} className={inputCls} />
              </Field>
              <Field label="Notes">
                <input value={header.notes} onChange={(e) => setHeader({ ...header, notes: e.target.value })} className={inputCls} />
              </Field>
            </div>

            <div className="space-y-2">
              {lines.map((line, index) => (
                <div key={index} className="grid grid-cols-2 gap-2 rounded-xl border border-slate-200 p-2 sm:grid-cols-12">
                  <div className="sm:col-span-3">
                    <select value={line.product_id || ''} onChange={(e) => pickProduct(index, e.target.value)} className={inputCls}>
                      <option value="">— New / type below —</option>
                      {products.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.name} {p.pack_size ? `· ${p.pack_size}` : ''}
                        </option>
                      ))}
                    </select>
                    <input
                      value={line.name}
                      onChange={(e) => setLine(index, { name: e.target.value })}
                      placeholder="Product name"
                      className={`${inputCls} mt-1`}
                    />
                  </div>
                  <div className="sm:col-span-2">
                    <input value={line.batch_no} onChange={(e) => setLine(index, { batch_no: e.target.value })} placeholder="Batch" className={inputCls} />
                    <input type="month" value={line.expiry} onChange={(e) => setLine(index, { expiry: e.target.value })} className={`${inputCls} mt-1`} />
                  </div>
                  <div className="grid grid-cols-3 gap-1 sm:col-span-3">
                    <input type="number" value={line.qty} onChange={(e) => setLine(index, { qty: e.target.value })} placeholder="Qty" className={inputCls} />
                    <input type="number" value={line.free_qty} onChange={(e) => setLine(index, { free_qty: e.target.value })} placeholder="Free" className={inputCls} />
                    <input type="number" value={line.gst_rate} onChange={(e) => setLine(index, { gst_rate: e.target.value })} placeholder="GST%" className={inputCls} />
                  </div>
                  <div className="grid grid-cols-2 gap-1 sm:col-span-3">
                    <input
                      type="number"
                      step="0.01"
                      value={line.purchase_rate}
                      onChange={(e) => setLine(index, { purchase_rate: e.target.value })}
                      placeholder="Rate ₹"
                      className={inputCls}
                    />
                    <input type="number" step="0.01" value={line.mrp} onChange={(e) => setLine(index, { mrp: e.target.value })} placeholder="MRP ₹" className={inputCls} />
                  </div>
                  <div className="flex items-center justify-end sm:col-span-1">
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
              <button type="button" onClick={() => setLines((prev) => [...prev, emptyLine()])} className={btnGhost}>
                <Plus className="h-3.5 w-3.5" /> Add line
              </button>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-slate-50 px-3 py-2">
              <div className="text-[11px] text-slate-600">
                Subtotal {money(totals.subtotal)} · GST {money(totals.tax)}{' '}
                <span className="font-bold text-slate-900">Total {money(totals.subtotal + totals.tax)}</span>
              </div>
              <div className="flex gap-2">
                <button type="button" className={btnGhost} onClick={() => setOpen(false)}>
                  Cancel
                </button>
                <button type="submit" className={btnPrimary} disabled={saving}>
                  {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : null} Save bill
                </button>
              </div>
            </div>
          </form>
        </Modal>
      ) : null}
    </div>
  );
}
