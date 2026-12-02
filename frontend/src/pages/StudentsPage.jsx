import React, { useEffect, useRef, useState } from 'react';
import {
  Bell,
  CalendarDays,
  CheckCircle2,
  Download,
  Edit3,
  FileText,
  ImagePlus,
  Paperclip,
  Pin,
  Plus,
  Search,
  Trash2,
  Users,
  X,
} from 'lucide-react';
import { toast } from 'sonner';
import { apiFetch, downloadStudentsCsv, resolveMediaUrl } from '../api/client';

const FEE_BADGE = {
  paid: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  partial: 'bg-amber-50 text-amber-800 border-amber-200',
  pending: 'bg-rose-50 text-rose-700 border-rose-200',
};

export default function StudentsPage() {
  const [tab, setTab] = useState('students'); // 'students' | 'notices'
  const [data, setData] = useState({ summary: {}, items: [], pagination: { page: 1, total_pages: 1, total: 0 } });
  const [notices, setNotices] = useState([]);
  const [loading, setLoading] = useState(true);
  const [q, setQ] = useState('');
  const [feeFilter, setFeeFilter] = useState('all');
  const [page, setPage] = useState(1);

  const [modal, setModal] = useState(null); // null | student form
  const EMPTY_NOTICE = {
    title: '', category: 'Exam', body: '', is_public: true,
    event_date: '', image_url: '', attachment_url: '', attachment_name: '', is_pinned: false,
  };
  const [noticeForm, setNoticeForm] = useState(EMPTY_NOTICE);
  const [editingNotice, setEditingNotice] = useState(null);
  const [noticeBusy, setNoticeBusy] = useState('');
  const noticeImageRef = useRef(null);
  const noticeFileRef = useRef(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    const t = setTimeout(() => loadStudents(), 120);
    return () => clearTimeout(t);
  }, [q, feeFilter, page]);

  useEffect(() => {
    loadNotices();
  }, []);

  async function loadStudents() {
    setLoading(true);
    try {
      const params = new URLSearchParams({ page: String(page), page_size: '10' });
      if (q.trim()) params.set('q', q.trim());
      if (feeFilter !== 'all') params.set('fee_status', feeFilter);
      const res = await apiFetch(`/students?${params.toString()}`);
      setData(res);
    } catch {
      toast.error('Failed to load students');
    } finally {
      setLoading(false);
    }
  }

  async function loadNotices() {
    try {
      const res = await apiFetch('/notices');
      setNotices(res.items || []);
    } catch {}
  }

  async function handleSaveStudent(e) {
    e.preventDefault();
    setSaving(true);
    try {
      if (modal.id) {
        await apiFetch(`/students/${modal.id}`, { method: 'PUT', body: JSON.stringify(modal) });
        toast.success('Student record updated');
      } else {
        await apiFetch('/students', { method: 'POST', body: JSON.stringify(modal) });
        toast.success('Student added');
      }
      setModal(null);
      loadStudents();
    } catch (err) {
      toast.error(err.message);
    } finally {
      setSaving(false);
    }
  }

  async function handleDeleteStudent(id) {
    if (!window.confirm('Remove this student record?')) return;
    try {
      await apiFetch(`/students/${id}`, { method: 'DELETE' });
      toast.success('Student removed');
      loadStudents();
    } catch (err) {
      toast.error(err.message);
    }
  }

  async function handleAddNotice(e) {
    e.preventDefault();
    if (!noticeForm.title.trim()) return;
    setSaving(true);
    try {
      if (editingNotice) {
        await apiFetch(`/notices/${editingNotice}`, { method: 'PUT', body: JSON.stringify(noticeForm) });
        toast.success('Notice updated on the live website');
      } else {
        await apiFetch('/notices', { method: 'POST', body: JSON.stringify(noticeForm) });
        toast.success('Notice published (auto-synced to live school website!)');
      }
      setNoticeForm(EMPTY_NOTICE);
      setEditingNotice(null);
      loadNotices();
    } catch (err) {
      toast.error(err.message);
    } finally {
      setSaving(false);
    }
  }

  async function uploadNoticeFile(file, kind) {
    if (!file) return;
    setNoticeBusy(kind);
    try {
      const fd = new FormData();
      fd.append('file', file);
      const res = await apiFetch(
        kind === 'image' ? '/media/website-image' : '/media/notice-attachment',
        { method: 'POST', body: fd },
      );
      if (kind === 'image') {
        setNoticeForm((f) => ({ ...f, image_url: res.url }));
      } else {
        setNoticeForm((f) => ({ ...f, attachment_url: res.url, attachment_name: res.name || file.name }));
      }
      toast.success(kind === 'image' ? 'Image attached' : 'File attached');
    } catch (err) {
      toast.error(err.message || 'Upload failed');
    } finally {
      setNoticeBusy('');
      if (kind === 'image' && noticeImageRef.current) noticeImageRef.current.value = '';
      if (kind === 'file' && noticeFileRef.current) noticeFileRef.current.value = '';
    }
  }

  function startEditNotice(n) {
    setEditingNotice(n.id);
    setNoticeForm({
      title: n.title || '',
      category: n.category || 'General',
      body: n.body || '',
      is_public: n.is_public !== false,
      event_date: n.event_date || '',
      image_url: n.image_url || '',
      attachment_url: n.attachment_url || '',
      attachment_name: n.attachment_name || '',
      is_pinned: Boolean(n.is_pinned),
    });
    if (typeof window !== 'undefined') window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  async function handleDeleteNotice(id) {
    try {
      await apiFetch(`/notices/${id}`, { method: 'DELETE' });
      toast.success('Notice deleted');
      loadNotices();
    } catch (err) {
      toast.error(err.message);
    }
  }

  const s = data.summary || {};

  return (
    <div className="p-6 max-w-7xl mx-auto space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">Students &amp; Live Notice Board</h1>
          <p className="text-sm text-slate-500 mt-0.5">
            Manage enrolled students, fee status, and circulars synced directly to your school website.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            onClick={() => downloadStudentsCsv().catch((e) => toast.error(e.message))}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-slate-200 bg-white text-xs font-semibold text-slate-700 hover:bg-slate-50"
          >
            <Download className="w-3.5 h-3.5" />
            Export CSV
          </button>
          <button
            onClick={() =>
              setModal({
                student_name: '', class_name: 'Class I', section: 'A', roll_no: '',
                parent_name: '', phone: '', fee_status: 'paid', attendance_pct: 95,
              })
            }
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-brand-600 text-white text-xs font-semibold hover:bg-brand-700 shadow-sm"
          >
            <Plus className="w-4 h-4" />
            Add Student
          </button>
        </div>
      </div>

      {/* KPIs */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        {[
          { label: 'Enrolled Students', val: s.total_students || 0, icon: Users },
          { label: 'Active Classes', val: s.classes_count || 0, icon: CheckCircle2 },
          { label: 'Fees Pending / Partial', val: s.fee_pending || 0, icon: Bell },
          { label: 'Avg Attendance', val: `${s.avg_attendance || 0}%`, icon: CheckCircle2 },
        ].map((k) => {
          const Icon = k.icon;
          return (
            <div key={k.label} className="bg-white rounded-xl border border-slate-200 p-4 flex items-center justify-between shadow-sm">
              <div>
                <p className="text-xs text-slate-500 font-medium">{k.label}</p>
                <p className="text-2xl font-bold text-slate-900 mt-0.5">{k.val}</p>
              </div>
              <div className="w-9 h-9 rounded-xl bg-brand-50 text-brand-700 flex items-center justify-center">
                <Icon className="w-4 h-4" />
              </div>
            </div>
          );
        })}
      </div>

      {/* Switch Tabs */}
      <div className="bg-white rounded-xl border border-slate-200 p-1 inline-flex gap-1">
        <button
          onClick={() => setTab('students')}
          className={`px-4 py-2 rounded-lg text-xs font-semibold ${tab === 'students' ? 'bg-brand-600 text-white' : 'text-slate-600 hover:bg-slate-100'}`}
        >
          Student Directory ({s.total_students || 0})
        </button>
        <button
          onClick={() => setTab('notices')}
          className={`px-4 py-2 rounded-lg text-xs font-semibold ${tab === 'notices' ? 'bg-brand-600 text-white' : 'text-slate-600 hover:bg-slate-100'}`}
        >
          Live Website Notices ({notices.length})
        </button>
      </div>

      {tab === 'students' ? (
        <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
          <div className="p-4 border-b border-slate-100 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-1.5">
              {[['all', 'All Fees'], ['paid', 'Paid'], ['partial', 'Partial'], ['pending', 'Pending']].map(([id, label]) => (
                <button
                  key={id}
                  onClick={() => { setFeeFilter(id); setPage(1); }}
                  className={`px-3 py-1.5 rounded-lg text-xs font-semibold ${
                    feeFilter === id ? 'bg-brand-600 text-white' : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
            <div className="relative w-full sm:w-72">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={q}
                onChange={(e) => { setQ(e.target.value); setPage(1); }}
                placeholder="Search student, admission no, class..."
                className="w-full pl-9 pr-3 py-2 text-xs border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-brand-500"
              />
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-slate-50 text-[11px] uppercase tracking-wider text-slate-500 border-b border-slate-200">
                  <th className="px-4 py-3 font-semibold">Student</th>
                  <th className="px-4 py-3 font-semibold">Class / Roll</th>
                  <th className="px-4 py-3 font-semibold">Parent &amp; Phone</th>
                  <th className="px-4 py-3 font-semibold">Fee Status</th>
                  <th className="px-4 py-3 font-semibold">Attendance</th>
                  <th className="px-4 py-3 font-semibold text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-sm">
                {loading ? (
                  <tr><td colSpan={6} className="px-4 py-8 text-center text-xs text-slate-500">Loading students...</td></tr>
                ) : data.items.length === 0 ? (
                  <tr><td colSpan={6} className="px-4 py-8 text-center text-xs text-slate-500">No students found.</td></tr>
                ) : (
                  data.items.map((st) => (
                    <tr key={st.id} className="hover:bg-slate-50/70">
                      <td className="px-4 py-3">
                        <p className="font-semibold text-slate-900">{st.student_name}</p>
                        <p className="text-[11px] font-mono text-slate-500">{st.admission_no}</p>
                      </td>
                      <td className="px-4 py-3 text-xs font-semibold text-slate-800">
                        {st.class_name} - {st.section}
                        {st.roll_no && <span className="text-slate-400 font-normal"> · Roll {st.roll_no}</span>}
                      </td>
                      <td className="px-4 py-3">
                        <p className="text-xs font-medium text-slate-800">{st.parent_name || '—'}</p>
                        <p className="text-[11px] text-slate-500">{st.phone || '—'}</p>
                      </td>
                      <td className="px-4 py-3">
                        <span className={`text-[11px] font-semibold px-2.5 py-0.5 rounded-full border capitalize ${FEE_BADGE[st.fee_status] || FEE_BADGE.paid}`}>
                          {st.fee_status}
                        </span>
                      </td>
                      <td className="px-4 py-3 text-xs font-bold text-slate-700">{st.attendance_pct}%</td>
                      <td className="px-4 py-3 text-right">
                        <div className="inline-flex items-center gap-1">
                          <button
                            onClick={() => setModal(st)}
                            className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100"
                            title="Edit"
                          >
                            <Edit3 className="w-4 h-4" />
                          </button>
                          <button
                            onClick={() => handleDeleteStudent(st.id)}
                            className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50"
                            title="Delete"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          <form onSubmit={handleAddNotice} className="lg:col-span-5 bg-white rounded-2xl border border-slate-200 p-5 space-y-3.5 shadow-sm h-fit">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-bold text-slate-900">
                {editingNotice ? 'Edit Notice' : 'Publish New Notice'}
              </h3>
              {editingNotice && (
                <button
                  type="button"
                  onClick={() => { setEditingNotice(null); setNoticeForm(EMPTY_NOTICE); }}
                  className="text-[11px] font-semibold text-slate-500 hover:text-slate-800"
                >
                  Cancel edit
                </button>
              )}
            </div>
            <p className="text-xs text-slate-500">
              Publishes instantly to your website <strong>Notices</strong> page (exam, result, activity &amp; circulars).
            </p>

            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1">Notice Title *</label>
              <input
                required
                value={noticeForm.title}
                onChange={(e) => setNoticeForm({ ...noticeForm, title: e.target.value })}
                placeholder="e.g. Half-Yearly Exam Date Sheet (Classes VI–X)"
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">Type</label>
                <select
                  value={noticeForm.category}
                  onChange={(e) => setNoticeForm({ ...noticeForm, category: e.target.value })}
                  className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
                >
                  <option>Exam</option>
                  <option>Result</option>
                  <option>Event</option>
                  <option>Holiday</option>
                  <option>Admission</option>
                  <option>Circular</option>
                  <option>General</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">Notice / Event Date</label>
                <input
                  type="date"
                  value={noticeForm.event_date ? noticeForm.event_date.slice(0, 10) : ''}
                  onChange={(e) => setNoticeForm({ ...noticeForm, event_date: e.target.value })}
                  className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1">Details</label>
              <textarea
                rows={4}
                value={noticeForm.body}
                onChange={(e) => setNoticeForm({ ...noticeForm, body: e.target.value })}
                placeholder="Exam schedule, syllabus, reporting time, result link, activity instructions…"
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {/* Image */}
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">Notice Image</label>
                {noticeForm.image_url ? (
                  <div className="relative rounded-lg overflow-hidden border border-slate-200">
                    <img src={resolveMediaUrl(noticeForm.image_url)} alt="Notice" className="w-full h-24 object-cover" />
                    <button
                      type="button"
                      onClick={() => setNoticeForm({ ...noticeForm, image_url: '' })}
                      className="absolute top-1 right-1 p-1 rounded-full bg-white/90 text-slate-600 hover:text-rose-600"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => noticeImageRef.current?.click()}
                    disabled={noticeBusy === 'image'}
                    className="w-full h-24 rounded-lg border-2 border-dashed border-slate-200 text-slate-500 text-[11px] font-semibold flex flex-col items-center justify-center gap-1 hover:border-brand-400 hover:text-brand-600"
                  >
                    <ImagePlus className="w-5 h-5" />
                    {noticeBusy === 'image' ? 'Uploading…' : 'Upload image'}
                  </button>
                )}
                <input
                  ref={noticeImageRef}
                  type="file"
                  accept="image/*"
                  className="hidden"
                  onChange={(e) => uploadNoticeFile(e.target.files?.[0], 'image')}
                />
              </div>

              {/* Attachment */}
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">PDF / File Attachment</label>
                {noticeForm.attachment_url ? (
                  <div className="relative rounded-lg border border-slate-200 p-2.5 pr-8 text-[11px] font-semibold text-slate-700">
                    <span className="flex items-center gap-1.5 truncate">
                      <FileText className="w-4 h-4 text-brand-600 shrink-0" />
                      <span className="truncate">{noticeForm.attachment_name || 'Attachment'}</span>
                    </span>
                    <button
                      type="button"
                      onClick={() => setNoticeForm({ ...noticeForm, attachment_url: '', attachment_name: '' })}
                      className="absolute top-2 right-2 text-slate-400 hover:text-rose-600"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => noticeFileRef.current?.click()}
                    disabled={noticeBusy === 'file'}
                    className="w-full h-24 rounded-lg border-2 border-dashed border-slate-200 text-slate-500 text-[11px] font-semibold flex flex-col items-center justify-center gap-1 hover:border-brand-400 hover:text-brand-600"
                  >
                    <Paperclip className="w-5 h-5" />
                    {noticeBusy === 'file' ? 'Uploading…' : 'Attach PDF / DOC'}
                  </button>
                )}
                <input
                  ref={noticeFileRef}
                  type="file"
                  accept=".pdf,.doc,.docx,.xls,.xlsx,.ppt,.pptx,.txt"
                  className="hidden"
                  onChange={(e) => uploadNoticeFile(e.target.files?.[0], 'file')}
                />
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-4 pt-1">
              <label className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-600">
                <input
                  type="checkbox"
                  checked={noticeForm.is_public}
                  onChange={(e) => setNoticeForm({ ...noticeForm, is_public: e.target.checked })}
                  className="rounded border-slate-300"
                />
                Show on website
              </label>
              <label className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-600">
                <input
                  type="checkbox"
                  checked={noticeForm.is_pinned}
                  onChange={(e) => setNoticeForm({ ...noticeForm, is_pinned: e.target.checked })}
                  className="rounded border-slate-300"
                />
                <Pin className="w-3.5 h-3.5" /> Pin to top
              </label>
            </div>

            <button
              type="submit"
              disabled={saving || Boolean(noticeBusy)}
              className="w-full py-2.5 rounded-xl bg-brand-600 text-white text-xs font-semibold hover:bg-brand-700 disabled:opacity-60"
            >
              {saving ? 'Saving…' : editingNotice ? 'Update Notice' : 'Publish Notice to Website'}
            </button>
          </form>

          <div className="lg:col-span-7 space-y-3">
            {notices.length === 0 ? (
              <div className="bg-white rounded-2xl border border-slate-200 p-8 text-center text-xs text-slate-500">
                No notices published yet.
              </div>
            ) : (
              notices.map((n) => (
                <div key={n.id} className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
                  <div className="p-4 flex items-start gap-3">
                    {n.image_url && (
                      <img src={resolveMediaUrl(n.image_url)} alt="" className="w-16 h-16 rounded-lg object-cover border border-slate-100 shrink-0" />
                    )}
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="text-[10px] font-bold uppercase px-2 py-0.5 rounded-full bg-brand-50 text-brand-700">
                          {n.category}
                        </span>
                        {n.is_pinned && (
                          <span className="text-[10px] font-bold uppercase px-2 py-0.5 rounded-full bg-amber-50 text-amber-700 inline-flex items-center gap-1">
                            <Pin className="w-3 h-3" /> Pinned
                          </span>
                        )}
                        {!n.is_public && (
                          <span className="text-[10px] font-bold uppercase px-2 py-0.5 rounded-full bg-slate-100 text-slate-500">
                            Hidden
                          </span>
                        )}
                        {(n.event_date || n.created_at) && (
                          <span className="text-[10px] font-semibold text-slate-500 inline-flex items-center gap-1">
                            <CalendarDays className="w-3 h-3" />
                            {new Date(n.event_date || n.created_at).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' })}
                          </span>
                        )}
                      </div>
                      <h4 className="text-sm font-bold text-slate-900 mt-1.5">{n.title}</h4>
                      {n.body && <p className="text-xs text-slate-600 mt-1 line-clamp-3">{n.body}</p>}
                      {n.attachment_url && (
                        <a
                          href={resolveMediaUrl(n.attachment_url)}
                          target="_blank"
                          rel="noreferrer"
                          className="mt-2 inline-flex items-center gap-1.5 text-[11px] font-semibold text-brand-700 hover:underline"
                        >
                          <FileText className="w-3.5 h-3.5" />
                          {n.attachment_name || 'View attachment'}
                        </a>
                      )}
                    </div>
                    <div className="flex flex-col gap-1 shrink-0">
                      <button
                        onClick={() => startEditNotice(n)}
                        className="p-1.5 rounded-lg text-slate-400 hover:text-brand-600 hover:bg-brand-50"
                        title="Edit"
                      >
                        <Edit3 className="w-4 h-4" />
                      </button>
                      <button
                        onClick={() => handleDeleteNotice(n.id)}
                        className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50"
                        title="Delete"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      )}

      {/* Add/Edit Student Modal */}
      {modal && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl border border-slate-200 shadow-2xl w-full max-w-lg overflow-hidden">
            <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between bg-slate-50">
              <h2 className="text-base font-bold text-slate-900">{modal.id ? 'Edit Student' : 'Add Student'}</h2>
              <button onClick={() => setModal(null)} className="p-1 text-slate-400 hover:text-slate-700">
                <X className="w-5 h-5" />
              </button>
            </div>
            <form onSubmit={handleSaveStudent} className="p-6 space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-600 mb-1">Student Name *</label>
                  <input required value={modal.student_name} onChange={(e) => setModal({ ...modal, student_name: e.target.value })} className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg" />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-600 mb-1">Class *</label>
                  <input required value={modal.class_name} onChange={(e) => setModal({ ...modal, class_name: e.target.value })} className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg" />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-600 mb-1">Section</label>
                  <input value={modal.section} onChange={(e) => setModal({ ...modal, section: e.target.value })} className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg" />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-600 mb-1">Roll No</label>
                  <input value={modal.roll_no} onChange={(e) => setModal({ ...modal, roll_no: e.target.value })} className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg" />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-600 mb-1">Parent Name</label>
                  <input value={modal.parent_name} onChange={(e) => setModal({ ...modal, parent_name: e.target.value })} className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg" />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-600 mb-1">Phone</label>
                  <input value={modal.phone} onChange={(e) => setModal({ ...modal, phone: e.target.value })} className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg" />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-600 mb-1">Fee Status</label>
                  <select value={modal.fee_status} onChange={(e) => setModal({ ...modal, fee_status: e.target.value })} className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg">
                    <option value="paid">Paid</option>
                    <option value="partial">Partial</option>
                    <option value="pending">Pending</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-600 mb-1">Attendance %</label>
                  <input type="number" min={0} max={100} value={modal.attendance_pct} onChange={(e) => setModal({ ...modal, attendance_pct: Number(e.target.value) })} className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg" />
                </div>
              </div>
              <div className="flex justify-end gap-2">
                <button type="button" onClick={() => setModal(null)} className="px-4 py-2 rounded-lg border border-slate-200 text-xs font-semibold">Cancel</button>
                <button type="submit" disabled={saving} className="px-4 py-2 rounded-lg bg-brand-600 text-white text-xs font-semibold hover:bg-brand-700">
                  {saving ? 'Saving...' : 'Save Student'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
