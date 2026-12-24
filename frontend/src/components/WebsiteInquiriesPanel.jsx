import React, { useEffect, useMemo, useState } from 'react';
import {
  CheckCircle2,
  Clock,
  Filter,
  Inbox,
  Mail,
  MessageSquare,
  Phone,
  RefreshCw,
  Search,
  Trash2,
  UserPlus,
  X,
} from 'lucide-react';
import { toast } from 'sonner';
import { apiFetch } from '../api/client';
import { useAuth } from '../context/AuthContext';
import { siteCopy } from '../lib/siteCategoryCopy';
import { SkeletonList } from './ui/Loading';

const CLASS_OPTIONS = [
  'Nursery', 'LKG', 'UKG',
  'Class I', 'Class II', 'Class III', 'Class IV', 'Class V', 'Class VI',
  'Class VII', 'Class VIII', 'Class IX', 'Class X', 'Class XI', 'Class XII',
];
const STATUSES = [
  { id: 'all', label: 'All' },
  { id: 'new', label: 'New' },
  { id: 'contacted', label: 'Contacted' },
  { id: 'admitted', label: 'Admitted' },
  { id: 'closed', label: 'Closed' },
];

const STATUS_STYLE = {
  new: 'bg-amber-50 text-amber-700 border-amber-200',
  contacted: 'bg-sky-50 text-sky-700 border-sky-200',
  admitted: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  closed: 'bg-slate-100 text-slate-600 border-slate-200',
};

