import React, { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import {
  AlertCircle,
  BellRing,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Download,
  IndianRupee,
  Layers,
  Pencil,
  Phone,
  Plus,
  Printer,
  Receipt,
  Search,
  SlidersHorizontal,
  Trash2,
  Users,
  Wallet,
  X,
} from 'lucide-react';
import { toast } from 'sonner';
import { apiFetch, getToken } from '../api/client';
import FeeConfigPanel from '../components/FeeConfigPanel';

function inr(n) {
  return `₹${Number(n || 0).toLocaleString('en-IN')}`;
}

function inrExact(n) {
  return `₹${Number(n || 0).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

const STATUS_BADGE = {
  paid: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  partial: 'bg-amber-50 text-amber-800 border-amber-200',
  pending: 'bg-rose-50 text-rose-700 border-rose-200',
  no_fee: 'bg-slate-100 text-slate-500 border-slate-200',
};

export default function FeesPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const initialClass = searchParams.get('class') || 'all';
  const initialStatus = searchParams.get('status') || 'all';
  const initialTab = searchParams.get('tab') || '';

  const [view, setView] = useState(
    initialTab === 'config'
      ? 'config'
      : (initialClass !== 'all' || initialStatus !== 'all' ? 'students' : 'classes'),
  ); // 'classes' | 'students' | 'invoices' | 'config'
  const [classFilter, setClassFilter] = useState(initialClass);
  const [status, setStatus] = useState(initialStatus);
  const [q, setQ] = useState('');
  const [data, setData] = useState({
    school_info: {},
    summary: {},
    class_summary: [],
    student_ledger: [],
    students: [],
    items: [],
  });
  const [loading, setLoading] = useState(true);
  const [expandedStudents, setExpandedStudents] = useState({});

  // Modals
  const [collectTarget, setCollectTarget] = useState(null);
  const [collectAmt, setCollectAmt] = useState('');
  const [collectMode, setCollectMode] = useState('UPI');

  const [bulkOpen, setBulkOpen] = useState(false);
  const [bulkForm, setBulkForm] = useState({
    class_name: 'ALL',
    term_name: '1st Instalment: Tuition & Academic Fee (2026–27)',
    amount_due: 12000,
    due_date: '2026-07-30',
  });

  const [invoiceModal, setInvoiceModal] = useState(null); // null | { mode: 'create' | 'edit', row?: ... }
  const [invoiceForm, setInvoiceForm] = useState({
    student_id: '',
    term_name: 'Term Tuition Fee (2026–27)',
    amount_due: 15000,
    amount_paid: 0,
    payment_mode: 'UPI',
    due_date: '2026-07-30',
  });

  const [receiptTarget, setReceiptTarget] = useState(null);
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [busy, setBusy] = useState(false);

  async function load(cls = classFilter, st = status, search = q) {
    setLoading(true);
    try {
      const qs = new URLSearchParams();
      if (cls && cls !== 'all') qs.set('class_name', cls);
      if (st && st !== 'all') qs.set('status', st);
      if (search.trim()) qs.set('q', search.trim());
      const res = await apiFetch(`/fees?${qs.toString()}`);
      setData(res);
    } catch {
      toast.error('Failed to load fee management data');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    const t = setTimeout(() => load(classFilter, status, q), 100);
    return () => clearTimeout(t);
  }, [classFilter, status, q]);

  function selectClassAndViewStudents(cname) {
    setClassFilter(cname);
    setView('students');
    setSearchParams(cname === 'all' ? {} : { class: cname });
  }

  function openCollect(inv, studentMeta = null) {
    setCollectTarget({
      ...inv,
      student_name: inv.student_name || studentMeta?.student_name || '',
      class_name: inv.class_name || studentMeta?.class_name || '',
      section: inv.section || studentMeta?.section || '',
      admission_no: inv.admission_no || studentMeta?.admission_no || '',
      parent_name: inv.parent_name || studentMeta?.parent_name || '',
    });
    setCollectAmt(String(inv.balance ?? Math.max(0, (inv.amount_due || 0) - (inv.amount_paid || 0))));
    setCollectMode('UPI');
  }

  function openCreateInvoice(studentId = '') {
    setInvoiceForm({
      student_id: studentId || data.students?.[0]?.id || '',
      term_name: 'Term Tuition Fee (2026–27)',
      amount_due: 12000,
      amount_paid: 0,
      payment_mode: 'UPI',
      due_date: '2026-07-30',
    });
    setInvoiceModal({ mode: 'create' });
  }

  function openEditInvoice(inv, studentMeta = null) {
    setInvoiceForm({
      id: inv.id,
      student_id: inv.student_id || studentMeta?.student_id || '',
      student_label: `${inv.student_name || studentMeta?.student_name || ''} (${inv.class_name || studentMeta?.class_name || ''})`,
      term_name: inv.term_name || '',
      amount_due: inv.amount_due || 0,
      amount_paid: inv.amount_paid || 0,
      payment_mode: inv.payment_mode || 'Cash',
      due_date: inv.due_date || '2026-07-30',
    });
    setInvoiceModal({ mode: 'edit', id: inv.id });
  }

  function openBulkForClass(cname = 'ALL') {
    setBulkForm({
      class_name: cname,
      term_name: '1st Instalment: Tuition & Academic Fee (2026–27)',
      amount_due: 12000,
      due_date: '2026-07-30',
    });
    setBulkOpen(true);
  }

  function openReceipt(inv, studentMeta = null) {
    setReceiptTarget({
      ...inv,
      student_name: inv.student_name || studentMeta?.student_name || '',
      class_name: inv.class_name || studentMeta?.class_name || '',
      section: inv.section || studentMeta?.section || '',
      admission_no: inv.admission_no || studentMeta?.admission_no || '',
      parent_name: inv.parent_name || studentMeta?.parent_name || '',
      phone: inv.phone || studentMeta?.phone || '',
    });
  }

  async function submitCollect(e) {
    e.preventDefault();
    if (!collectTarget) return;
    setBusy(true);
    try {
      const res = await apiFetch(`/fees/${collectTarget.id}/collect`, {
        method: 'POST',
        body: JSON.stringify({ amount: Number(collectAmt), payment_mode: collectMode }),
      });
      toast.success(`Payment collected! Receipt: ${res.receipt_no}`);
      const updatedForReceipt = {
        ...collectTarget,
        amount_paid: res.amount_paid,
        balance: res.balance,
        status: res.status,
        receipt_no: res.receipt_no,
        payment_mode: res.payment_mode,
        paid_at: new Date().toISOString(),
      };
      setCollectTarget(null);
      setReceiptTarget(updatedForReceipt);
      load(classFilter, status, q);
    } catch (err) {
      toast.error(err.message || 'Payment failed');
    } finally {
      setBusy(false);
    }
  }

  async function submitInvoice(e) {
    e.preventDefault();
    setBusy(true);
    try {
      if (invoiceModal.mode === 'create') {
        if (!invoiceForm.student_id) {
          toast.error('Please select a student');
          setBusy(false);
          return;
        }
        await apiFetch('/fees', {
          method: 'POST',
          body: JSON.stringify({
            student_id: Number(invoiceForm.student_id),
            term_name: invoiceForm.term_name,
            amount_due: Number(invoiceForm.amount_due),
            amount_paid: Number(invoiceForm.amount_paid || 0),
            payment_mode: invoiceForm.payment_mode,
            due_date: invoiceForm.due_date,
          }),
        });
        toast.success('Fee invoice created');
      } else {
        await apiFetch(`/fees/${invoiceModal.id}`, {
          method: 'PUT',
          body: JSON.stringify({
            term_name: invoiceForm.term_name,
            amount_due: Number(invoiceForm.amount_due),
            amount_paid: Number(invoiceForm.amount_paid || 0),
            payment_mode: invoiceForm.payment_mode,
            due_date: invoiceForm.due_date,
          }),
        });
        toast.success('Fee record updated');
      }
      setInvoiceModal(null);
      load(classFilter, status, q);
    } catch (err) {
      toast.error(err.message || 'Could not save fee record');
    } finally {
      setBusy(false);
    }
  }

  async function submitBulkClassFee(e) {
    e.preventDefault();
    setBusy(true);
    try {
      const res = await apiFetch('/fees/bulk-class', {
        method: 'POST',
        body: JSON.stringify({
          class_name: bulkForm.class_name,
          term_name: bulkForm.term_name,
          amount_due: Number(bulkForm.amount_due),
          due_date: bulkForm.due_date,
        }),
      });
      toast.success(
        `Assigned fee to ${res.created} student(s)${res.skipped ? ` (${res.skipped} already billed)` : ''}`,
      );
      setBulkOpen(false);
      load(classFilter, status, q);
    } catch (err) {
      toast.error(err.message || 'Bulk class fee assignment failed');
    } finally {
      setBusy(false);
    }
  }

  async function confirmDeleteInvoice() {
    if (!deleteTarget) return;
    setBusy(true);
    try {
      await apiFetch(`/fees/${deleteTarget.id}`, { method: 'DELETE' });
      toast.success('Fee entry deleted');
      setDeleteTarget(null);
      load(classFilter, status, q);
    } catch (err) {
      toast.error(err.message || 'Delete failed');
    } finally {
      setBusy(false);
    }
  }

  async function handleExportCsv() {
    try {
      const qs = new URLSearchParams();
      if (classFilter !== 'all') qs.set('class_name', classFilter);
      if (status !== 'all') qs.set('status', status);
      const token = getToken();
      const resp = await fetch(`/api/v1/fees/export/csv?${qs.toString()}`, {
        headers: token ? { Authorization: `Bearer ${token}` } : {},
      });
      if (!resp.ok) throw new Error('Export failed');
      const blob = await resp.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `fee-report-${classFilter === 'all' ? 'all-classes' : classFilter.toLowerCase().replace(/\s+/g, '-')}.csv`;
      a.click();
      URL.revokeObjectURL(url);
      toast.success('Fee report exported (CSV)');
    } catch (err) {
      toast.error(err.message || 'CSV export failed');
    }
  }

  function toggleStudentExpand(sid) {
    setExpandedStudents((prev) => ({ ...prev, [sid]: !prev[sid] }));
  }

  const s = data.summary || {};
  const classes = data.class_summary || [];
  const schoolInfo = data.school_info || {};

  return (
    <div className="p-5 sm:p-6 max-w-[1280px] mx-auto space-y-5">
      {/* HEADER */}
      <div className="no-print flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-bold tracking-tight text-slate-900">Class-Wise Fee Management</h1>
          <p className="text-xs text-slate-500 mt-0.5">
            Track paid vs pending fees per class, bulk-assign class fees, collect instalments &amp; print receipts
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Link
            to="/automation"
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-amber-200 bg-amber-50 text-amber-700 text-xs font-semibold hover:bg-amber-100"
          >
            <BellRing className="w-3.5 h-3.5" />
            Fee Reminder Automation
          </Link>
          <button
            type="button"
            onClick={handleExportCsv}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-slate-200 bg-white text-slate-700 text-xs font-semibold hover:bg-slate-50"
          >
            <Download className="w-3.5 h-3.5" />
            Export CSV
          </button>
          <button
            type="button"
            onClick={() => openBulkForClass(classFilter === 'all' ? 'ALL' : classFilter)}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-brand-200 bg-brand-50 text-brand-700 text-xs font-semibold hover:bg-brand-100"
          >
            <Layers className="w-3.5 h-3.5" />
            Assign Class Fee
          </button>
          <button
            type="button"
            onClick={() => openCreateInvoice()}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-brand-600 text-white text-xs font-semibold hover:bg-brand-700 shadow-xs"
          >
            <Plus className="w-4 h-4" />
            Add Fee Invoice
          </button>
        </div>
      </div>

      {/* 4 EXECUTIVE KPI CARDS */}
      <div className="no-print grid grid-cols-2 lg:grid-cols-4 gap-3.5">
        <div className="bg-white rounded-2xl border border-slate-200/90 p-4">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
              {classFilter === 'all' ? 'Total Fee Billed' : `${classFilter} Billed`}
            </span>
            <IndianRupee className="w-4 h-4 text-slate-500" />
          </div>
          <p className="text-2xl font-extrabold text-slate-900 mt-1.5">{inr(s.total_due)}</p>
          <p className="text-[11px] text-slate-500 mt-1">{s.total_classes || 0} active classes</p>
        </div>

        <div className="bg-white rounded-2xl border border-slate-200/90 p-4">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">Total Collected</span>
            <Wallet className="w-4 h-4 text-emerald-600" />
          </div>
          <p className="text-2xl font-extrabold text-emerald-700 mt-1.5">{inr(s.total_collected)}</p>
          <div className="mt-1.5 flex items-center gap-2">
            <div className="flex-1 h-1.5 rounded-full bg-slate-100 overflow-hidden">
              <div className="h-full bg-emerald-500 rounded-full" style={{ width: `${s.collection_pct || 0}%` }} />
            </div>
            <span className="text-[11px] font-bold text-emerald-700">{s.collection_pct || 0}%</span>
          </div>
        </div>

        <div className="bg-white rounded-2xl border border-slate-200/90 p-4">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">Pending Dues</span>
            <AlertCircle className="w-4 h-4 text-rose-600" />
          </div>
          <p className="text-2xl font-extrabold text-rose-600 mt-1.5">{inr(s.total_pending)}</p>
          <p className="text-[11px] text-slate-500 mt-1">
            {(s.pending_count || 0) + (s.partial_count || 0)} pending / partial invoices
          </p>
        </div>

        <div className="bg-white rounded-2xl border border-slate-200/90 p-4">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">Students With Dues</span>
            <Users className="w-4 h-4 text-amber-600" />
          </div>
          <p className="text-2xl font-extrabold text-slate-900 mt-1.5">{s.due_students_count || 0}</p>
          <p className="text-[11px] text-emerald-700 font-medium mt-1">{s.paid_count || 0} invoices settled</p>
        </div>
      </div>

      {/* VIEW SWITCHER + CLASS FILTER BAR */}
      <div className="no-print flex flex-wrap items-center justify-between gap-3">
        <div className="bg-white rounded-xl border border-slate-200 p-1 inline-flex items-center gap-1">
          {[
            ['classes', 'Class-Wise Summary', Layers],
            ['students', 'Student Ledger', Users],
            ['invoices', 'All Invoices', Receipt],
            ['config', 'Fee Structure Setup', SlidersHorizontal],
          ].map(([id, label, Icon]) => (
            <button
              key={id}
              type="button"
              onClick={() => setView(id)}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors ${
                view === id ? 'bg-brand-600 text-white' : 'text-slate-600 hover:bg-slate-100'
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
              {label}
            </button>
          ))}
        </div>

        {view !== 'classes' && view !== 'config' && (
          <div className="flex flex-wrap items-center gap-2">
            <select
              value={classFilter}
              onChange={(e) => {
                setClassFilter(e.target.value);
                setSearchParams(e.target.value === 'all' ? {} : { class: e.target.value });
              }}
              className="px-3 py-1.5 text-xs font-semibold border border-slate-200 rounded-xl bg-white text-slate-800"
            >
              <option value="all">All Classes ({classes.length})</option>
              {classes.map((c) => (
                <option key={c.class_name} value={c.class_name}>
                  {c.class_name} ({c.student_count} students · Due {inr(c.total_pending)})
                </option>
              ))}
            </select>

            <div className="bg-white rounded-xl border border-slate-200 p-1 inline-flex items-center gap-1">
              {[
                ['all', 'All'],
                ['pending', 'Pending'],
                ['partial', 'Partial'],
                ['paid', 'Paid'],
              ].map(([id, label]) => (
                <button
                  key={id}
                  type="button"
                  onClick={() => setStatus(id)}
                  className={`px-2.5 py-1 rounded-lg text-xs font-semibold ${
                    status === id ? 'bg-slate-900 text-white' : 'text-slate-600 hover:bg-slate-100'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>

            <div className="relative w-56">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={q}
                onChange={(e) => setQ(e.target.value)}
                placeholder="Search student, parent, receipt..."
                className="w-full pl-8 pr-3 py-1.5 text-xs border border-slate-200 rounded-xl bg-white focus:outline-none focus:border-brand-600"
              />
            </div>
          </div>
        )}
      </div>

      {/* ===================================================================== */}
      {/* TAB 0: FEE STRUCTURE CONFIGURATION (CLASS-WISE FEE SETUP)             */}
      {/* ===================================================================== */}
      {view === 'config' && <FeeConfigPanel initialClass={initialClass !== 'all' ? initialClass : ''} />}

      {/* ===================================================================== */}
      {/* TAB 1: CLASS-WISE FEE SUMMARY TABLE (EVERY CLASS PAID vs PENDING)     */}
      {/* ===================================================================== */}
      {view === 'classes' && (
        <div className="no-print bg-white rounded-2xl border border-slate-200/90 overflow-hidden shadow-xs">
          <div className="px-5 py-4 border-b border-slate-100 flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-bold text-slate-900">Class-Wise Fee Status</h2>
              <p className="text-[11px] text-slate-500">Click any class to inspect student-wise paid &amp; pending dues</p>
            </div>
            {classFilter !== 'all' && (
              <button
                type="button"
                onClick={() => { setClassFilter('all'); setSearchParams({}); }}
                className="text-xs font-semibold text-brand-700 hover:underline"
              >
                Clear Class Filter ({classFilter})
              </button>
            )}
          </div>

          {loading ? (
            <div className="p-10 text-center text-xs text-slate-500">Loading class-wise fee report...</div>
          ) : classes.length === 0 ? (
            <div className="p-12 text-center text-xs text-slate-500">
              No enrolled classes yet. Enroll students via Admissions to start tracking class-wise fees.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="bg-slate-50 text-[11px] uppercase tracking-wider text-slate-500 border-b border-slate-200">
                    <th className="px-5 py-3 font-semibold">Class</th>
                    <th className="px-3 py-3 font-semibold text-center">Students</th>
                    <th className="px-3 py-3 font-semibold text-right">Total Billed</th>
                    <th className="px-3 py-3 font-semibold text-right">Paid</th>
                    <th className="px-3 py-3 font-semibold text-right">Pending</th>
                    <th className="px-4 py-3 font-semibold">Collection %</th>
                    <th className="px-3 py-3 font-semibold">Account Status</th>
                    <th className="px-5 py-3 font-semibold text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-sm">
                  {classes.map((c) => (
                    <tr key={c.class_name} className="hover:bg-slate-50/70 transition-colors">
                      <td className="px-5 py-3.5">
                        <button
                          type="button"
                          onClick={() => selectClassAndViewStudents(c.class_name)}
                          className="font-bold text-slate-900 hover:text-brand-700 text-left"
                        >
                          {c.class_name}
                        </button>
                        <p className="text-[11px] text-slate-400">{c.invoice_count} invoice(s)</p>
                      </td>
                      <td className="px-3 py-3.5 text-center font-semibold text-slate-700">{c.student_count}</td>
                      <td className="px-3 py-3.5 text-right font-bold text-slate-900">{inr(c.total_billed)}</td>
                      <td className="px-3 py-3.5 text-right font-bold text-emerald-700">{inr(c.total_collected)}</td>
                      <td className="px-3 py-3.5 text-right font-bold text-rose-600">{inr(c.total_pending)}</td>
                      <td className="px-4 py-3.5">
                        <div className="w-32 flex items-center gap-2">
                          <div className="flex-1 h-2 rounded-full bg-slate-100 overflow-hidden">
                            <div
                              className={`h-full rounded-full ${c.collection_pct >= 80 ? 'bg-emerald-500' : c.collection_pct >= 40 ? 'bg-amber-500' : 'bg-rose-500'}`}
                              style={{ width: `${c.collection_pct}%` }}
                            />
                          </div>
                          <span className="text-xs font-bold text-slate-700 w-9 text-right">{c.collection_pct}%</span>
                        </div>
                      </td>
                      <td className="px-3 py-3.5">
                        <div className="flex items-center gap-1.5 text-[11px] font-semibold">
                          <span className="px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700">{c.paid_students} Paid</span>
                          {c.partial_students > 0 && (
                            <span className="px-2 py-0.5 rounded-full bg-amber-50 text-amber-800">{c.partial_students} Partial</span>
                          )}
                          {c.pending_students > 0 && (
                            <span className="px-2 py-0.5 rounded-full bg-rose-50 text-rose-700">{c.pending_students} Due</span>
                          )}
                        </div>
                      </td>
                      <td className="px-5 py-3.5 text-right">
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => openBulkForClass(c.class_name)}
                            className="px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white text-slate-700 hover:bg-slate-50 text-xs font-semibold"
                          >
                            + Assign Fee
                          </button>
                          <button
                            type="button"
                            onClick={() => selectClassAndViewStudents(c.class_name)}
                            className="px-3 py-1.5 rounded-lg bg-brand-600 hover:bg-brand-700 text-white text-xs font-semibold"
                          >
                            View Students
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* ===================================================================== */}
      {/* TAB 2: STUDENT-WISE FEE LEDGER (FILTERED BY CLASS, EXPANDABLE INSTALMENTS) */}
      {/* ===================================================================== */}
      {view === 'students' && (
        <div className="no-print space-y-3">
          {/* Quick Class Pills */}
          {classes.length > 0 && (
            <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
              <button
                type="button"
                onClick={() => { setClassFilter('all'); setSearchParams({}); }}
                className={`px-3 py-1.5 rounded-xl text-xs font-semibold whitespace-nowrap border transition ${
                  classFilter === 'all' ? 'bg-slate-900 text-white border-slate-900' : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                }`}
              >
                All Classes
              </button>
              {classes.map((c) => (
                <button
                  key={c.class_name}
                  type="button"
                  onClick={() => selectClassAndViewStudents(c.class_name)}
                  className={`px-3 py-1.5 rounded-xl text-xs font-semibold whitespace-nowrap border transition inline-flex items-center gap-1.5 ${
                    classFilter === c.class_name ? 'bg-brand-600 text-white border-brand-600' : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                  }`}
                >
                  <span>{c.class_name}</span>
                  {c.total_pending > 0 && (
                    <span className={`text-[10px] px-1.5 py-0.2 rounded-full ${classFilter === c.class_name ? 'bg-white/20 text-white' : 'bg-rose-50 text-rose-700'}`}>
                      {inr(c.total_pending)}
                    </span>
                  )}
                </button>
              ))}
            </div>
          )}

          <div className="bg-white rounded-2xl border border-slate-200/90 overflow-hidden shadow-xs">
            {loading ? (
              <div className="p-10 text-center text-xs text-slate-500">Loading student fee ledger...</div>
            ) : (data.student_ledger || []).length === 0 ? (
              <div className="p-10 text-center text-xs text-slate-500">No students match this filter.</div>
            ) : (
              <div className="divide-y divide-slate-100">
                {data.student_ledger.map((stu) => {
                  const isOpen = Boolean(expandedStudents[stu.student_id]) || stu.invoices.length <= 3;
                  const nextPendingInv = stu.invoices.find((i) => i.balance > 0);
                  return (
                    <div key={stu.student_id} className="p-4 hover:bg-slate-50/40 transition-colors">
                      <div className="flex flex-wrap items-center justify-between gap-3">
                        <div className="flex items-center gap-3 min-w-0">
                          <button
                            type="button"
                            onClick={() => toggleStudentExpand(stu.student_id)}
                            className="p-1 rounded-lg hover:bg-slate-100 text-slate-500"
                          >
                            {isOpen ? <ChevronDown className="w-4 h-4" /> : <ChevronRight className="w-4 h-4" />}
                          </button>
                          <div className="min-w-0">
                            <div className="flex items-center gap-2 flex-wrap">
                              <p className="font-bold text-sm text-slate-900">{stu.student_name}</p>
                              <span className="text-[11px] font-bold px-2 py-0.5 rounded-md bg-slate-100 text-slate-700">
                                {stu.class_name} ({stu.section})
                              </span>
                              <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full border uppercase ${STATUS_BADGE[stu.status] || STATUS_BADGE.pending}`}>
                                {stu.status === 'no_fee' ? 'No Fee Billed' : stu.status}
                              </span>
                            </div>
                            <p className="text-[11px] text-slate-500 mt-0.5 flex items-center gap-2 flex-wrap">
                              <span className="font-mono">{stu.admission_no}</span>
                              <span>·</span>
                              <span>{stu.parent_name}</span>
                              {stu.phone && (
                                <span className="inline-flex items-center gap-1">
                                  <Phone className="w-3 h-3" /> {stu.phone}
                                </span>
                              )}
                            </p>
                          </div>
                        </div>

                        <div className="flex flex-wrap items-center gap-4">
                          <div className="grid grid-cols-3 gap-4 text-right text-xs">
                            <div>
                              <p className="text-[10px] text-slate-400 uppercase font-semibold">Total</p>
                              <p className="font-bold text-slate-900">{inr(stu.total_billed)}</p>
                            </div>
                            <div>
                              <p className="text-[10px] text-slate-400 uppercase font-semibold">Paid</p>
                              <p className="font-bold text-emerald-700">{inr(stu.total_paid)}</p>
                            </div>
                            <div>
                              <p className="text-[10px] text-slate-400 uppercase font-semibold">Pending</p>
                              <p className="font-bold text-rose-600">{inr(stu.total_pending)}</p>
                            </div>
                          </div>

                          <div className="flex items-center gap-1.5">
                            {nextPendingInv && (
                              <button
                                type="button"
                                onClick={() => openCollect(nextPendingInv, stu)}
                                className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold"
                              >
                                <IndianRupee className="w-3.5 h-3.5" />
                                Collect
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => openCreateInvoice(stu.student_id)}
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white text-slate-700 hover:bg-slate-50 text-xs font-semibold"
                            >
                              <Plus className="w-3.5 h-3.5" /> Fee
                            </button>
                          </div>
                        </div>
                      </div>

                      {/* Nested Instalment / Term Rows */}
                      {isOpen && stu.invoices.length > 0 && (
                        <div className="mt-3 ml-8 rounded-xl border border-slate-200/80 bg-slate-50/60 divide-y divide-slate-200/60 text-xs">
                          {stu.invoices.map((inv) => (
                            <div key={inv.id} className="px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2">
                              <div className="min-w-0">
                                <p className="font-semibold text-slate-800">{inv.term_name}</p>
                                <p className="text-[11px] text-slate-500">
                                  Due: {inv.due_date || '—'}
                                  {inv.receipt_no ? ` · Receipt: ${inv.receipt_no} (${inv.payment_mode})` : ''}
                                </p>
                              </div>
                              <div className="flex items-center gap-3">
                                <div className="text-right">
                                  <span className="font-bold text-slate-900">{inr(inv.amount_due)}</span>
                                  <span className="text-emerald-700 font-semibold ml-2">Paid {inr(inv.amount_paid)}</span>
                                  {inv.balance > 0 && (
                                    <span className="text-rose-600 font-semibold ml-2">Bal {inr(inv.balance)}</span>
                                  )}
                                </div>
                                <div className="flex items-center gap-1">
                                  {inv.balance > 0 && (
                                    <button
                                      type="button"
                                      onClick={() => openCollect(inv, stu)}
                                      className="px-2.5 py-1 rounded-lg bg-brand-600 hover:bg-brand-700 text-white text-[11px] font-semibold"
                                    >
                                      Pay
                                    </button>
                                  )}
                                  {inv.amount_paid > 0 && (
                                    <button
                                      type="button"
                                      onClick={() => openReceipt(inv, stu)}
                                      title="Print Fee Receipt"
                                      className="p-1.5 rounded-lg border border-slate-200 bg-white text-slate-700 hover:bg-slate-100"
                                    >
                                      <Printer className="w-3.5 h-3.5" />
                                    </button>
                                  )}
                                  <button
                                    type="button"
                                    onClick={() => openEditInvoice(inv, stu)}
                                    title="Edit Fee Entry"
                                    className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-200/70"
                                  >
                                    <Pencil className="w-3.5 h-3.5" />
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => setDeleteTarget(inv)}
                                    title="Delete Fee Entry"
                                    className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50"
                                  >
                                    <Trash2 className="w-3.5 h-3.5" />
                                  </button>
                                </div>
                              </div>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}

      {/* ===================================================================== */}
      {/* TAB 3: FLAT INVOICES & RECEIPTS REGISTER                              */}
      {/* ===================================================================== */}
      {view === 'invoices' && (
        <div className="no-print bg-white rounded-2xl border border-slate-200/90 overflow-hidden shadow-xs">
          {loading ? (
            <div className="p-10 text-center text-xs text-slate-500">Loading fee register...</div>
          ) : data.items.length === 0 ? (
            <div className="p-10 text-center text-xs text-slate-500">No fee invoices match this filter.</div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="bg-slate-50 border-b border-slate-200 text-[11px] uppercase tracking-wider text-slate-500">
                  <tr>
                    <th className="px-4 py-3 font-semibold">Student &amp; Class</th>
                    <th className="px-4 py-3 font-semibold">Fee Term</th>
                    <th className="px-4 py-3 font-semibold text-right">Billed / Paid / Due</th>
                    <th className="px-4 py-3 font-semibold">Status &amp; Receipt</th>
                    <th className="px-4 py-3 font-semibold text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {data.items.map((row) => (
                    <tr key={row.id} className="hover:bg-slate-50/70">
                      <td className="px-4 py-3">
                        <p className="font-bold text-slate-900">{row.student_name}</p>
                        <p className="text-[11px] text-slate-500">
                          {row.class_name} ({row.section}) · <span className="font-mono">{row.admission_no}</span>
                        </p>
                      </td>
                      <td className="px-4 py-3 text-xs text-slate-700">
                        <p className="font-semibold">{row.term_name}</p>
                        <p className="text-[11px] text-slate-400">Due: {row.due_date || '—'}</p>
                      </td>
                      <td className="px-4 py-3 text-xs text-right">
                        <p className="font-bold text-slate-900">{inr(row.amount_due)}</p>
                        <p className="text-[11px]">
                          <span className="text-emerald-700 font-semibold">Paid {inr(row.amount_paid)}</span>
                          {row.balance > 0 && <span className="text-rose-600 font-semibold"> · Due {inr(row.balance)}</span>}
                        </p>
                      </td>
                      <td className="px-4 py-3">
                        <span className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-semibold border capitalize ${STATUS_BADGE[row.status] || STATUS_BADGE.pending}`}>
                          {row.status === 'paid' && <CheckCircle2 className="w-3 h-3" />}
                          {row.status}
                        </span>
                        {row.receipt_no && (
                          <p className="text-[11px] font-mono text-slate-500 mt-1">
                            {row.receipt_no} · {row.payment_mode}
                          </p>
                        )}
                      </td>
                      <td className="px-4 py-3 text-right">
                        <div className="inline-flex items-center gap-1">
                          {row.balance > 0 && (
                            <button
                              type="button"
                              onClick={() => openCollect(row)}
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-emerald-600 text-white text-xs font-semibold hover:bg-emerald-700"
                            >
                              <IndianRupee className="w-3.5 h-3.5" />
                              Collect
                            </button>
                          )}
                          {row.amount_paid > 0 && (
                            <button
                              type="button"
                              onClick={() => openReceipt(row)}
                              title="Print Receipt"
                              className="p-1.5 rounded-lg border border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
                            >
                              <Printer className="w-3.5 h-3.5" />
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => openEditInvoice(row)}
                            title="Edit"
                            className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100"
                          >
                            <Pencil className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => setDeleteTarget(row)}
                            title="Delete"
                            className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* COLLECT FEE MODAL */}
      {collectTarget && (
        <div className="no-print fixed inset-0 z-50 bg-slate-950/50 flex items-center justify-center p-4">
          <form onSubmit={submitCollect} className="bg-white rounded-2xl max-w-md w-full p-6 shadow-2xl space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="text-base font-bold text-slate-900">Collect Fee Payment</h2>
              <button type="button" onClick={() => setCollectTarget(null)} className="text-slate-400 hover:text-slate-700">
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 text-xs space-y-1">
              <p className="font-bold text-slate-900">
                {collectTarget.student_name} · {collectTarget.class_name}
              </p>
              <p className="text-slate-500">{collectTarget.term_name}</p>
              <div className="flex justify-between pt-1 border-t border-slate-200 font-semibold">
                <span className="text-slate-600">Pending Balance:</span>
                <span className="text-rose-700">{inr(collectTarget.balance)}</span>
              </div>
            </div>

            <div>
              <div className="flex items-center justify-between mb-1">
                <label className="text-xs font-semibold text-slate-600">Amount Received (₹) *</label>
                <div className="flex gap-1.5">
                  <button
                    type="button"
                    onClick={() => setCollectAmt(String(collectTarget.balance))}
                    className="text-[10px] font-bold px-2 py-0.5 rounded bg-emerald-50 text-emerald-700 hover:bg-emerald-100"
                  >
                    Full ({inr(collectTarget.balance)})
                  </button>
                  {collectTarget.balance >= 2 && (
                    <button
                      type="button"
                      onClick={() => setCollectAmt(String(Math.round(collectTarget.balance / 2)))}
                      className="text-[10px] font-bold px-2 py-0.5 rounded bg-slate-100 text-slate-700 hover:bg-slate-200"
                    >
                      50%
                    </button>
                  )}
                </div>
              </div>
              <input
                type="number"
                required
                min={1}
                max={collectTarget.balance}
                value={collectAmt}
                onChange={(e) => setCollectAmt(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-xl font-bold"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1">Payment Mode</label>
              <select
                value={collectMode}
                onChange={(e) => setCollectMode(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-xl bg-white"
              >
                <option>UPI</option>
                <option>Cash</option>
                <option>Bank Transfer</option>
                <option>Card</option>
                <option>Cheque</option>
              </select>
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setCollectTarget(null)} className="px-4 py-2 rounded-xl border border-slate-200 text-xs font-semibold text-slate-600">
                Cancel
              </button>
              <button type="submit" disabled={busy} className="px-4 py-2 rounded-xl bg-emerald-600 text-white text-xs font-semibold hover:bg-emerald-700 disabled:opacity-50">
                {busy ? 'Recording...' : 'Confirm & Issue Receipt'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* BULK ASSIGN CLASS FEE MODAL */}
      {bulkOpen && (
        <div className="no-print fixed inset-0 z-50 bg-slate-950/50 flex items-center justify-center p-4">
          <form onSubmit={submitBulkClassFee} className="bg-white rounded-2xl max-w-md w-full p-6 shadow-2xl space-y-4">
            <div className="flex items-center justify-between">
              <div>
                <h2 className="text-base font-bold text-slate-900">Assign Class-Wise Fee</h2>
                <p className="text-[11px] text-slate-500">Creates fee invoice for all active students in the selected class</p>
              </div>
              <button type="button" onClick={() => setBulkOpen(false)} className="text-slate-400 hover:text-slate-700">
                <X className="w-4 h-4" />
              </button>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1">Select Class *</label>
              <select
                value={bulkForm.class_name}
                onChange={(e) => setBulkForm({ ...bulkForm, class_name: e.target.value })}
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-xl bg-white"
              >
                <option value="ALL">All Active Classes</option>
                {classes.map((c) => (
                  <option key={c.class_name} value={c.class_name}>
                    {c.class_name} ({c.student_count} students)
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1">Fee Term / Description *</label>
              <input
                required
                value={bulkForm.term_name}
                onChange={(e) => setBulkForm({ ...bulkForm, term_name: e.target.value })}
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-xl"
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">Fee Amount (₹) *</label>
                <input
                  type="number"
                  required
                  min={1}
                  value={bulkForm.amount_due}
                  onChange={(e) => setBulkForm({ ...bulkForm, amount_due: e.target.value })}
                  className="w-full px-3 py-2 text-sm border border-slate-200 rounded-xl"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">Due Date</label>
                <input
                  type="date"
                  value={bulkForm.due_date}
                  onChange={(e) => setBulkForm({ ...bulkForm, due_date: e.target.value })}
                  className="w-full px-3 py-2 text-sm border border-slate-200 rounded-xl"
                />
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setBulkOpen(false)} className="px-4 py-2 rounded-xl border border-slate-200 text-xs font-semibold text-slate-600">
                Cancel
              </button>
              <button type="submit" disabled={busy} className="px-4 py-2 rounded-xl bg-brand-600 text-white text-xs font-semibold hover:bg-brand-700 disabled:opacity-50">
                {busy ? 'Assigning...' : 'Assign Class Fee'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* CREATE / EDIT SINGLE INVOICE MODAL */}
      {invoiceModal && (
        <div className="no-print fixed inset-0 z-50 bg-slate-950/50 flex items-center justify-center p-4">
          <form onSubmit={submitInvoice} className="bg-white rounded-2xl max-w-md w-full p-6 shadow-2xl space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="text-base font-bold text-slate-900">
                {invoiceModal.mode === 'create' ? 'Add Student Fee Invoice' : 'Edit Fee Entry'}
              </h2>
              <button type="button" onClick={() => setInvoiceModal(null)} className="text-slate-400 hover:text-slate-700">
                <X className="w-4 h-4" />
              </button>
            </div>

            {invoiceModal.mode === 'create' ? (
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">Student *</label>
                <select
                  required
                  value={invoiceForm.student_id}
                  onChange={(e) => setInvoiceForm({ ...invoiceForm, student_id: e.target.value })}
                  className="w-full px-3 py-2 text-sm border border-slate-200 rounded-xl bg-white"
                >
                  <option value="">Select Student</option>
                  {(data.students || []).map((st) => (
                    <option key={st.id} value={st.id}>
                      {st.class_name} — {st.student_name} ({st.admission_no})
                    </option>
                  ))}
                </select>
              </div>
            ) : (
              <div className="p-2.5 rounded-xl bg-slate-50 border border-slate-200 text-xs font-bold text-slate-800">
                {invoiceForm.student_label}
              </div>
            )}

            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1">Fee Term / Description *</label>
              <input
                required
                value={invoiceForm.term_name}
                onChange={(e) => setInvoiceForm({ ...invoiceForm, term_name: e.target.value })}
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-xl"
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">Total Fee (₹) *</label>
                <input
                  type="number"
                  required
                  min={1}
                  value={invoiceForm.amount_due}
                  onChange={(e) => setInvoiceForm({ ...invoiceForm, amount_due: e.target.value })}
                  className="w-full px-3 py-2 text-sm border border-slate-200 rounded-xl"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">Paid Amount (₹)</label>
                <input
                  type="number"
                  min={0}
                  max={invoiceForm.amount_due}
                  value={invoiceForm.amount_paid}
                  onChange={(e) => setInvoiceForm({ ...invoiceForm, amount_paid: e.target.value })}
                  className="w-full px-3 py-2 text-sm border border-slate-200 rounded-xl"
                />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">Payment Mode</label>
                <select
                  value={invoiceForm.payment_mode}
                  onChange={(e) => setInvoiceForm({ ...invoiceForm, payment_mode: e.target.value })}
                  className="w-full px-3 py-2 text-sm border border-slate-200 rounded-xl bg-white"
                >
                  <option>UPI</option>
                  <option>Cash</option>
                  <option>Bank Transfer</option>
                  <option>Card</option>
                  <option>Cheque</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">Due Date</label>
                <input
                  type="date"
                  value={invoiceForm.due_date}
                  onChange={(e) => setInvoiceForm({ ...invoiceForm, due_date: e.target.value })}
                  className="w-full px-3 py-2 text-sm border border-slate-200 rounded-xl"
                />
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setInvoiceModal(null)} className="px-4 py-2 rounded-xl border border-slate-200 text-xs font-semibold text-slate-600">
                Cancel
              </button>
              <button type="submit" disabled={busy} className="px-4 py-2 rounded-xl bg-brand-600 text-white text-xs font-semibold hover:bg-brand-700 disabled:opacity-50">
                {busy ? 'Saving...' : invoiceModal.mode === 'create' ? 'Create Invoice' : 'Update Fee'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* DELETE FEE CONFIRM MODAL */}
      {deleteTarget && (
        <div className="no-print fixed inset-0 z-50 bg-slate-950/50 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-sm w-full p-5 shadow-2xl space-y-4">
            <h3 className="text-sm font-bold text-slate-900">Delete Fee Invoice?</h3>
            <p className="text-xs text-slate-600">
              Delete <strong>{deleteTarget.term_name}</strong> ({inr(deleteTarget.amount_due)})? Class &amp; student fee balances will recalculate automatically.
            </p>
            <div className="flex justify-end gap-2">
              <button type="button" disabled={busy} onClick={() => setDeleteTarget(null)} className="px-3.5 py-2 rounded-xl border border-slate-200 text-xs font-semibold text-slate-600">
                Cancel
              </button>
              <button type="button" disabled={busy} onClick={confirmDeleteInvoice} className="px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-semibold disabled:opacity-50">
                {busy ? 'Deleting...' : 'Delete'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* PRINTABLE OFFICIAL FEE RECEIPT MODAL */}
      {receiptTarget && (
        <div className="fixed inset-0 z-50 bg-slate-950/55 flex items-center justify-center p-4 overflow-y-auto">
          <div className="bg-white rounded-2xl max-w-xl w-full shadow-2xl overflow-hidden">
            <div className="no-print px-5 py-3 bg-slate-50 border-b border-slate-200 flex items-center justify-between">
              <span className="text-xs font-bold text-slate-800">Official Fee Receipt</span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => window.print()}
                  className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-slate-900 text-white text-xs font-semibold hover:bg-slate-800"
                >
                  <Printer className="w-3.5 h-3.5" /> Print / Save PDF
                </button>
                <button type="button" onClick={() => setReceiptTarget(null)} className="p-1.5 rounded-lg text-slate-400 hover:bg-slate-200">
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            <div className="admission-print-sheet p-7 text-black font-serif space-y-5">
              <div className="text-center border-b-2 border-black pb-3 space-y-0.5">
                <h2 className="text-2xl font-bold">FEE RECEIPT</h2>
                <p className="text-sm font-bold">{schoolInfo.school_name || 'School Campus'}</p>
                {schoolInfo.address && <p className="text-xs">{schoolInfo.address}</p>}
              </div>

              <div className="grid grid-cols-2 gap-2 text-xs">
                <div><strong>Receipt No.:</strong> {receiptTarget.receipt_no || '—'}</div>
                <div className="text-right">
                  <strong>Date:</strong>{' '}
                  {receiptTarget.paid_at ? new Date(receiptTarget.paid_at).toLocaleDateString('en-IN') : new Date().toLocaleDateString('en-IN')}
                </div>
                <div><strong>Student Name:</strong> {receiptTarget.student_name}</div>
                <div className="text-right"><strong>Class:</strong> {receiptTarget.class_name} ({receiptTarget.section || 'A'})</div>
                <div><strong>Father&apos;s Name:</strong> {receiptTarget.parent_name || '—'}</div>
                <div className="text-right"><strong>Admission No.:</strong> {receiptTarget.admission_no || '—'}</div>
              </div>

              <table className="w-full text-xs border border-black border-collapse">
                <thead>
                  <tr className="border-b border-black bg-slate-50">
                    <th className="p-2 text-left">Fee Particulars</th>
                    <th className="p-2 text-right">Total Fee</th>
                    <th className="p-2 text-right">Paid Amount</th>
                    <th className="p-2 text-right">Balance Due</th>
                  </tr>
                </thead>
                <tbody>
                  <tr>
                    <td className="p-2">{receiptTarget.term_name}</td>
                    <td className="p-2 text-right">{inrExact(receiptTarget.amount_due)}</td>
                    <td className="p-2 text-right font-bold">{inrExact(receiptTarget.amount_paid)}</td>
                    <td className="p-2 text-right">{inrExact(receiptTarget.balance)}</td>
                  </tr>
                </tbody>
              </table>

              <div className="flex items-end justify-between pt-6 text-xs">
                <div>
                  <p><strong>Payment Mode:</strong> {receiptTarget.payment_mode || 'Cash'}</p>
                  <p className="mt-0.5"><strong>Status:</strong> {(receiptTarget.status || '').toUpperCase()}</p>
                </div>
                <div className="w-44 text-center">
                  <div className="border-t border-black pt-1">Authorized Signature</div>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
