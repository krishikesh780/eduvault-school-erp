import { sessionRange } from '../lib/session';
import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  AlertCircle,
  ArrowRight,
  CheckSquare,
  ClipboardList,
  ExternalLink,
  Globe,
  Inbox,
  IndianRupee,
  Megaphone,
  Users,
} from 'lucide-react';
import { toast } from 'sonner';
import { apiFetch } from '../api/client';
import { useAuth } from '../context/AuthContext';
import { useBrandName } from '../lib/brandName';
import { dashboardCopy, pluralCount } from '../lib/dashboardCopy';
import { noticeTypes } from '../lib/noticeCopy';
import { fetchMyFeatures, readCachedFeatures } from '../lib/featureAccess';
import { PageSkeleton } from '../components/ui/Loading';
import FreePlanCard from '../components/FreePlanCard';

const STATUS_BADGE = {
  new: 'bg-blue-50 text-blue-700 border-blue-200',
  reviewed: 'bg-slate-100 text-slate-700 border-slate-200',
  test_scheduled: 'bg-amber-50 text-amber-800 border-amber-200',
  approved: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  enrolled: 'bg-teal-50 text-teal-700 border-teal-200',
  rejected: 'bg-rose-50 text-rose-700 border-rose-200',
};

function inr(n) {
  return `₹${Number(n || 0).toLocaleString('en-IN')}`;
}

// Status chips shared by the admissions board and the enquiries board.
const INQUIRY_BADGE = {
  new: 'bg-sky-50 text-sky-700 border-sky-200',
  contacted: 'bg-amber-50 text-amber-800 border-amber-200',
  converted: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  closed: 'bg-slate-100 text-slate-700 border-slate-200',
};

// First-run checklist: the three things that make a dashboard useful. Status is
// live (website published? a notice exists? an enquiry arrived?), so the block
// teaches the next step instead of showing an empty grid.
function OnboardingChecklist({ copy, website, kpis, access, on }) {
  const rows = [
    {
      key: 'website',
      label: 'Publish your website',
      done: Boolean(website?.is_published),
      to: '/website-setup',
      cta: website?.is_published ? 'Open builder' : 'Set up website',
      visible: on('website'),
    },
    {
      key: 'notices',
      label: copy.edu ? 'Publish a notice' : 'Post an update',
      done: (kpis.total_notices ?? 0) > 0,
      to: '/notices',
      cta: (kpis.total_notices ?? 0) > 0 ? 'Manage updates' : 'Write first post',
      visible: on('notices') && access.notices,
    },
    {
      key: 'inquiries',
      label: 'Start collecting enquiries',
      done: (kpis.total_inquiries ?? 0) > 0,
      to: '/inquiries',
      cta: (kpis.total_inquiries ?? 0) > 0 ? 'Open inbox' : 'View enquiry form',
      visible: on('inquiries') && access.inquiries,
    },
  ].filter((r) => r.visible);

  if (!rows.length) return null;
  return (
    <div className="bg-white rounded-2xl border border-slate-200 p-5">
      <p className="text-sm font-bold text-slate-900">{copy.getStarted}</p>
      <p className="mt-0.5 text-xs text-slate-500">
        Three steps turn this page into a live overview of your {copy.entity.toLowerCase()}.
      </p>
      <div className="mt-3 grid gap-2">
        {rows.map((r) => (
          <div
            key={r.key}
            className="flex items-center justify-between gap-3 rounded-xl border border-slate-200 px-3 py-2.5"
          >
            <div className="flex items-center gap-2 min-w-0">
              <span
                className={`inline-flex h-5 w-5 items-center justify-center rounded-full text-[11px] font-bold ${
                  r.done ? 'bg-emerald-50 text-emerald-700' : 'bg-slate-100 text-slate-400'
                }`}
              >
                {r.done ? '✓' : '•'}
              </span>
              <span className={`text-xs font-semibold truncate ${r.done ? 'text-slate-500' : 'text-slate-800'}`}>
                {r.label}
              </span>
            </div>
            <Link to={r.to} className="shrink-0 text-xs font-semibold text-brand-700 hover:underline">
              {r.cta} →
            </Link>
          </div>
        ))}
      </div>
    </div>
  );
}