function timeAgo(iso) {
  if (!iso) return '';
  const t = new Date(iso).getTime();
  if (!t) return '';
  const mins = Math.max(0, Math.floor((Date.now() - t) / 60000));
  if (mins < 1) return 'just now';
  if (mins < 60) return `${mins} min ago`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs} hr ago`;
  const days = Math.floor(hrs / 24);
  if (days < 30) return `${days} day${days > 1 ? 's' : ''} ago`;
  return new Date(iso).toLocaleDateString();
}

/**
 * Website enquiry inbox — every lead submitted from ANY public theme's
 * enquiry form lands here, so the school can call, follow up and convert
 * it into an admission application.
 */
export default function WebsiteInquiriesPanel() {
  const { school } = useAuth();
  const copy = siteCopy(school?.business_category || 'school');
  const inbox = copy.edu ? 'admission enquiries' : String(copy.inquiries || 'enquiries').toLowerCase();
  const doneLabel = copy.edu ? 'Admitted' : 'Converted';
  const [data, setData] = useState({ summary: {}, items: [], total: 0 });
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState(0);
  const [q, setQ] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const [open, setOpen] = useState(null);
  const [convertRow, setConvertRow] = useState(null);
  const [convertForm, setConvertForm] = useState({ student_name: '', parent_name: '', phone: '', applying_class: 'Class I' });

  async function load(showSpinner = true) {
    if (showSpinner) setLoading(true);
    try {
      const res = await apiFetch('/website/inquiries?page_size=100');
      setData(res || { summary: {}, items: [], total: 0 });
    } catch (err) {
      toast.error(err.message || 'Could not load enquiries');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    load();
    // Refresh when the school returns to the tab (new leads may have arrived).
    const onFocus = () => load(false);
    window.addEventListener('focus', onFocus);
    return () => window.removeEventListener('focus', onFocus);
  }, []);

  const items = useMemo(() => {
    let rows = data.items || [];
    if (statusFilter !== 'all') rows = rows.filter((r) => r.status === statusFilter);
    const needle = q.trim().toLowerCase();
    if (needle) {
      rows = rows.filter(
        (r) =>
          (r.name || '').toLowerCase().includes(needle) ||
          (r.phone || '').toLowerCase().includes(needle) ||
          (r.email || '').toLowerCase().includes(needle) ||
          (r.message || '').toLowerCase().includes(needle)
      );
    }
    return rows;
  }, [data, statusFilter, q]);

  const s = data.summary || {};

  async function setStatus(row, status) {
    setBusyId(row.id);
    try {
      await apiFetch(`/website/inquiries/${row.id}`, {
        method: 'PUT',
        body: JSON.stringify({ status }),
      });
      setData((d) => ({
        ...d,
        items: d.items.map((x) => (x.id === row.id ? { ...x, status } : x)),
      }));
      toast.success(`Marked ${status}`);
      load(false);
    } catch (err) {
      toast.error(err.message || 'Could not update enquiry');
    } finally {
      setBusyId(0);
    }
  }

  async function convert(row) {
    setBusyId(row.id);
    try {
      const res = await apiFetch(`/website/inquiries/${row.id}/convert`, {
        method: 'POST',
        body: JSON.stringify(convertForm),
      });
      toast.success(res.message);
      setConvertRow(null);
      load(false);
    } catch (err) {
      toast.error(err.message || 'Could not convert enquiry');
    } finally {
      setBusyId(0);
    }
  }

  function openConvert(row) {
    setConvertRow(row);
    setConvertForm({
      student_name: row.name || '',
      parent_name: row.name || '',
      phone: row.phone || '',
      applying_class: 'Class I',
    });
  }

  async function remove(row) {
    setBusyId(row.id);
    try {
      await apiFetch(`/website/inquiries/${row.id}`, { method: 'DELETE' });
      setData((d) => ({ ...d, items: d.items.filter((x) => x.id !== row.id), total: Math.max(0, (d.total || 1) - 1) }));
      toast.success('Enquiry removed');
    } catch (err) {
      toast.error(err.message || 'Could not delete enquiry');
    } finally {
      setBusyId(0);
    }
  }

  return (
    <div className="space-y-4">
      {/* KPIs */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
        {[
          { label: 'Total enquiries', value: s.total || 0, icon: Inbox },
          { label: 'New / unread', value: s.new || 0, icon: MessageSquare },
          { label: 'Today', value: s.today || 0, icon: Clock },
          { label: doneLabel, value: s.admitted || 0, icon: CheckCircle2 },
        ].map((k) => (
          <div key={k.label} className="rounded-xl border border-slate-200 bg-white p-3">
            <div className="flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wide text-slate-500">
              <k.icon className="w-3.5 h-3.5" /> {k.label}
            </div>
            <div className="mt-1 text-xl font-bold text-slate-900">{k.value}</div>
          </div>
        ))}
      </div>

      {/* Toolbar */}
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative flex-1 min-w-[200px]">
          <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Search name, phone, email or message…"
            className="w-full pl-8 pr-3 py-2 text-xs border border-slate-200 rounded-xl bg-white focus:outline-none focus:border-brand-500"
          />
        </div>
        <div className="inline-flex items-center gap-1 bg-white border border-slate-200 rounded-xl p-1">
          <Filter className="w-3.5 h-3.5 text-slate-400 ml-1.5" />
          {STATUSES.map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setStatusFilter(t.id)}
              className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold transition ${
                statusFilter === t.id ? 'bg-brand-600 text-white' : 'text-slate-600 hover:bg-slate-100'
              }`}
            >
              {t.id === 'admitted' ? doneLabel : t.label}
            </button>
          ))}
        </div>
        <button
          type="button"
          onClick={() => load()}
          className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-slate-200 bg-white text-xs font-semibold text-slate-700 hover:bg-slate-50"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} /> Refresh
        </button>
      </div>

      {/* List */}
      <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
        {loading ? (
          <SkeletonList rows={5} />
        ) : items.length === 0 ? (
          <div className="p-10 text-center">
            <Inbox className="w-8 h-8 text-slate-300 mx-auto" />
            <div className="mt-2 text-sm font-semibold text-slate-700">No {inbox} yet</div>
            <p className="mt-1 text-xs text-slate-500">
              {copy.edu
                ? 'Every enquiry submitted on your school website — admission page or contact page — appears here instantly.'
                : 'Every enquiry submitted on your website — enquiry page or contact page — appears here instantly.'}
            </p>
          </div>
        ) : (
          <ul className="divide-y divide-slate-100">
            {items.map((r) => {
              const expanded = open === r.id;
              return (
                <li key={r.id} className={`p-3.5 ${r.status === 'new' ? 'bg-amber-50/40' : ''}`}>
                  <div className="flex flex-wrap items-start gap-3">
                    <div className="w-9 h-9 rounded-full bg-brand-50 text-brand-700 flex items-center justify-center text-xs font-bold shrink-0">
                      {(r.name || '?').slice(0, 1).toUpperCase()}
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-sm font-bold text-slate-900">{r.name}</span>
                        <span
                          className={`px-2 py-0.5 rounded-full text-[10px] font-bold border ${
                            STATUS_STYLE[r.status] || STATUS_STYLE.new
                          }`}
                        >
                          {r.status === 'admitted' ? doneLabel : r.status}
                        </span>
                        {r.source_page === 'contact' && (
                          <span className="text-[10px] text-slate-500">· Contact page</span>
                        )}
                        {r.source_page === 'admission' && (
                          <span className="text-[10px] text-slate-500">· {copy.edu ? 'Admission page' : `${copy.admissions} page`}</span>
                        )}
                        <span className="text-[10px] text-slate-400">· {timeAgo(r.created_at)}</span>
                      </div>
                      <div className="mt-1 flex flex-wrap items-center gap-3 text-[11px] text-slate-600">
                        <a href={`tel:${r.phone}`} className="inline-flex items-center gap-1 hover:text-brand-700">
                          <Phone className="w-3 h-3" /> {r.phone}
                        </a>
                        {r.email && <span className="truncate">{r.email}</span>}
                        <span className="inline-flex items-center gap-1">
                          <Mail className="w-3 h-3" />
                          {r.email_sent
                            ? 'Email sent'
                            : r.email_status === 'failed'
                              ? 'Email failed'
                              : 'Email not sent'}
                          {r.email_from ? ` · ${r.email_from}` : ''}
                          {r.email_transport === 'tenant_smtp'
                            ? ' · Client SMTP'
                            : r.email_transport === 'platform'
                              ? ' · SmartWeb Brevo'
                              : ''}
                        </span>
                      </div>
                      {r.message && (
                        <p
                          className={`mt-1 text-xs text-slate-600 ${expanded ? '' : 'line-clamp-1 cursor-pointer'}`}
                          onClick={() => setOpen(expanded ? null : r.id)}
                        >
                          {r.message}
                        </p>
                      )}
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5">
                      {r.status !== 'contacted' && r.status !== 'admitted' && (
                        <button
                          type="button"
                          disabled={busyId === r.id}
                          onClick={() => setStatus(r, 'contacted')}
                          className="px-2.5 py-1.5 rounded-lg border border-slate-200 text-[11px] font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
                        >
                          Mark contacted
                        </button>
                      )}
                      {r.status !== 'admitted' && (
                        <button
                          type="button"
                          disabled={busyId === r.id}
                          onClick={() => openConvert(r)}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-brand-600 text-white text-[11px] font-semibold hover:bg-brand-700 disabled:opacity-50"
                        >
                          <UserPlus className="w-3 h-3" /> Convert
                        </button>
                      )}
                      <button
                        type="button"
                        disabled={busyId === r.id}
                        onClick={() => setStatus(r, 'closed')}
                        className="px-2 py-1.5 rounded-lg border border-slate-200 text-[11px] font-semibold text-slate-500 hover:bg-slate-50 disabled:opacity-50"
                        title="Close enquiry"
                      >
                        <X className="w-3 h-3" />
                      </button>
                      <button
                        type="button"
                        disabled={busyId === r.id}
                        onClick={() => remove(r)}
                        className="px-2 py-1.5 rounded-lg border border-rose-200 text-[11px] font-semibold text-rose-600 hover:bg-rose-50 disabled:opacity-50"
                        title="Delete enquiry"
                      >
                        <Trash2 className="w-3 h-3" />
                      </button>
                    </div>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </div>

      <p className="text-[11px] text-slate-500">
        {copy.edu
          ? "Enquiries from your website's Admission page (Name, Phone, Inquiry) land here instantly — call the lead or convert it into an admission application in one click. This inbox is only visible here, not on the Admissions page."
          : `Enquiries from your website's ${copy.admissions} page (Name, Phone, Inquiry) land here instantly — call the lead or follow up in one click.`}
      </p>

      {convertRow && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <div className="w-full max-w-md rounded-2xl bg-white shadow-xl border border-slate-200">
            <div className="flex items-center justify-between px-4 py-3 border-b border-slate-100">
              <div className="text-sm font-bold text-slate-900">Convert enquiry to admission</div>
              <button type="button" onClick={() => setConvertRow(null)} className="p-1 rounded-lg hover:bg-slate-100">
                <X className="w-4 h-4 text-slate-500" />
              </button>
            </div>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                convert(convertRow);
              }}
              className="p-4 space-y-3"
            >
              <div className="rounded-xl bg-slate-50 border border-slate-200 p-3 text-xs text-slate-600">
                <div className="font-semibold text-slate-800">{convertRow.name} · {convertRow.phone}</div>
                {convertRow.message && <p className="mt-1 line-clamp-3">{convertRow.message}</p>}
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-slate-600 mb-1">Student name</label>
                <input
                  required
                  value={convertForm.student_name}
                  onChange={(e) => setConvertForm({ ...convertForm, student_name: e.target.value })}
                  className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 mb-1">Applying class</label>
                  <select
                    value={convertForm.applying_class}
                    onChange={(e) => setConvertForm({ ...convertForm, applying_class: e.target.value })}
                    className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg bg-white"
                  >
                    {CLASS_OPTIONS.map((c) => (
                      <option key={c} value={c}>{c}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 mb-1">Phone</label>
                  <input
                    required
                    value={convertForm.phone}
                    onChange={(e) => setConvertForm({ ...convertForm, phone: e.target.value })}
                    className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg"
                  />
                </div>
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-slate-600 mb-1">Parent / guardian name</label>
                <input
                  required
                  value={convertForm.parent_name}
                  onChange={(e) => setConvertForm({ ...convertForm, parent_name: e.target.value })}
                  className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg"
                />
              </div>
              <div className="flex items-center justify-end gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setConvertRow(null)}
                  className="px-3 py-2 rounded-lg border border-slate-200 text-xs font-semibold text-slate-600 hover:bg-slate-50"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={busyId === convertRow.id}
                  className="px-3 py-2 rounded-lg bg-brand-600 text-white text-xs font-semibold hover:bg-brand-700 disabled:opacity-50"
                >
                  {busyId === convertRow.id ? 'Converting…' : 'Create application'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
