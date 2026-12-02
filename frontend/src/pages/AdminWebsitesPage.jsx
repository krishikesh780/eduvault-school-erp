import { sessionRange } from '../lib/session';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Navigate, useSearchParams } from 'react-router-dom';
import {
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  Copy,
  ExternalLink,
  Globe,
  GraduationCap,
  ImagePlus,
  Mail,
  Palette,
  Plus,
  RefreshCw,
  Save,
  Search,
  Send,
  Settings2,
  ShieldCheck,
  Trash2,
  X,
} from 'lucide-react';
import { toast } from 'sonner';
import { apiFetch, resolveMediaUrl } from '../api/client';
import { useAuth } from '../context/AuthContext';
import { PRESET_THEME_HEX, resolveThemeHex } from '../lib/brandTheme';

const STATUS_BADGE = {
  published: { label: 'Live', cls: 'bg-emerald-50 text-emerald-700 border-emerald-200' },
  requested: { label: 'New Request', cls: 'bg-amber-50 text-amber-800 border-amber-300' },
  in_progress: { label: 'Building', cls: 'bg-blue-50 text-blue-700 border-blue-200' },
  not_requested: { label: 'Not Requested', cls: 'bg-slate-100 text-slate-600 border-slate-200' },
};

const DOMAIN_BADGE = {
  verified_ssl: { label: 'SSL Verified', cls: 'bg-emerald-50 text-emerald-700 border-emerald-200' },
  pending_dns: { label: 'Pending DNS', cls: 'bg-amber-50 text-amber-800 border-amber-200' },
  none: { label: 'Default URL', cls: 'bg-slate-100 text-slate-500 border-slate-200' },
};