function KpiCard({ to, label, icon: Icon, iconCls, value, valueCls, sub, hoverCls }) {
  return (
    <Link
      to={to}
      className={`bg-white rounded-2xl border border-slate-200 p-5 transition ${hoverCls || 'hover:border-brand-300'}`}
    >
      <div className="flex items-center justify-between">
        <span className="text-xs font-semibold text-slate-500">{label}</span>
        <Icon className={`w-4 h-4 ${iconCls || 'text-brand-600'}`} />
      </div>
      <div className={`mt-3 text-2xl font-extrabold ${valueCls || 'text-slate-900'}`}>{value}</div>
      {sub && <p className="mt-1 text-xs text-slate-500">{sub}</p>}
    </Link>
  );
}

export default function DashboardPage() {
  const { school } = useAuth();
  const brandName = useBrandName();
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);
  const [modules, setModules] = useState(() => readCachedFeatures(school?.id));

  useEffect(() => {
    let alive = true;
    setLoading(true);
    setFailed(false);
    apiFetch('/dashboard/summary')
      .then((res) => {
        if (alive) setData(res);
      })
      .catch(() => {
        // A disabled overview module answers 403 — say so instead of spinning.
        if (alive) setFailed(true);
        toast.error('Could not load dashboard summary');
      })
      .finally(() => {
        if (alive) setLoading(false);
      });
    return () => {
      alive = false;
    };
  }, [school?.id]);

  // Registry labels so a Super Admin rename wins over the category wording.
  useEffect(() => {
    if (!school?.id) return undefined;
    let alive = true;
    fetchMyFeatures(false, school.id).then((mods) => {
      if (alive && mods) setModules(mods);
    });
    return () => {
      alive = false;
    };
  }, [school?.id]);

  if (loading) {
    return <PageSkeleton variant="dashboard" />;
  }

  if (failed || !data) {
    return (
      <div className="p-8">
        <div className="mx-auto max-w-md rounded-2xl border border-slate-200 bg-white p-8 text-center">
          <Globe className="w-8 h-8 text-slate-300 mx-auto" />
          <p className="mt-2 text-sm font-semibold text-slate-700">Overview is not available</p>
          <p className="mt-1 text-xs text-slate-500">
            This module is turned off for your {brandName} account, or the page could not load.
          </p>
          <Link to="/website-setup" className="mt-4 inline-block text-xs font-semibold text-brand-700 hover:underline">
            Open My Website →
          </Link>
        </div>
      </div>
    );
  }

  const {
    kpis = {},
    website,
    class_fee_summary = [],
    class_strength = [],
    recent_admissions = [],
    recent_notices = [],
    recent_inquiries = [],
  } = data;
  const features = data.features || {};
  const isAdmin = school?.role === 'super_admin';
  // Server truth: a module can be ON for the tenant while this actor still may
  // not read it (a Notice Board login must not see fees). Default to hidden.
  const access = data.access || {};
  const on = (key) => (features[key] === undefined ? false : Boolean(features[key]));
  const may = (key) => (access[key] === undefined ? isAdmin : Boolean(access[key]));

  const category =
    data.category || school?.business_category || school?.category || 'school';
  const customLabels = {};
  (modules || []).forEach((m) => {
    // Only a Super Admin rename overrides the category wording — the summary's
    // module_labels are registry defaults, and merging them all would flatten
    // "Offers Live" back to a generic "Notice Board".
    if (m?.label_custom && m.label) customLabels[m.module_key] = m.label;
  });
  const copy = dashboardCopy(category, customLabels);
  const dc = copy.cards;
  // Only chip a notice type that belongs to this vertical; a school word such as
  // "Exam" on a gym would be noise, so it is dropped rather than mistranslated.
  const noticeTypeSet = new Set(
    (noticeTypes(category) || []).map((t) => String(t).toLowerCase()),
  );

  // Every card/section below is derived from the modules this tenant has AND
  // what this actor may read.
  const cards = [];
  if (on('students') && may('students')) {
    cards.push({
      key: 'students',
      to: '/students',
      label: dc.students.label,
      icon: Users,
      iconCls: 'text-brand-600',
      value: kpis.total_students ?? 0,
      // Groups come from the directory itself; the fee board is hidden from
      // non-finance staff, so it cannot be the source of the group count.
      sub: dc.students.sub(class_strength.length || class_fee_summary.length),
    });
  }
  if (on('admissions') && may('admissions')) {
    cards.push({
      key: 'admissions',
      to: '/admissions',
      label: dc.admissions.label,
      icon: ClipboardList,
      iconCls: 'text-amber-600',
      value: kpis.total_admissions ?? 0,
      sub: dc.admissions.sub(kpis.pending_admissions),
    });
  }
  if (on('attendance') && may('attendance')) {
    const marked = kpis.marked_today ?? 0;
    cards.push({
      key: 'attendance',
      to: '/attendance',
      label: dc.attendance.label,
      icon: CheckSquare,
      iconCls: 'text-indigo-600',
      value: marked > 0 ? `${kpis.attendance_today_pct ?? 0}%` : '—',
      sub: dc.attendance.sub(kpis.present_today, marked),
    });
  }
  if (on('fees') && may('fees')) {
    cards.push({
      key: 'fees',
      to: '/fees',
      label: dc.fees.label,
      icon: IndianRupee,
      iconCls: 'text-emerald-600',
      value: inr(kpis.total_fee_collected),
      valueCls: 'text-emerald-700',
      sub: dc.fees.sub(kpis.fee_collection_pct, inr(kpis.total_fee_due)),
      hoverCls: 'hover:border-emerald-300',
    });
    cards.push({
      key: 'dues',
      to: '/fees?status=pending',
      label: dc.dues.label,
      icon: AlertCircle,
      iconCls: 'text-rose-600',
      value: inr(kpis.total_fee_pending),
      valueCls: 'text-rose-600',
      sub: dc.dues.sub(),
      hoverCls: 'hover:border-rose-300',
    });
  }
  if (on('inquiries') && may('inquiries')) {
    cards.push({
      key: 'inquiries',
      to: '/inquiries',
      label: dc.inquiries.label,
      icon: Inbox,
      iconCls: 'text-sky-600',
      value: kpis.total_inquiries ?? 0,
      sub: dc.inquiries.sub(kpis.new_inquiries),
      hoverCls: 'hover:border-sky-300',
    });
  }
  if (on('notices') && may('notices')) {
    cards.push({
      key: 'notices',
      to: '/notices',
      label: dc.notices.label,
      icon: Megaphone,
      iconCls: 'text-purple-600',
      // Real public-notice count, not the length of a 4-row preview.
      value: kpis.public_notices ?? 0,
      sub: dc.notices.sub(kpis.total_notices ?? 0),
      hoverCls: 'hover:border-purple-300',
    });
  }

  const showFeeSection = on('fees') && may('fees') && class_fee_summary.length > 0;
  const showAdmissionSection = on('admissions') && may('admissions') && recent_admissions.length > 0;
  const showInquirySection = on('inquiries') && may('inquiries') && recent_inquiries.length > 0;
  const showNoticeSection = on('notices') && may('notices') && recent_notices.length > 0;
  const hasSideBoard = showAdmissionSection || showInquirySection || showNoticeSection;
  const hasBoard = showFeeSection || hasSideBoard;

  return (
    <div className="p-6 max-w-6xl mx-auto space-y-6">
      {/* Clean Header */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-bold text-slate-900 tracking-tight">
            {school?.school_name}
          </h1>
          <p className="text-xs text-slate-500 mt-0.5">
            {copy.edu ? `${copy.session} ${sessionRange()}` : (copy.label || copy.entity)}
            {school?.city ? ` · ${school.city}` : ''}
          </p>
        </div>

        <div className="flex items-center gap-2">
          {!isAdmin && on('website') && (
            <Link
              to="/website-setup"
              className="px-3.5 py-2 rounded-xl border border-slate-200 bg-white text-xs font-semibold text-slate-700 hover:bg-slate-50"
            >
              My Website
            </Link>
          )}
          {website?.is_published && website?.public_url ? (
            <a
              href={website.public_url}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-brand-600 text-white text-xs font-semibold hover:bg-brand-700"
            >
              <ExternalLink className="w-3.5 h-3.5" />
              Visit Website
            </a>
          ) : (
            on('website') && (
              <Link
                to={isAdmin ? '/admin/clients' : '/website-setup'}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-brand-600 text-white text-xs font-semibold hover:bg-brand-700"
              >
                <Globe className="w-3.5 h-3.5" />
                {isAdmin ? 'Manage Websites' : 'Setup Website'}
              </Link>
            )
          )}
        </div>
      </div>

      {/* Proof that the Free tier was activated automatically at signup. */}
      {!isAdmin && (school?.plan_code || '').toLowerCase() === 'free' && <FreePlanCard />}

      {/* Dynamic KPI cards — only enabled modules render */}
      {cards.length > 0 && (
        <div
          data-tour="overview-kpis"
          className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4"
        >
          {cards.map(({ key, ...card }) => (
            <KpiCard key={key} {...card} />
          ))}
        </div>
      )}

      {cards.length === 0 && !(on('website') || on('notices') || on('inquiries')) && (
        <div className="bg-white rounded-2xl border border-slate-200 p-10 text-center">
          <Globe className="w-8 h-8 text-slate-300 mx-auto" />
          <p className="mt-2 text-sm font-semibold text-slate-700">{copy.empty.title}</p>
          <p className="mt-1 text-xs text-slate-500">
            Your {brandName} administrator will enable the modules for your{' '}
            {copy.entity.toLowerCase()} shortly.
          </p>
        </div>
      )}

      {/* First-run: modules may be on (website + notices + enquiries) while the
          KPI grid is empty for this actor — show the next useful step instead. */}
      {!hasBoard && (
        <OnboardingChecklist
          copy={copy}
          website={website}
          kpis={kpis}
          access={access}
          on={on}
        />
      )}

      {/* Main boards — each section appears only when its module is enabled */}
      {hasBoard && (
        <div className={`grid grid-cols-1 gap-6 ${showFeeSection && hasSideBoard ? 'lg:grid-cols-12' : ''}`}>
          {showFeeSection && (
            <div className={`${hasSideBoard ? 'lg:col-span-7' : ''} bg-white rounded-2xl border border-slate-200 overflow-hidden`}>
              <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between">
                <div>
                  <h2 className="text-sm font-bold text-slate-900">{copy.sections.fees}</h2>
                  <p className="text-[11px] text-slate-500">{copy.sections.feesHint}</p>
                </div>
                <Link to="/fees" className="inline-flex items-center gap-1 text-xs font-semibold text-brand-700 hover:underline">
                  Full Ledger <ArrowRight className="w-3.5 h-3.5" />
                </Link>
              </div>
              <div className="divide-y divide-slate-100">
                {class_fee_summary.slice(0, 7).map((c) => (
                  <Link
                    key={c.class_name}
                    to={`/fees?class=${encodeURIComponent(c.class_name)}`}
                    className="px-5 py-3.5 block hover:bg-slate-50/70 transition"
                  >
                    <div className="flex items-center justify-between gap-3 text-xs">
                      <div className="flex items-center gap-2">
                        <span className="font-bold text-slate-900">{c.class_name}</span>
                        <span className="text-[11px] text-slate-500">({pluralCount(c.student_count, copy.audiencePlural)})</span>
                      </div>
                      <div className="flex items-center gap-3">
                        <span className="font-semibold text-emerald-700">Paid {inr(c.total_collected)}</span>
                        <span className="font-semibold text-rose-600">Due {inr(c.total_pending)}</span>
                      </div>
                    </div>
                    <div className="mt-2 flex items-center gap-2.5">
                      <div className="flex-1 h-1.5 rounded-full bg-slate-100 overflow-hidden">
                        <div
                          className={`h-full rounded-full ${c.collection_pct >= 80 ? 'bg-emerald-500' : c.collection_pct >= 40 ? 'bg-amber-500' : 'bg-rose-500'}`}
                          style={{ width: `${c.collection_pct}%` }}
                        />
                      </div>
                      <span className="text-[11px] font-bold text-slate-600 w-9 text-right">{c.collection_pct}%</span>
                    </div>
                  </Link>
                ))}
              </div>
            </div>
          )}

          {hasSideBoard && (
            <div className={`${showFeeSection ? 'lg:col-span-5' : ''} space-y-6`}>
              {showAdmissionSection && (
                <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden">
                  <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between">
                    <h2 className="text-sm font-bold text-slate-900">{copy.sections.admissions}</h2>
                    <Link to="/admissions" className="text-xs font-semibold text-brand-700 hover:underline">
                      View All
                    </Link>
                  </div>
                  <div className="divide-y divide-slate-100">
                    {recent_admissions.slice(0, 6).map((a) => (
                      <div key={a.id} className="px-5 py-3.5 flex items-center justify-between gap-3">
                        <div className="min-w-0">
                          <p className="text-sm font-semibold text-slate-900 truncate">{a.student_name}</p>
                          <p className="text-xs text-slate-500 truncate">
                            {a.applying_class} · {a.parent_name} ({a.phone})
                          </p>
                        </div>
                        <span
                          className={`px-2.5 py-0.5 rounded-full text-[11px] font-semibold border capitalize shrink-0 ${
                            STATUS_BADGE[a.status] || 'bg-slate-100 text-slate-700 border-slate-200'
                          }`}
                        >
                          {String(a.status || '').replace('_', ' ')}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {showInquirySection && (
                <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden">
                  <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between">
                    <div>
                      <h2 className="text-sm font-bold text-slate-900">{copy.sections.inquiries}</h2>
                      <p className="text-[11px] text-slate-500">{copy.sections.inquiriesHint}</p>
                    </div>
                    <Link to="/inquiries" className="text-xs font-semibold text-brand-700 hover:underline">
                      Open inbox
                    </Link>
                  </div>
                  <div className="divide-y divide-slate-100">
                    {recent_inquiries.slice(0, 5).map((q) => (
                      <Link
                        key={q.id}
                        to="/inquiries"
                        className="px-5 py-3 flex items-start justify-between gap-3 hover:bg-slate-50/70 transition"
                      >
                        <div className="min-w-0">
                          <p className="text-xs font-semibold text-slate-900 truncate">
                            {q.name || 'Website enquiry'}
                          </p>
                          <p className="text-[11px] text-slate-500 truncate">
                            {q.phone || q.email}
                            {q.message ? ` · ${q.message}` : ''}
                          </p>
                        </div>
                        <span
                          className={`shrink-0 rounded-full border px-2 py-0.5 text-[10px] font-semibold capitalize ${
                            INQUIRY_BADGE[q.status] || 'bg-slate-100 text-slate-700 border-slate-200'
                          }`}
                        >
                          {String(q.status || 'new').replace('_', ' ')}
                        </span>
                      </Link>
                    ))}
                  </div>
                </div>
              )}

              {showNoticeSection && (
                <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden">
                  <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between">
                    <h2 className="text-sm font-bold text-slate-900">{copy.sections.notices}</h2>
                    <Link to="/notices" className="text-xs font-semibold text-brand-700 hover:underline">
                      Manage
                    </Link>
                  </div>
                  <div className="divide-y divide-slate-100">
                    {recent_notices.slice(0, 4).map((n) => (
                      <div key={n.id} className="px-5 py-3 flex items-center justify-between gap-3">
                        <p className="text-xs font-semibold text-slate-800 truncate">{n.title}</p>
                        {noticeTypeSet.has(String(n.category || '').toLowerCase()) && (
                          <span className="shrink-0 rounded-full border border-slate-200 bg-slate-50 px-2 py-0.5 text-[10px] font-semibold text-slate-600">
                            {n.category}
                          </span>
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
