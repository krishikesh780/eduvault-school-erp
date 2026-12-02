import React, { useEffect, useState } from 'react';
import {
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  ClipboardList,
  Clock,
  Database,
  Download,
  Eye,
  FileText,
  IndianRupee,
  Inbox,
  Pencil,
  Phone,
  Plus,
  Printer,
  Search,
  Trash2,
  Wallet,
  X,
} from 'lucide-react';
import { toast } from 'sonner';
import { apiFetch, getToken, resolveMediaUrl } from '../api/client';
import OfficialAdmissionForm from '../components/OfficialAdmissionForm';
import WebsiteInquiriesPanel from '../components/WebsiteInquiriesPanel';

const STATUS_META = {
  new: { label: 'New', cls: 'bg-amber-50 text-amber-800 border-amber-200' },
  reviewed: { label: 'Reviewed', cls: 'bg-blue-50 text-blue-700 border-blue-200' },
  test_scheduled: { label: 'Test / Interview', cls: 'bg-purple-50 text-purple-700 border-purple-200' },
  approved: { label: 'Approved', cls: 'bg-teal-50 text-teal-700 border-teal-200' },
  enrolled: { label: 'Enrolled', cls: 'bg-emerald-50 text-emerald-700 border-emerald-200' },
  rejected: { label: 'Declined', cls: 'bg-rose-50 text-rose-700 border-rose-200' },
};

function fmtCurrency(n) {
  return `₹${Number(n || 0).toLocaleString('en-IN')}`;
}