export default function AdminWebsitesPage({ embedded = false }) {
  const { school } = useAuth();
  const [searchParams] = useSearchParams();
  const [rows, setRows] = useState([]);
  const [summary, setSummary] = useState({ total_schools: 0, pending_requests: 0, live_websites: 0, custom_domains: 0 });
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState('all');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);

  const [editing, setEditing] = useState(null);
  const [editorTab, setEditorTab] = useState('domain');
  const [saving, setSaving] = useState(false);
  const [uploadingLogo, setUploadingLogo] = useState(false);
  const [uploadingGalleryIdx, setUploadingGalleryIdx] = useState(null);
  const logoInputRef = useRef(null);

  const [emailModal, setEmailModal] = useState(null);
  const [sendingEmail, setSendingEmail] = useState(false);

  useEffect(() => {
    if (school?.role !== 'super_admin') return;
    loadAll();
  }, [school?.role]);

  useEffect(() => {
    const sid = searchParams.get('school');
    if (!sid || !rows.length || editing) return;
    const row = rows.find((r) => String(r.school.id) === String(sid));
    if (row) openEditor(row);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rows, searchParams]);

  if (school?.role !== 'super_admin') {
    return <Navigate to="/website-setup" replace />;
  }

  async function loadAll() {
    setLoading(true);
    try {
      const data = await apiFetch('/website/admin/all');
      setRows(data.items || []);
      setSummary(data.summary || {});
    } catch {
      toast.error('Failed to load school websites');
    } finally {
      setLoading(false);
    }
  }

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return rows.filter(({ school: s, website: w }) => {
      const st = w.is_published ? 'published' : (w.request_status || 'not_requested');
      if (filter === 'pending' && st !== 'requested' && st !== 'in_progress') return false;
      if (filter === 'live' && !w.is_published) return false;
      if (filter === 'not_requested' && st !== 'not_requested') return false;
      if (!q) return true;
      return (
        s.school_name.toLowerCase().includes(q) ||
        s.principal_name.toLowerCase().includes(q) ||
        s.email.toLowerCase().includes(q) ||
        (w.slug || '').toLowerCase().includes(q) ||
        (w.custom_domain || '').toLowerCase().includes(q) ||
        (w.requested_domain || '').toLowerCase().includes(q)
      );
    });
  }, [rows, search, filter]);

  useEffect(() => {
    setPage(1);
  }, [search, filter, pageSize]);

  const totalPages = Math.max(1, Math.ceil(filtered.length / pageSize));
  const safePage = Math.min(page, totalPages);
  const startIdx = (safePage - 1) * pageSize;
  const paginated = filtered.slice(startIdx, startIdx + pageSize);

  function openEditor(row) {
    const w = row.website;
    setEditing({
      school: row.school,
      form: {
        ...w,
        theme_color: w.theme_color || w.requested_theme || 'royal',
        custom_domain: w.custom_domain || w.requested_domain || '',
        domain_status: w.custom_domain ? (w.domain_status || 'pending_dns') : (w.requested_domain ? 'pending_dns' : 'none'),
        programs: Array.isArray(w.programs) ? w.programs : [],
        gallery: Array.isArray(w.gallery) ? w.gallery : [],
      },
    });
    setEditorTab('domain');
  }

  function setEditField(key, val) {
    setEditing((prev) => ({ ...prev, form: { ...prev.form, [key]: val } }));
  }

  async function handleLogoUpload(e) {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploadingLogo(true);
    try {
      const fd = new FormData();
      fd.append('file', file);
      const data = await apiFetch('/media/school-logo', { method: 'POST', body: fd });
      setEditField('logo_url', data.url);
      toast.success('School logo uploaded');
    } catch (err) {
      toast.error(err.message || 'Logo upload failed');
    } finally {
      setUploadingLogo(false);
      if (logoInputRef.current) logoInputRef.current.value = '';
    }
  }

  async function handleAdminGalleryUpload(idx, file) {
    if (!file) return;
    setUploadingGalleryIdx(idx);
    try {
      const fd = new FormData();
      fd.append('file', file);
      const data = await apiFetch('/media/gallery-photo', { method: 'POST', body: fd });
      const next = [...(editing.form.gallery || [])];
      next[idx] = { ...next[idx], photo_url: data.url };
      setEditField('gallery', next);
      toast.success('Student photo uploaded');
    } catch (err) {
      toast.error(err.message || 'Photo upload failed');
    } finally {
      setUploadingGalleryIdx(null);
    }
  }

  async function handleSaveWebsite(publishOverride = null) {
    if (!editing) return;
    const f = editing.form;
    const isPub = publishOverride !== null ? publishOverride : Boolean(f.is_published);
    setSaving(true);
    try {
      const payload = {
        slug: f.slug,
        is_published: isPub,
        request_status: isPub ? 'published' : (f.request_status === 'published' ? 'in_progress' : (f.request_status || 'in_progress')),
        theme_color: f.theme_color || 'royal',
        requested_theme: f.requested_theme || f.theme_color || 'royal',
        requested_domain: f.requested_domain || '',
        client_notes: f.client_notes || '',
        custom_domain: f.custom_domain || '',
        domain_status: f.custom_domain ? (f.domain_status === 'none' ? 'pending_dns' : f.domain_status) : 'none',
        brand_name: f.brand_name,
        tagline: f.tagline || '',
        logo_url: f.logo_url || '',
        hero_title: f.hero_title || '',
        hero_subtitle: f.hero_subtitle || '',
        board: f.board || '',
        admissions_open: Boolean(f.admissions_open),
        admission_session: f.admission_session || sessionRange(),
        admission_notice: f.admission_notice || '',
        classes_offered: f.classes_offered || '',
        admission_fee_note: f.admission_fee_note || '',
        programs: f.programs || [],
        gallery: f.gallery || [],
        about_title: f.about_title || '',
        about_description: f.about_description || '',
        principal_message: f.principal_message || '',
        years_excellence: f.years_excellence || '',
        affiliation_no: f.affiliation_no || '',
        school_code: f.school_code || '',
        phone: f.phone || '',
        whatsapp: f.whatsapp || '',
        email: f.email || '',
        address: f.address || '',
        city: f.city || '',
        school_hours: f.school_hours || '',
        transport_available: Boolean(f.transport_available),
        transport_note: f.transport_note || '',
        google_maps_url: f.google_maps_url || '',
      };
      const data = await apiFetch(`/website/admin/${editing.school.id}`, {
        method: 'PUT',
        body: JSON.stringify(payload),
      });
      setEditing((prev) => ({ ...prev, form: data }));
      toast.success(isPub ? `${data.brand_name} website saved & published!` : 'Changes saved');
      loadAll();
    } catch (err) {
      toast.error(err.message || 'Failed to save school website');
    } finally {
      setSaving(false);
    }
  }

  function openEmailModal(row) {
    const w = row.website;
    const s = row.school;
    setEmailModal({
      school: s,
      website: w,
      to_email: w.email || s.email || '',
      subject: `Your Official School Website is Live — ${w.brand_name || s.school_name}`,
      custom_message: '',
      result: null,
    });
  }

  async function handleSendEmail(e) {
    e.preventDefault();
    if (!emailModal) return;
    setSendingEmail(true);
    try {
      const data = await apiFetch(`/website/admin/${emailModal.school.id}/send-link`, {
        method: 'POST',
        body: JSON.stringify({
          to_email: emailModal.to_email,
          subject: emailModal.subject,
          custom_message: emailModal.custom_message,
        }),
      });
      setEmailModal((prev) => ({ ...prev, result: data }));
      toast.success(data.smtp_sent ? `Email sent to ${data.to_email}` : `Link logged & ready for ${data.to_email}`);
      loadAll();
    } catch (err) {
      toast.error(err.message || 'Could not send email');
    } finally {
      setSendingEmail(false);
    }
  }

  return (
    <div className={embedded ? 'space-y-5' : 'p-6 max-w-6xl mx-auto space-y-5'}>
      {/* Minimal Header */}
      {!embedded && (
      <div className="flex flex-wrap items-center justify-between gap-4 bg-white border border-orange-100 rounded-2xl p-5 shadow-sm">
        <div>
          <h1 className="text-xl font-bold text-[#1D2B4F]">Client Schools</h1>
          <p className="text-xs text-gray-500 mt-0.5">Schools · Websites · Domains · SSL</p>
        </div>
        <button
          onClick={loadAll}
          className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full border border-orange-200 bg-[#FFFDF9] text-xs font-semibold text-[#1D2B4F] hover:bg-[#FFF7ED] hover:text-[#EE6330] transition"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          Refresh
        </button>
      </div>
      )}

      {/* Compact KPIs */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        {[
          { label: 'Schools', val: summary.total_schools || 0, icon: GraduationCap, tone: 'bg-[#FFF7ED] text-[#EE6330]' },
          { label: 'Pending', val: summary.pending_requests || 0, icon: Clock, tone: 'bg-[#FEF3C7] text-[#D97706]' },
          { label: 'Live Sites', val: summary.live_websites || 0, icon: CheckCircle2, tone: 'bg-emerald-50 text-emerald-600' },
          { label: 'Domains', val: summary.custom_domains || 0, icon: Globe, tone: 'bg-[#EFF6FF] text-[#1D2B4F]' },
        ].map((k) => {
          const Icon = k.icon;
          return (
            <div key={k.label} className="bg-white rounded-2xl border border-orange-100 p-4 flex items-center justify-between shadow-sm">
              <div>
                <p className="text-xs text-gray-500 font-semibold">{k.label}</p>
                <p className="text-2xl font-bold text-[#1D2B4F] mt-0.5">{k.val}</p>
              </div>
              <div className={`w-10 h-10 rounded-xl flex items-center justify-center ${k.tone}`}>
                <Icon className="w-5 h-5" />
              </div>
            </div>
          );
        })}
      </div>

      {/* Clean Schools Table */}
      <div className="bg-white rounded-2xl border border-orange-100 shadow-sm overflow-hidden">
        <div className="p-4 border-b border-orange-100/70 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-1.5 flex-wrap">
            {[['all', 'All'], ['pending', 'Pending'], ['live', 'Live'], ['not_requested', 'Draft']].map(([id, label]) => (
              <button
                key={id}
                onClick={() => setFilter(id)}
                className={`px-3.5 py-1.5 rounded-full text-xs font-semibold transition ${
                  filter === id
                    ? 'bg-gradient-to-r from-[#F59E0B] to-[#EE6330] text-white shadow-sm'
                    : 'bg-[#FFFDF9] border border-orange-100 text-[#1D2B4F] hover:bg-[#FFF7ED] hover:text-[#EE6330]'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
          <div className="relative w-full sm:w-64">
            <Search className="w-4 h-4 text-gray-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search school or domain..."
              className="w-full pl-9 pr-3 py-2 text-xs border border-orange-200/80 rounded-full focus:outline-none focus:border-[#F59E0B]"
            />
          </div>
        </div>

        <div className="divide-y divide-orange-100/80">
          {loading ? (
            <div className="px-5 py-8 text-center text-xs text-gray-500">Loading...</div>
          ) : paginated.length === 0 ? (
            <div className="px-5 py-8 text-center text-xs text-gray-500">No schools found.</div>
          ) : (
            paginated.map((row) => {
              const { school: s, website: w } = row;
              const stKey = w.is_published ? 'published' : (w.request_status || 'not_requested');
              const st = STATUS_BADGE[stKey] || STATUS_BADGE.not_requested;
              const domBadge = DOMAIN_BADGE[w.domain_status || 'none'] || DOMAIN_BADGE.none;
              const livePath = `/school/${w.slug}`;
              return (
                <div
                  key={s.id}
                  className="p-4 sm:px-5 flex flex-col xl:flex-row xl:items-center justify-between gap-3.5 hover:bg-[#FFFDF9] transition"
                >
                  {/* School + Status */}
                  <div className="min-w-0 flex-1 space-y-1.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <p className="font-bold text-[#1D2B4F] text-sm">{s.school_name}</p>
                      <span className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-[10px] font-semibold border whitespace-nowrap ${st.cls}`}>
                        {st.label}
                      </span>
                      {w.custom_domain && (
                        <span className={`inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-semibold border whitespace-nowrap ${domBadge.cls}`}>
                          {domBadge.label}
                        </span>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-gray-500">
                      <span>{s.board}</span>
                      <span>·</span>
                      <span>{s.student_count} Students</span>
                      <span>·</span>
                      <span className="font-mono text-[#1D2B4F]">{w.theme_color || w.requested_theme || 'royal'}</span>
                      {w.custom_domain ? (
                        <>
                          <span>·</span>
                          <span className="font-mono font-semibold text-[#EE6330]">{w.custom_domain}</span>
                        </>
                      ) : (
                        <>
                          <span>·</span>
                          <code className="text-[11px] text-[#EE6330] bg-[#FFF7ED] px-1.5 py-0.5 rounded">
                            {livePath}
                          </code>
                        </>
                      )}
                    </div>
                  </div>

                  {/* Crisp Action Buttons */}
                  <div className="flex items-center gap-2 shrink-0 flex-wrap">
                    {w.is_published && (
                      <a
                        href={livePath}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-1 px-3 py-1.5 rounded-full border border-orange-200 text-xs font-semibold text-[#1D2B4F] hover:bg-[#FFF7ED] hover:text-[#EE6330] transition whitespace-nowrap"
                      >
                        <ExternalLink className="w-3.5 h-3.5" />
                        Live
                      </a>
                    )}
                    <button
                      onClick={() => openEditor(row)}
                      className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full bg-[#1D2B4F] text-white text-xs font-semibold hover:bg-[#2a3d6e] transition whitespace-nowrap"
                    >
                      <Settings2 className="w-3.5 h-3.5" />
                      Manage
                    </button>
                    <button
                      onClick={() => openEmailModal(row)}
                      disabled={!w.exists}
                      className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full bg-gradient-to-r from-[#F59E0B] to-[#EE6330] text-white text-xs font-semibold hover:opacity-95 disabled:opacity-40 transition whitespace-nowrap"
                    >
                      <Mail className="w-3.5 h-3.5" />
                      Send Link
                    </button>
                  </div>
                </div>
              );
            })
          )}
        </div>

        {/* Pagination Bar */}
        {filtered.length > 0 && (
          <div className="px-4 sm:px-5 py-3 border-t border-orange-100 bg-[#FFFDF9] flex flex-wrap items-center justify-between gap-3 text-xs">
            <div className="flex items-center gap-2 text-gray-600">
              <span>
                Showing <strong className="text-[#1D2B4F]">{startIdx + 1}–{Math.min(startIdx + pageSize, filtered.length)}</strong> of{' '}
                <strong className="text-[#1D2B4F]">{filtered.length}</strong>
              </span>
              <select
                value={pageSize}
                onChange={(e) => setPageSize(Number(e.target.value))}
                className="px-2 py-1 rounded-lg border border-orange-200 bg-white text-xs font-semibold text-[#1D2B4F] focus:outline-none focus:border-[#F59E0B]"
              >
                {[10, 20, 50].map((n) => (
                  <option key={n} value={n}>
                    {n} / page
                  </option>
                ))}
              </select>
            </div>

            <div className="flex items-center gap-1.5">
              <button
                type="button"
                disabled={safePage <= 1}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                className="inline-flex items-center gap-1 px-3 py-1.5 rounded-full border border-orange-200 bg-white text-[#1D2B4F] font-semibold hover:bg-[#FFF7ED] disabled:opacity-40 transition"
              >
                <ChevronLeft className="w-3.5 h-3.5" />
                Prev
              </button>
              <span className="px-2.5 py-1 rounded-full bg-[#FFF7ED] text-[#EE6330] font-bold">
                {safePage} / {totalPages}
              </span>
              <button
                type="button"
                disabled={safePage >= totalPages}
                onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                className="inline-flex items-center gap-1 px-3 py-1.5 rounded-full border border-orange-200 bg-white text-[#1D2B4F] font-semibold hover:bg-[#FFF7ED] disabled:opacity-40 transition"
              >
                Next
                <ChevronRight className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        )}
      </div>

      {/* ===== SUPER ADMIN MANAGE SITE & DOMAIN MODAL ===== */}
      {editing && (
        <div className="fixed inset-0 z-50 bg-[#131E3A]/60 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl shadow-2xl border border-orange-100 w-full max-w-4xl max-h-[90vh] flex flex-col overflow-hidden">
            <div className="px-6 py-4 border-b border-orange-100 flex items-center justify-between gap-4 bg-[#FFFDF9]">
              <div>
                <h2 className="text-base font-bold text-[#1D2B4F]">{editing.school.school_name}</h2>
                <p className="text-xs text-gray-500">
                  {editing.school.principal_name} · {editing.school.email}
                  {editing.form.requested_domain && (
                    <> · <strong className="font-mono text-[#EE6330]">{editing.form.requested_domain}</strong></>
                  )}
                </p>
              </div>
              <button onClick={() => setEditing(null)} className="p-1.5 rounded-full text-gray-400 hover:bg-orange-50 hover:text-[#1D2B4F]"><X className="w-5 h-5" /></button>
            </div>

            {editing.form.client_notes && (
              <div className="px-6 py-2.5 bg-[#FFF7ED] border-b border-orange-200 text-xs text-[#1D2B4F]">
                <strong>Note:</strong> {editing.form.client_notes} · <strong className="font-mono text-[#EE6330]">{editing.form.requested_theme}</strong>
              </div>
            )}

            <div className="px-6 pt-3 border-b border-orange-100 flex items-center gap-2 overflow-x-auto bg-white">
              {[['domain', 'Domain'], ['brand', 'Home'], ['admissions', 'Admissions'], ['academics', 'Academics'], ['gallery', 'Gallery'], ['contact', 'Contact']].map(([id, label]) => (
                <button key={id} onClick={() => setEditorTab(id)} className={`px-3.5 py-2 text-xs font-semibold border-b-2 whitespace-nowrap transition ${editorTab === id ? 'border-[#F59E0B] text-[#EE6330]' : 'border-transparent text-gray-500 hover:text-[#1D2B4F]'}`}>
                  {label}
                </button>
              ))}
            </div>

            <div className="p-6 overflow-y-auto flex-1 space-y-5">
              {editorTab === 'domain' && (
                <>
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    <div>
                      <label className="block text-xs font-semibold text-slate-600 mb-1">School URL Slug *</label>
                      <div className="flex items-center border border-slate-200 rounded-lg overflow-hidden">
                        <span className="px-2.5 py-2 bg-slate-50 text-xs text-slate-500 border-r border-slate-200 font-mono">/school/</span>
                        <input value={editing.form.slug || ''} onChange={(e) => setEditField('slug', e.target.value)} className="flex-1 px-3 py-2 text-sm font-mono focus:outline-none" />
                      </div>
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-slate-600 mb-1">Workflow Status</label>
                      <select
                        value={editing.form.is_published ? 'published' : (editing.form.request_status || 'in_progress')}
                        onChange={(e) => { setEditField('request_status', e.target.value); setEditField('is_published', e.target.value === 'published'); }}
                        className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
                      >
                        <option value="requested">Requested (Pending Review)</option>
                        <option value="in_progress">In Progress (Building)</option>
                        <option value="published">Published (Live Publicly)</option>
                        <option value="not_requested">Draft / Unpublished</option>
                      </select>
                    </div>
                  </div>

                  <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-4 space-y-3">
                    <div className="flex items-center justify-between">
                      <h3 className="text-xs font-bold text-slate-800 uppercase tracking-wide flex items-center gap-1.5">
                        <Globe className="w-4 h-4 text-brand-600" />
                        Custom Domain &amp; DNS Configuration (Super Admin Exclusive)
                      </h3>
                      <span className={`text-[11px] font-semibold px-2 py-0.5 rounded-full border ${(DOMAIN_BADGE[editing.form.domain_status || 'none'] || DOMAIN_BADGE.none).cls}`}>
                        {(DOMAIN_BADGE[editing.form.domain_status || 'none'] || DOMAIN_BADGE.none).label}
                      </span>
                    </div>
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                      <div>
                        <label className="block text-xs font-semibold text-slate-600 mb-1">Custom Domain</label>
                        <input
                          value={editing.form.custom_domain || ''}
                          onChange={(e) => {
                            const val = e.target.value;
                            setEditField('custom_domain', val);
                            if (val && editing.form.domain_status === 'none') setEditField('domain_status', 'pending_dns');
                            else if (!val) setEditField('domain_status', 'none');
                          }}
                          placeholder="e.g. www.dpia-delhi.edu.in"
                          className="w-full px-3 py-2 text-sm font-mono bg-white border border-slate-200 rounded-lg"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-semibold text-slate-600 mb-1">Domain SSL / DNS Status</label>
                        <select value={editing.form.domain_status || 'none'} onChange={(e) => setEditField('domain_status', e.target.value)} disabled={!editing.form.custom_domain} className="w-full px-3 py-2 text-sm bg-white border border-slate-200 rounded-lg disabled:opacity-50">
                          <option value="none">No Custom Domain</option>
                          <option value="pending_dns">Pending DNS Propagation</option>
                          <option value="verified_ssl">Verified &amp; SSL Active (HTTPS)</option>
                        </select>
                      </div>
                    </div>
                    {editing.form.custom_domain && (
                      <div className="bg-white rounded-lg border border-slate-200 p-3 text-xs space-y-1.5">
                        <p className="font-semibold text-slate-700">DNS Record to Map School Domain:</p>
                        <div className="grid grid-cols-3 gap-2 font-mono text-[11px] bg-slate-50 p-2 rounded border border-slate-100">
                          <div><span className="text-slate-400">Type:</span> <strong>CNAME</strong></div>
                          <div><span className="text-slate-400">Host:</span> <strong>www</strong></div>
                          <div className="flex items-center justify-between gap-1">
                            <span><span className="text-slate-400">Target:</span> <strong>schools.eduvault.in</strong></span>
                            <button type="button" onClick={() => { navigator.clipboard.writeText('schools.eduvault.in'); toast.success('DNS target copied'); }} className="text-brand-600">
                              <Copy className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </div>
                      </div>
                    )}
                  </div>

                  <div className="space-y-2.5">
                    <label className="block text-xs font-semibold text-slate-600 flex items-center gap-1.5">
                      <Palette className="w-4 h-4 text-brand-600" />
                      School Website &amp; Dashboard Brand Color
                    </label>
                    <div className="flex flex-wrap items-center gap-2">
                      {Object.entries(PRESET_THEME_HEX).map(([id, hex]) => (
                        <button
                          key={id}
                          type="button"
                          onClick={() => setEditField('theme_color', id)}
                          className={`inline-flex items-center gap-2 px-3 py-1.5 rounded-lg border text-xs font-semibold capitalize ${editing.form.theme_color === id ? 'border-slate-900 bg-slate-900 text-white' : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'}`}
                        >
                          <span className="w-3 h-3 rounded-full" style={{ backgroundColor: hex }} />
                          {id}
                        </button>
                      ))}
                      <div className="inline-flex items-center gap-2 px-2.5 py-1 rounded-lg border border-slate-200 bg-white">
                        <input type="color" value={resolveThemeHex(editing.form.theme_color)} onChange={(e) => setEditField('theme_color', e.target.value)} className="w-6 h-6 rounded cursor-pointer border-0 bg-transparent" />
                        <input value={editing.form.theme_color || ''} onChange={(e) => setEditField('theme_color', e.target.value)} className="w-20 text-xs font-mono focus:outline-none" />
                      </div>
                    </div>
                  </div>
                </>
              )}

              {editorTab === 'brand' && (
                <div className="space-y-4">
                  <div className="flex items-center gap-4">
                    <div className="w-16 h-16 rounded-xl border border-slate-200 bg-slate-50 flex items-center justify-center overflow-hidden">
                      {editing.form.logo_url ? <img src={resolveMediaUrl(editing.form.logo_url)} alt="Logo" className="w-full h-full object-contain p-1" /> : <ImagePlus className="w-6 h-6 text-slate-400" />}
                    </div>
                    <input ref={logoInputRef} type="file" accept="image/png,image/jpeg,image/webp,image/svg+xml" onChange={handleLogoUpload} className="hidden" />
                    <button type="button" disabled={uploadingLogo} onClick={() => logoInputRef.current?.click()} className="px-3.5 py-2 rounded-lg border border-slate-200 text-xs font-semibold text-slate-700 hover:bg-slate-50">
                      {uploadingLogo ? 'Uploading...' : 'Upload Logo'}
                    </button>
                  </div>
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    <div><label className="block text-xs font-semibold text-slate-600 mb-1">School Name</label><input value={editing.form.brand_name || ''} onChange={(e) => setEditField('brand_name', e.target.value)} className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg" /></div>
                    <div><label className="block text-xs font-semibold text-slate-600 mb-1">Board Badge</label><input value={editing.form.board || ''} onChange={(e) => setEditField('board', e.target.value)} className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg" /></div>
                  </div>
                  <div><label className="block text-xs font-semibold text-slate-600 mb-1">Hero Headline</label><input value={editing.form.hero_title || ''} onChange={(e) => setEditField('hero_title', e.target.value)} className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg" /></div>
                  <div><label className="block text-xs font-semibold text-slate-600 mb-1">Hero Subtitle</label><textarea rows={2} value={editing.form.hero_subtitle || ''} onChange={(e) => setEditField('hero_subtitle', e.target.value)} className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg" /></div>
                </div>
              )}

              {editorTab === 'admissions' && (
                <div className="space-y-4">
                  <label className="inline-flex items-center gap-2 text-xs font-bold text-slate-800">
                    <input type="checkbox" checked={Boolean(editing.form.admissions_open)} onChange={(e) => setEditField('admissions_open', e.target.checked)} className="rounded" />
                    Online Admissions Open
                  </label>
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    <div><label className="block text-xs font-semibold text-slate-600 mb-1">Session</label><input value={editing.form.admission_session || ''} onChange={(e) => setEditField('admission_session', e.target.value)} className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg" /></div>
                    <div><label className="block text-xs font-semibold text-slate-600 mb-1">Classes Offered</label><input value={editing.form.classes_offered || ''} onChange={(e) => setEditField('classes_offered', e.target.value)} className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg" /></div>
                  </div>
                  <div><label className="block text-xs font-semibold text-slate-600 mb-1">Admission Notice</label><textarea rows={2} value={editing.form.admission_notice || ''} onChange={(e) => setEditField('admission_notice', e.target.value)} className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg" /></div>
                </div>
              )}

              {editorTab === 'academics' && (
                <div className="space-y-3">
                  <div className="flex justify-between items-center">
                    <p className="text-xs font-semibold text-slate-700">Academic Programs &amp; Wings</p>
                    <button type="button" onClick={() => setEditField('programs', [...(editing.form.programs || []), { title: '', description: '' }])} className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-brand-50 text-brand-700 text-xs font-semibold">
                      <Plus className="w-3.5 h-3.5" /> Add
                    </button>
                  </div>
                  {(editing.form.programs || []).map((p, idx) => (
                    <div key={idx} className="p-3 rounded-xl border border-slate-200 bg-slate-50/50 space-y-2">
                      <div className="flex gap-2">
                        <input value={p.title} onChange={(e) => { const n = [...editing.form.programs]; n[idx] = { ...n[idx], title: e.target.value }; setEditField('programs', n); }} className="flex-1 px-3 py-1.5 text-sm bg-white border border-slate-200 rounded-lg" />
                        <button type="button" onClick={() => setEditField('programs', editing.form.programs.filter((_, i) => i !== idx))} className="p-1.5 text-rose-500"><Trash2 className="w-4 h-4" /></button>
                      </div>
                      <textarea rows={2} value={p.description} onChange={(e) => { const n = [...editing.form.programs]; n[idx] = { ...n[idx], description: e.target.value }; setEditField('programs', n); }} className="w-full px-3 py-1.5 text-xs bg-white border border-slate-200 rounded-lg" />
                    </div>
                  ))}
                </div>
              )}

              {editorTab === 'gallery' && (
                <div className="space-y-3">
                  <div className="flex justify-between items-center">
                    <p className="text-xs font-semibold text-slate-700">Student Gallery, Achievers &amp; Testimonials</p>
                    <button
                      type="button"
                      onClick={() =>
                        setEditField('gallery', [
                          ...(editing.form.gallery || []),
                          {
                            student_name: '',
                            class_or_batch: 'Class XII · Batch 2025–26',
                            achievement: '',
                            category: 'Board Topper',
                            quote: '',
                            photo_url: '',
                          },
                        ])
                      }
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-brand-50 text-brand-700 text-xs font-semibold"
                    >
                      <Plus className="w-3.5 h-3.5" /> Add Student
                    </button>
                  </div>
                  {(editing.form.gallery || []).map((g, idx) => (
                    <div key={idx} className="p-3 rounded-xl border border-slate-200 bg-slate-50/60 flex flex-wrap gap-3 items-start">
                      <div className="flex flex-col items-center gap-1 shrink-0">
                        <div className="w-16 h-16 rounded-lg border border-slate-200 bg-white overflow-hidden flex items-center justify-center">
                          {g.photo_url ? (
                            <img src={resolveMediaUrl(g.photo_url)} alt={g.student_name || 'Student'} className="w-full h-full object-cover object-top" />
                          ) : (
                            <ImagePlus className="w-5 h-5 text-slate-300" />
                          )}
                        </div>
                        <label className="cursor-pointer px-2 py-0.5 rounded border border-slate-200 bg-white text-[10px] font-semibold text-slate-700">
                          {uploadingGalleryIdx === idx ? '...' : 'Photo'}
                          <input
                            type="file"
                            accept="image/png,image/jpeg,image/webp"
                            className="hidden"
                            onChange={(e) => {
                              handleAdminGalleryUpload(idx, e.target.files?.[0]);
                              e.target.value = '';
                            }}
                          />
                        </label>
                      </div>
                      <div className="flex-1 min-w-[200px] space-y-2">
                        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                          <input
                            value={g.student_name || ''}
                            onChange={(e) => { const n = [...editing.form.gallery]; n[idx] = { ...n[idx], student_name: e.target.value }; setEditField('gallery', n); }}
                            placeholder="Student Name"
                            className="px-2.5 py-1.5 text-xs bg-white border border-slate-200 rounded-lg font-semibold"
                          />
                          <input
                            value={g.class_or_batch || ''}
                            onChange={(e) => { const n = [...editing.form.gallery]; n[idx] = { ...n[idx], class_or_batch: e.target.value }; setEditField('gallery', n); }}
                            placeholder="Class / Batch"
                            className="px-2.5 py-1.5 text-xs bg-white border border-slate-200 rounded-lg"
                          />
                          <div className="flex gap-1">
                            <select
                              value={g.category || 'Board Topper'}
                              onChange={(e) => { const n = [...editing.form.gallery]; n[idx] = { ...n[idx], category: e.target.value }; setEditField('gallery', n); }}
                              className="flex-1 px-2 py-1.5 text-xs bg-white border border-slate-200 rounded-lg"
                            >
                              {['Board Topper', 'STEM & Olympiad', 'Sports Champion', 'Cultural & Arts', 'Alumni Star', 'Parent Review'].map((c) => (
                                <option key={c} value={c}>{c}</option>
                              ))}
                            </select>
                            <button
                              type="button"
                              onClick={() => setEditField('gallery', editing.form.gallery.filter((_, i) => i !== idx))}
                              className="p-1.5 text-rose-500"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          </div>
                        </div>
                        <input
                          value={g.achievement || ''}
                          onChange={(e) => { const n = [...editing.form.gallery]; n[idx] = { ...n[idx], achievement: e.target.value }; setEditField('gallery', n); }}
                          placeholder="Achievement badge (e.g. 98.8% CBSE Topper)"
                          className="w-full px-2.5 py-1.5 text-xs bg-white border border-slate-200 rounded-lg"
                        />
                        <textarea
                          rows={2}
                          value={g.quote || ''}
                          onChange={(e) => { const n = [...editing.form.gallery]; n[idx] = { ...n[idx], quote: e.target.value }; setEditField('gallery', n); }}
                          placeholder="Student / Parent testimonial..."
                          className="w-full px-2.5 py-1.5 text-xs bg-white border border-slate-200 rounded-lg"
                        />
                      </div>
                    </div>
                  ))}
                </div>
              )}

              {editorTab === 'contact' && (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  {[['phone', 'Phone'], ['whatsapp', 'WhatsApp'], ['email', 'Email'], ['school_hours', 'School Hours'], ['address', 'Address'], ['city', 'City'], ['affiliation_no', 'Affiliation No.'], ['school_code', 'School Code']].map(([k, lbl]) => (
                    <div key={k}>
                      <label className="block text-xs font-semibold text-slate-600 mb-1">{lbl}</label>
                      <input value={editing.form[k] || ''} onChange={(e) => setEditField(k, e.target.value)} className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg" />
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="px-6 py-4 border-t border-slate-200 bg-slate-50 flex flex-wrap items-center justify-between gap-3">
              <div>
                {editing.form.is_published && (
                  <a href={`/school/${editing.form.slug}`} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-200 bg-white text-xs font-semibold text-slate-700">
                    <ExternalLink className="w-3.5 h-3.5" />
                    Preview Live Site
                  </a>
                )}
              </div>
              <div className="flex items-center gap-2">
                <button type="button" disabled={saving} onClick={() => handleSaveWebsite(null)} className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg border border-slate-300 bg-white text-xs font-semibold text-slate-700 hover:bg-slate-100">
                  <Save className="w-3.5 h-3.5" />
                  {saving ? 'Saving...' : 'Save Changes'}
                </button>
                <button type="button" disabled={saving} onClick={() => handleSaveWebsite(true)} className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-brand-600 text-white text-xs font-semibold hover:bg-brand-700 shadow-sm">
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  Save &amp; Publish Website
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ===== SUPER ADMIN SEND WEBSITE LINK EMAIL MODAL ===== */}
      {emailModal && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl shadow-2xl border border-slate-200 w-full max-w-lg overflow-hidden">
            <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between bg-slate-50">
              <div>
                <h2 className="text-base font-bold text-slate-900 flex items-center gap-2"><Mail className="w-4 h-4 text-brand-600" /> Send School Website Link</h2>
                <p className="text-xs text-slate-500">{emailModal.school.school_name}</p>
              </div>
              <button onClick={() => setEmailModal(null)} className="p-1.5 text-slate-400 hover:text-slate-700"><X className="w-5 h-5" /></button>
            </div>
            {!emailModal.result ? (
              <form onSubmit={handleSendEmail} className="p-6 space-y-4">
                <div><label className="block text-xs font-semibold text-slate-600 mb-1">Principal / School Email *</label><input type="email" required value={emailModal.to_email} onChange={(e) => setEmailModal((p) => ({ ...p, to_email: e.target.value }))} className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg" /></div>
                <div><label className="block text-xs font-semibold text-slate-600 mb-1">Subject *</label><input required value={emailModal.subject} onChange={(e) => setEmailModal((p) => ({ ...p, subject: e.target.value }))} className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg" /></div>
                <div><label className="block text-xs font-semibold text-slate-600 mb-1">Personal Note (Optional)</label><textarea rows={3} value={emailModal.custom_message} onChange={(e) => setEmailModal((p) => ({ ...p, custom_message: e.target.value }))} placeholder="Your school domain SSL is active. Share this website link on parent WhatsApp groups!" className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg" /></div>
                <div className="rounded-lg bg-slate-50 border border-slate-200 p-3 text-xs text-slate-600">
                  Link included:{' '}
                  <strong className="font-mono text-brand-700">
                    {emailModal.website.custom_domain && emailModal.website.domain_status === 'verified_ssl'
                      ? `https://${emailModal.website.custom_domain}`
                      : `${window.location.origin}/school/${emailModal.website.slug}`}
                  </strong>
                </div>
                <div className="flex justify-end gap-2">
                  <button type="button" onClick={() => setEmailModal(null)} className="px-4 py-2 rounded-lg border border-slate-200 text-xs font-semibold">Cancel</button>
                  <button type="submit" disabled={sendingEmail} className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-brand-600 text-white text-xs font-semibold hover:bg-brand-700">
                    <Send className="w-3.5 h-3.5" />
                    {sendingEmail ? 'Sending...' : 'Send Website Link Email'}
                  </button>
                </div>
              </form>
            ) : (
              <div className="p-6 space-y-4">
                <div className={`p-3.5 rounded-xl border text-xs ${emailModal.result.smtp_sent ? 'bg-emerald-50 border-emerald-200 text-emerald-800' : 'bg-blue-50 border-blue-200 text-blue-900'}`}>
                  <p className="font-bold flex items-center gap-1.5"><CheckCircle2 className="w-4 h-4" /> {emailModal.result.smtp_sent ? 'Email Dispatched via SMTP!' : 'Delivery Logged & Email Ready'}</p>
                  <p className="mt-1">{emailModal.result.message}</p>
                </div>
                <pre className="whitespace-pre-wrap text-xs bg-slate-50 border border-slate-200 rounded-lg p-3 max-h-48 overflow-y-auto font-sans text-slate-700">{emailModal.result.body}</pre>
                <div className="flex items-center justify-between gap-2">
                  <div className="flex gap-2">
                    <a href={emailModal.result.mailto_url} className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-slate-900 text-white text-xs font-semibold"><Mail className="w-3.5 h-3.5" /> Open Mail Client</a>
                    <button type="button" onClick={() => { navigator.clipboard.writeText(emailModal.result.body); toast.success('Message copied'); }} className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-200 text-xs font-semibold"><Copy className="w-3.5 h-3.5" /> Copy</button>
                  </div>
                  <button type="button" onClick={() => setEmailModal(null)} className="px-4 py-2 rounded-lg bg-brand-600 text-white text-xs font-semibold">Done</button>
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