export default function AdmissionsPage() {
  const [view, setView] = useState('database'); // 'database' | 'entry' | 'print' | 'inquiries'
  const [selectedApp, setSelectedApp] = useState(null);
  const [formKey, setFormKey] = useState(0);

  // Database state
  const [data, setData] = useState({
    summary: {},
    classes: [],
    items: [],
    pagination: { page: 1, page_size: 20, total: 0, total_pages: 1 },
  });
  const [loading, setLoading] = useState(true);
  const [q, setQ] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const [classFilter, setClassFilter] = useState('all');
  const [sourceFilter, setSourceFilter] = useState('all');
  const [page, setPage] = useState(1);

  // Selection, Drawer & Delete Modal
  const [selectedIds, setSelectedIds] = useState([]);
  const [inspectApp, setInspectApp] = useState(null);
  const [deleteTarget, setDeleteTarget] = useState(null); // { ids: [], label, hasEnrolled }
  const [cascadeStudent, setCascadeStudent] = useState(false);
  const [deleting, setDeleting] = useState(false);

  useEffect(() => {
    const t = setTimeout(() => loadAdmissions(), 120);
    return () => clearTimeout(t);
  }, [q, statusFilter, classFilter, sourceFilter, page]);

  async function loadAdmissions() {
    setLoading(true);
    try {
      const params = new URLSearchParams({ page: String(page), page_size: '20' });
      if (q.trim()) params.set('q', q.trim());
      if (statusFilter !== 'all') params.set('status', statusFilter);
      if (classFilter !== 'all') params.set('class_name', classFilter);
      if (sourceFilter !== 'all') params.set('source', sourceFilter);
      const res = await apiFetch(`/admissions?${params.toString()}`);
      setData(res);
      setSelectedIds([]);
    } catch {
      toast.error('Failed to load admission database');
    } finally {
      setLoading(false);
    }
  }

  async function handleStatusChange(appId, status) {
    try {
      await apiFetch(`/admissions/${appId}`, {
        method: 'PUT',
        body: JSON.stringify({ status }),
      });
      toast.success('Status updated');
      loadAdmissions();
    } catch (err) {
      toast.error(err.message);
    }
  }

  async function handleExportCsv() {
    try {
      const token = getToken();
      const resp = await fetch('/api/v1/admissions/export/csv', {
        headers: token ? { Authorization: `Bearer ${token}` } : {},
      });
      if (!resp.ok) throw new Error('Export failed');
      const blob = await resp.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = 'admissions-database.csv';
      a.click();
      URL.revokeObjectURL(url);
      toast.success('Admission database exported (CSV)');
    } catch (err) {
      toast.error(err.message || 'CSV export failed');
    }
  }

  function requestSingleDelete(app) {
    setCascadeStudent(false);
    setDeleteTarget({
      ids: [app.id],
      label: app.student_name || `Record #${app.id}`,
      hasEnrolled: Boolean(app.enrolled_student_id),
    });
  }

  function requestBulkDelete() {
    if (!selectedIds.length) return;
    const picked = data.items.filter((x) => selectedIds.includes(x.id));
    setCascadeStudent(false);
    setDeleteTarget({
      ids: selectedIds,
      label: `${selectedIds.length} selected admission record(s)`,
      hasEnrolled: picked.some((x) => Boolean(x.enrolled_student_id)),
    });
  }

  async function confirmDelete() {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      if (deleteTarget.ids.length === 1) {
        await apiFetch(
          `/admissions/${deleteTarget.ids[0]}?delete_student=${cascadeStudent ? 'true' : 'false'}`,
          { method: 'DELETE' },
        );
      } else {
        await apiFetch('/admissions/bulk-delete', {
          method: 'POST',
          body: JSON.stringify({ ids: deleteTarget.ids, delete_students: cascadeStudent }),
        });
      }
      toast.success(`Deleted ${deleteTarget.label}`);
      if (inspectApp && deleteTarget.ids.includes(inspectApp.id)) setInspectApp(null);
      if (selectedApp && deleteTarget.ids.includes(selectedApp.id)) {
        setSelectedApp(null);
        setView('database');
      }
      setDeleteTarget(null);
      loadAdmissions();
    } catch (err) {
      toast.error(err.message || 'Delete failed');
    } finally {
      setDeleting(false);
    }
  }

  function openNewEntry() {
    setSelectedApp(null);
    setFormKey((k) => k + 1);
    setView('entry');
  }

  function openEditRecord(app) {
    setInspectApp(null);
    setSelectedApp(app);
    setFormKey((k) => k + 1);
    setView('entry');
  }

  function openPrintRecord(app) {
    setInspectApp(null);
    setSelectedApp(app);
    setFormKey((k) => k + 1);
    setView('print');
  }

  function toggleRow(id) {
    setSelectedIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  }

  function toggleAll() {
    if (selectedIds.length === data.items.length && data.items.length > 0) {
      setSelectedIds([]);
    } else {
      setSelectedIds(data.items.map((x) => x.id));
    }
  }

  const s = data.summary || {};
  const pg = data.pagination || { page: 1, page_size: 20, total: 0, total_pages: 1 };

  return (
    <div className="p-5 sm:p-6 max-w-[1280px] mx-auto space-y-5">
      {/* WORKSPACE HEADER */}
      <div className="no-print flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-bold tracking-tight text-slate-900">Admission Management</h1>
          <p className="text-xs text-slate-500 mt-0.5">
            Online &amp; offline admissions database · Entry form, instalment fee sync, A4 print &amp; full CRUD
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="bg-white rounded-xl border border-slate-200 p-1 inline-flex items-center gap-1">
            <button
              type="button"
              onClick={() => setView('database')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors ${
                view === 'database' ? 'bg-brand-600 text-white' : 'text-slate-600 hover:bg-slate-100'
              }`}
            >
              <Database className="w-3.5 h-3.5" />
              Admission List
            </button>
            <button
              type="button"
              onClick={openNewEntry}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors ${
                view === 'entry' ? 'bg-brand-600 text-white' : 'text-slate-600 hover:bg-slate-100'
              }`}
            >
              <FileText className="w-3.5 h-3.5" />
              Entry Form
            </button>
            <button
              type="button"
              onClick={() => setView('inquiries')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors ${
                view === 'inquiries' ? 'bg-brand-600 text-white' : 'text-slate-600 hover:bg-slate-100'
              }`}
            >
              <Inbox className="w-3.5 h-3.5" />
              Website Inquiries
            </button>
            <button
              type="button"
              onClick={() => {
                if (view === 'database' && !selectedApp && data.items[0]) {
                  setSelectedApp(data.items[0]);
                  setFormKey((k) => k + 1);
                }
                setView('print');
              }}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors ${
                view === 'print' ? 'bg-brand-600 text-white' : 'text-slate-600 hover:bg-slate-100'
              }`}
            >
              <Printer className="w-3.5 h-3.5" />
              Print Details
            </button>
          </div>

          {view === 'database' && (
            <>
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
                onClick={openNewEntry}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-brand-600 text-white text-xs font-semibold hover:bg-brand-700 shadow-xs"
              >
                <Plus className="w-4 h-4" />
                New Admission
              </button>
            </>
          )}
        </div>
      </div>

      {/* VIEW 2 & 3: ENTRY FORM OR OFFICIAL PRINT DETAILS */}
      {(view === 'entry' || view === 'print') && (
        <OfficialAdmissionForm
          key={formKey}
          initialApplication={selectedApp}
          initialMode={view === 'print' ? 'print' : 'entry'}
          onModeChange={(next) => setView(next === 'print' ? 'print' : 'entry')}
          onSaved={(res) => {
            if (res?.admission) setSelectedApp(res.admission);
            loadAdmissions();
          }}
          onDeleteRequest={(app) => requestSingleDelete(app)}
          onCancel={() => setView('database')}
        />
      )}

      {/* VIEW 4: WEBSITE ENQUIRY INBOX (LEADS FROM EVERY PUBLIC THEME) */}
      {view === 'inquiries' && <WebsiteInquiriesPanel />}

      {/* VIEW 1: ADMISSION LIST DATABASE (CRUD DATA GRID) */}
      {view === 'database' && (
        <>
          {/* KPI METRIC STRIP */}
          <div className="grid grid-cols-2 lg:grid-cols-5 gap-3.5">
            {[
              { label: 'Total Admissions', val: s.total || 0, icon: ClipboardList, tone: 'bg-slate-100 text-slate-700' },
              { label: 'Enrolled', val: s.enrolled || 0, icon: CheckCircle2, tone: 'bg-emerald-50 text-emerald-700' },
              { label: 'Pending / Review', val: (s.new || 0) + (s.in_review || 0), icon: Clock, tone: 'bg-amber-50 text-amber-700' },
              { label: 'Total Fee Billed', val: fmtCurrency(s.total_fee_billed), icon: IndianRupee, tone: 'bg-blue-50 text-blue-700' },
              { label: 'Collected / Due', val: fmtCurrency(s.total_fee_collected), sub: `Due ${fmtCurrency(s.total_fee_due)}`, icon: Wallet, tone: 'bg-teal-50 text-teal-700' },
            ].map((k) => {
              const Icon = k.icon;
              return (
                <div key={k.label} className="bg-white rounded-2xl border border-slate-200/90 p-4 flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="text-[11px] text-slate-500 font-semibold uppercase tracking-wide truncate">{k.label}</p>
                    <p className="text-xl font-bold text-slate-900 mt-1 truncate">{k.val}</p>
                    {k.sub && <p className="text-[11px] text-rose-600 font-medium mt-0.5">{k.sub}</p>}
                  </div>
                  <div className={`w-8 h-8 rounded-xl shrink-0 flex items-center justify-center ${k.tone}`}>
                    <Icon className="w-4 h-4" />
                  </div>
                </div>
              );
            })}
          </div>

          {/* DATABASE TABLE CARD */}
          <div className="bg-white rounded-2xl border border-slate-200/90 overflow-hidden shadow-xs">
            {/* Filters & Bulk Bar */}
            <div className="p-4 border-b border-slate-100 flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-1.5">
                {[
                  ['all', 'All'],
                  ['new', 'New'],
                  ['approved', 'Approved'],
                  ['enrolled', 'Enrolled'],
                ].map(([id, label]) => (
                  <button
                    key={id}
                    type="button"
                    onClick={() => { setStatusFilter(id); setPage(1); }}
                    className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors ${
                      statusFilter === id ? 'bg-brand-600 text-white' : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                    }`}
                  >
                    {label}
                  </button>
                ))}

                <select
                  value={classFilter}
                  onChange={(e) => { setClassFilter(e.target.value); setPage(1); }}
                  className="px-2.5 py-1.5 text-xs font-semibold border border-slate-200 rounded-lg bg-white text-slate-700"
                >
                  <option value="all">All Classes</option>
                  {(data.classes || []).map((c) => <option key={c} value={c}>{c}</option>)}
                </select>

                <select
                  value={sourceFilter}
                  onChange={(e) => { setSourceFilter(e.target.value); setPage(1); }}
                  className="px-2.5 py-1.5 text-xs font-semibold border border-slate-200 rounded-lg bg-white text-slate-700"
                >
                  <option value="all">Online + Offline</option>
                  <option value="online">Online Website</option>
                  <option value="offline">Offline Desk</option>
                </select>
              </div>

              <div className="flex items-center gap-2 w-full sm:w-auto">
                {selectedIds.length > 0 && (
                  <button
                    type="button"
                    onClick={requestBulkDelete}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-xs font-semibold shrink-0"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    Delete ({selectedIds.length})
                  </button>
                )}

                <div className="relative flex-1 sm:w-64">
                  <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={q}
                    onChange={(e) => { setQ(e.target.value); setPage(1); }}
                    placeholder="Search Reg#, student, parent, mobile..."
                    className="w-full pl-8 pr-3 py-1.5 text-xs border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-brand-500/20 focus:border-brand-600"
                  />
                </div>
              </div>
            </div>

            {/* Table */}
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="bg-slate-50/90 text-[11px] uppercase tracking-wider text-slate-500 border-b border-slate-200">
                    <th className="pl-4 pr-2 py-3 w-8">
                      <input
                        type="checkbox"
                        checked={data.items.length > 0 && selectedIds.length === data.items.length}
                        onChange={toggleAll}
                        className="rounded border-slate-300"
                      />
                    </th>
                    <th className="px-3 py-3 font-semibold">Student &amp; Reg No.</th>
                    <th className="px-3 py-3 font-semibold">Class &amp; Source</th>
                    <th className="px-3 py-3 font-semibold">Parent Contact</th>
                    <th className="px-3 py-3 font-semibold">Fee &amp; Instalment Ledger</th>
                    <th className="px-3 py-3 font-semibold">Status</th>
                    <th className="px-4 py-3 font-semibold text-right">CRUD Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-sm">
                  {loading ? (
                    <tr><td colSpan={7} className="px-4 py-10 text-center text-xs text-slate-500">Loading admission records...</td></tr>
                  ) : data.items.length === 0 ? (
                    <tr>
                      <td colSpan={7} className="px-4 py-12 text-center">
                        <p className="text-sm font-semibold text-slate-700">No admission records found</p>
                        <p className="text-xs text-slate-500 mt-1">Create an offline entry or accept online admissions from your school website.</p>
                        <button
                          type="button"
                          onClick={openNewEntry}
                          className="mt-3 inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-brand-600 text-white text-xs font-semibold hover:bg-brand-700"
                        >
                          <Plus className="w-3.5 h-3.5" /> Add First Admission
                        </button>
                      </td>
                    </tr>
                  ) : (
                    data.items.map((a) => {
                      const st = STATUS_META[a.status] || STATUS_META.new;
                      const pct = a.total_fee > 0 ? Math.min(100, Math.round((a.total_paid / a.total_fee) * 100)) : 0;
                      return (
                        <tr key={a.id} className={`hover:bg-slate-50/70 transition-colors ${selectedIds.includes(a.id) ? 'bg-brand-50/30' : ''}`}>
                          <td className="pl-4 pr-2 py-3.5 align-middle">
                            <input
                              type="checkbox"
                              checked={selectedIds.includes(a.id)}
                              onChange={() => toggleRow(a.id)}
                              className="rounded border-slate-300"
                            />
                          </td>
                          <td className="px-3 py-3.5 align-middle">
                            <div className="flex items-center gap-2.5">
                              {a.photo_url ? (
                                <img
                                  src={resolveMediaUrl(a.photo_url)}
                                  alt={a.student_name}
                                  className="w-9 h-9 rounded-lg object-cover object-top border border-slate-200 shrink-0"
                                />
                              ) : (
                                <div className="w-9 h-9 rounded-lg bg-brand-50 text-brand-700 font-bold text-xs flex items-center justify-center shrink-0">
                                  {(a.student_name || 'S').slice(0, 2).toUpperCase()}
                                </div>
                              )}
                              <div className="min-w-0">
                                <button
                                  type="button"
                                  onClick={() => setInspectApp(a)}
                                  className="font-semibold text-slate-900 hover:text-brand-700 text-left truncate block max-w-[190px]"
                                >
                                  {a.student_name}
                                </button>
                                <p className="text-[11px] font-mono text-slate-500">
                                  {a.registration_no ? `Reg #${a.registration_no}` : a.application_no} · {a.gender}
                                </p>
                              </div>
                            </div>
                          </td>
                          <td className="px-3 py-3.5 align-middle">
                            <p className="text-xs font-bold text-slate-800">
                              {a.applying_class}{a.section ? ` (${a.section})` : ''}
                            </p>
                            <span className={`inline-block mt-1 text-[10px] font-semibold px-2 py-0.5 rounded-full ${
                              a.source === 'school_website'
                                ? 'bg-indigo-50 text-indigo-700'
                                : 'bg-slate-100 text-slate-600'
                            }`}>
                              {a.source === 'school_website' ? 'Online Website' : 'Offline Desk'}
                            </span>
                          </td>
                          <td className="px-3 py-3.5 align-middle">
                            <p className="text-xs font-semibold text-slate-800">{a.parent_name}</p>
                            <p className="text-[11px] text-slate-500 flex items-center gap-1 mt-0.5">
                              <Phone className="w-3 h-3" /> {a.phone}
                            </p>
                          </td>
                          <td className="px-3 py-3.5 align-middle">
                            {a.total_fee > 0 ? (
                              <div className="w-36">
                                <div className="flex justify-between text-[11px] font-semibold">
                                  <span className="text-slate-900">{fmtCurrency(a.total_fee)}</span>
                                  <span className={a.total_due === 0 ? 'text-emerald-700' : 'text-rose-600'}>
                                    {a.total_due === 0 ? 'Paid' : `Due ${fmtCurrency(a.total_due)}`}
                                  </span>
                                </div>
                                <div className="w-full h-1.5 bg-slate-100 rounded-full mt-1 overflow-hidden">
                                  <div className="h-full bg-emerald-500 rounded-full" style={{ width: `${pct}%` }} />
                                </div>
                              </div>
                            ) : (
                              <span className="text-[11px] text-slate-400">Fee not configured</span>
                            )}
                          </td>
                          <td className="px-3 py-3.5 align-middle">
                            <select
                              value={a.status}
                              onChange={(e) => handleStatusChange(a.id, e.target.value)}
                              className={`text-[11px] font-semibold px-2.5 py-1 rounded-lg border focus:outline-none ${st.cls}`}
                            >
                              {Object.entries(STATUS_META).map(([k, v]) => (
                                <option key={k} value={k}>{v.label}</option>
                              ))}
                            </select>
                          </td>
                          <td className="px-4 py-3.5 align-middle text-right">
                            <div className="inline-flex items-center gap-1">
                              <button
                                type="button"
                                onClick={() => setInspectApp(a)}
                                title="View Details"
                                className="p-1.5 rounded-lg text-slate-500 hover:text-slate-900 hover:bg-slate-100"
                              >
                                <Eye className="w-4 h-4" />
                              </button>
                              <button
                                type="button"
                                onClick={() => openEditRecord(a)}
                                title="Edit / Update"
                                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white text-slate-700 hover:bg-slate-50 text-xs font-semibold"
                              >
                                <Pencil className="w-3.5 h-3.5" />
                                Edit
                              </button>
                              <button
                                type="button"
                                onClick={() => openPrintRecord(a)}
                                title="Print Official Form"
                                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-slate-900 text-white hover:bg-slate-800 text-xs font-semibold"
                              >
                                <Printer className="w-3.5 h-3.5" />
                                Print
                              </button>
                              <button
                                type="button"
                                onClick={() => requestSingleDelete(a)}
                                title="Delete Record"
                                className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50"
                              >
                                <Trash2 className="w-4 h-4" />
                              </button>
                            </div>
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>

            {/* Pagination Footer */}
            {pg.total > 0 && (
              <div className="px-4 py-3 border-t border-slate-100 flex items-center justify-between text-xs text-slate-500">
                <span>
                  Showing <strong className="text-slate-800">{(pg.page - 1) * pg.page_size + 1}</strong>–
                  <strong className="text-slate-800">{Math.min(pg.page * pg.page_size, pg.total)}</strong> of{' '}
                  <strong className="text-slate-800">{pg.total}</strong> records
                </span>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    disabled={pg.page <= 1}
                    onClick={() => setPage((p) => Math.max(1, p - 1))}
                    className="p-1.5 rounded-lg border border-slate-200 disabled:opacity-40 hover:bg-slate-50"
                  >
                    <ChevronLeft className="w-4 h-4" />
                  </button>
                  <span className="px-2 font-semibold text-slate-700">
                    {pg.page} / {pg.total_pages}
                  </span>
                  <button
                    type="button"
                    disabled={pg.page >= pg.total_pages}
                    onClick={() => setPage((p) => Math.min(pg.total_pages, p + 1))}
                    className="p-1.5 rounded-lg border border-slate-200 disabled:opacity-40 hover:bg-slate-50"
                  >
                    <ChevronRight className="w-4 h-4" />
                  </button>
                </div>
              </div>
            )}
          </div>
        </>
      )}

      {/* RIGHT SLIDE-OVER RECORD INSPECTOR (READ DETAILS) */}
      {inspectApp && (
        <div className="no-print fixed inset-0 z-50 flex justify-end bg-slate-900/40 backdrop-blur-[1px]">
          <div className="w-full max-w-md bg-white h-full shadow-2xl border-l border-slate-200 flex flex-col">
            <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between">
              <div>
                <h2 className="text-sm font-bold text-slate-900">Admission Record Details</h2>
                <p className="text-[11px] font-mono text-slate-500">
                  {inspectApp.registration_no ? `Reg #${inspectApp.registration_no}` : inspectApp.application_no}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setInspectApp(null)}
                className="p-1.5 rounded-lg text-slate-400 hover:bg-slate-100 hover:text-slate-700"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-5 space-y-5 text-xs">
              {/* Student Hero */}
              <div className="flex items-start gap-3.5">
                {inspectApp.photo_url ? (
                  <img
                    src={resolveMediaUrl(inspectApp.photo_url)}
                    alt={inspectApp.student_name}
                    className="w-16 h-20 rounded-xl object-cover object-top border border-slate-200 shrink-0"
                  />
                ) : (
                  <div className="w-16 h-20 rounded-xl bg-brand-50 text-brand-700 font-bold text-lg flex items-center justify-center shrink-0">
                    {(inspectApp.student_name || 'S').slice(0, 2).toUpperCase()}
                  </div>
                )}
                <div className="space-y-1">
                  <p className="text-base font-bold text-slate-900">{inspectApp.student_name}</p>
                  <p className="text-slate-600 font-medium">
                    {inspectApp.applying_class} ({inspectApp.section || 'A'}) · {inspectApp.gender}
                  </p>
                  <span className={`inline-block px-2 py-0.5 rounded-full text-[10px] font-semibold border ${(STATUS_META[inspectApp.status] || STATUS_META.new).cls}`}>
                    {(STATUS_META[inspectApp.status] || STATUS_META.new).label}
                  </span>
                </div>
              </div>

              {/* Student & Parent Info */}
              <div className="rounded-xl border border-slate-200 divide-y divide-slate-100">
                {[
                  ['D.O.B', inspectApp.dob || '—'],
                  ['Aadhar No.', inspectApp.aadhar_no || '—'],
                  ["Father's Name", inspectApp.parent_name || '—'],
                  ["Mother's Name", inspectApp.mother_name || '—'],
                  ['Occupation', inspectApp.father_occupation || '—'],
                  ['Mobile No.', inspectApp.phone || '—'],
                  ['Address', inspectApp.address || '—'],
                ].map(([k, v]) => (
                  <div key={k} className="px-3.5 py-2 flex justify-between gap-4">
                    <span className="text-slate-500 shrink-0">{k}</span>
                    <span className="font-semibold text-slate-900 text-right">{v}</span>
                  </div>
                ))}
              </div>

              {/* Instalment Ledger */}
              <div className="rounded-xl border border-slate-200 p-3.5 space-y-2">
                <div className="flex justify-between font-bold text-slate-900">
                  <span>Fee &amp; Instalment Breakdown</span>
                  <span>{fmtCurrency(inspectApp.total_fee)}</span>
                </div>
                {(inspectApp.form_data?.instalments || []).map((emi) => (
                  <div key={emi.duration} className="flex justify-between text-[11px] text-slate-600 border-t border-slate-100 pt-1.5">
                    <span>{emi.duration}</span>
                    <span className="font-semibold">
                      Paid {fmtCurrency(emi.paid)} / {fmtCurrency(emi.fee)}
                    </span>
                  </div>
                ))}
                <div className="border-t border-slate-200 pt-2 flex justify-between font-bold">
                  <span className="text-emerald-700">Paid: {fmtCurrency(inspectApp.total_paid)}</span>
                  <span className="text-rose-700">Due: {fmtCurrency(inspectApp.total_due)}</span>
                </div>
              </div>
            </div>

            <div className="p-4 border-t border-slate-100 flex items-center gap-2">
              <button
                type="button"
                onClick={() => openEditRecord(inspectApp)}
                className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl bg-brand-600 hover:bg-brand-700 text-white text-xs font-semibold"
              >
                <Pencil className="w-3.5 h-3.5" /> Edit Record
              </button>
              <button
                type="button"
                onClick={() => openPrintRecord(inspectApp)}
                className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold"
              >
                <Printer className="w-3.5 h-3.5" /> Print Form
              </button>
              <button
                type="button"
                onClick={() => requestSingleDelete(inspectApp)}
                className="p-2 rounded-xl border border-rose-200 text-rose-600 hover:bg-rose-50"
                title="Delete"
              >
                <Trash2 className="w-4 h-4" />
              </button>
            </div>
          </div>
        </div>
      )}

      {/* DELETE CONFIRMATION MODAL */}
      {deleteTarget && (
        <div className="no-print fixed inset-0 z-50 flex items-center justify-center bg-slate-900/45 p-4">
          <div className="w-full max-w-sm bg-white rounded-2xl border border-slate-200 shadow-2xl p-5 space-y-4">
            <div className="flex items-start gap-3">
              <div className="w-9 h-9 rounded-xl bg-rose-50 text-rose-600 flex items-center justify-center shrink-0">
                <Trash2 className="w-4 h-4" />
              </div>
              <div>
                <h3 className="text-sm font-bold text-slate-900">Delete Admission Record?</h3>
                <p className="text-xs text-slate-600 mt-1">
                  This will permanently remove <strong>{deleteTarget.label}</strong> from the admission database.
                </p>
              </div>
            </div>

            {deleteTarget.hasEnrolled && (
              <label className="flex items-start gap-2.5 p-3 rounded-xl bg-rose-50/70 border border-rose-200 text-xs text-rose-900 cursor-pointer">
                <input
                  type="checkbox"
                  checked={cascadeStudent}
                  onChange={(e) => setCascadeStudent(e.target.checked)}
                  className="mt-0.5 rounded border-rose-300"
                />
                <span>Also remove linked enrolled Student profile &amp; instalment fee entries from Student Directory and Fee Register.</span>
              </label>
            )}

            <div className="flex items-center justify-end gap-2 pt-1">
              <button
                type="button"
                disabled={deleting}
                onClick={() => setDeleteTarget(null)}
                className="px-3.5 py-2 rounded-xl border border-slate-200 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={deleting}
                onClick={confirmDelete}
                className="px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-semibold disabled:opacity-50"
              >
                {deleting ? 'Deleting...' : 'Confirm Delete'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
