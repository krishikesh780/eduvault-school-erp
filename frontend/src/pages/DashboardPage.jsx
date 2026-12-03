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

  useEffect(() => {
    apiFetch('/dashboard/summary')
      .then(setData)
      .catch(() => toast.error('Could not load dashboard summary'))
      .finally(() => setLoading(false));
  }, []);

  if (loading || !data) {
    return <div className="p-8 text-sm text-slate-500">Loading...</div>;
  }

  const { kpis = {}, website, class_fee_summary = [], recent_admissions = [], recent_notices = [] } = data;
  const features = data.features || {};
  const on = (key) => (features[key] === undefined ? true : Boolean(features[key]));
  const isAdmin = school?.role === 'super_admin';

  // Every card/section below is derived from the modules this tenant actually has.
  const cards = [];
  if (on('students')) {
    cards.push({
      key: 'students',
      to: '/students',
      label: 'Enrolled Students',
      icon: Users,
      iconCls: 'text-brand-600',
      value: kpis.total_students ?? 0,
      sub: `${class_fee_summary.length || 0} active classes`,
    });
  }
  if (on('admissions')) {
    cards.push({
      key: 'admissions',
      to: '/admissions',
      label: 'Admissions',
      icon: ClipboardList,
      iconCls: 'text-amber-600',
      value: kpis.total_admissions ?? 0,
      sub: `${kpis.pending_admissions ?? 0} active · Online & offline desk`,
    });
  }
  if (on('attendance')) {
    cards.push({
      key: 'attendance',
      to: '/attendance',
      label: 'Attendance Today',
      icon: CheckSquare,
      iconCls: 'text-indigo-600',
      value: `${kpis.attendance_today_pct ?? 0}%`,
      sub: `${kpis.present_today ?? 0} present of ${kpis.marked_today ?? 0} marked`,
    });
  }
  if (on('fees')) {
    cards.push({
      key: 'fees',
      to: '/fees',
      label: 'Fees Collected',
      icon: IndianRupee,
      iconCls: 'text-emerald-600',
      value: inr(kpis.total_fee_collected),
      valueCls: 'text-emerald-700',
      sub: `${kpis.fee_collection_pct ?? 0}% of ${inr(kpis.total_fee_due)} billed`,
      hoverCls: 'hover:border-emerald-300',
    });
    cards.push({
      key: 'dues',
      to: '/fees?status=pending',
      label: 'Pending Dues',
      icon: AlertCircle,
      iconCls: 'text-rose-600',
      value: inr(kpis.total_fee_pending),
      valueCls: 'text-rose-600',
      sub: 'Track class-wise dues →',
      hoverCls: 'hover:border-rose-300',
    });
  }
  if (on('inquiries')) {
    cards.push({
      key: 'inquiries',
      to: '/inquiries',
      label: 'Website Inquiries',
      icon: Inbox,
      iconCls: 'text-sky-600',
      value: kpis.total_inquiries ?? 0,
      sub: `${kpis.new_inquiries ?? 0} new awaiting follow-up`,
      hoverCls: 'hover:border-sky-300',
    });
  }
  if (on('notices')) {
    cards.push({
      key: 'notices',
      to: '/notices',
      label: 'Notices Live',
      icon: Megaphone,
      iconCls: 'text-purple-600',
      value: recent_notices.filter((n) => n.is_public).length,
      sub: 'Published on your website',
      hoverCls: 'hover:border-purple-300',
    });
  }

  const showFeeSection = on('fees') && class_fee_summary.length > 0;
  const showAdmissionSection = on('admissions') && recent_admissions.length > 0;
  const showNoticeSection = on('notices') && recent_notices.length > 0;
  const hasBoard = showFeeSection || showAdmissionSection || showNoticeSection;

  return (
    <div className="p-6 max-w-6xl mx-auto space-y-6">
      {/* Clean Header */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-bold text-slate-900 tracking-tight">
            {school?.school_name}
          </h1>
          <p className="text-xs text-slate-500 mt-0.5">
            Session {sessionRange()}{school?.city ? ` · ${school.city}` : ''}
          </p>
        </div>

        <div className="flex items-center gap-2">
          {!isAdmin && on('website') && (
            <Link
              to="/website-setup"
              className="px-3.5 py-2 rounded-xl border border-slate-200 bg-white text-xs font-semibold text-slate-700 hover:bg-slate-50"
            >
              Website Settings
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

      {/* Dynamic KPI cards — only enabled modules render */}
      {cards.length > 0 && (
        <div
          data-tour="overview-kpis"
          className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4"
        >
          {cards.map((c) => (
            <KpiCard key={c.key} {...c} />
          ))}
        </div>
      )}

      {cards.length === 0 && (
        <div className="bg-white rounded-2xl border border-slate-200 p-10 text-center">
          <Globe className="w-8 h-8 text-slate-300 mx-auto" />
          <p className="mt-2 text-sm font-semibold text-slate-700">No modules enabled yet</p>
          <p className="mt-1 text-xs text-slate-500">
            Your {brandName} administrator will enable the modules for your campus shortly.
          </p>
        </div>
      )}

      {/* Modules just enabled but with no data yet — guide the first action */}
      {cards.length > 0 && !hasBoard && (
        <div className="bg-white rounded-2xl border border-slate-200 p-6">
          <p className="text-sm font-semibold text-slate-800">Get started</p>
          <div className="mt-3 flex flex-wrap gap-2">
            {on('admissions') && (
              <Link to="/admissions" className="rounded-xl border border-slate-200 px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50">
                Add first admission →
              </Link>
            )}
            {on('fees') && (
              <Link to="/fees" className="rounded-xl border border-slate-200 px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50">
                Configure fee heads →
              </Link>
            )}
            {on('students') && (
              <Link to="/students" className="rounded-xl border border-slate-200 px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50">
                Enroll students →
              </Link>
            )}
            {on('notices') && (
              <Link to="/notices" className="rounded-xl border border-slate-200 px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50">
                Publish a notice →
              </Link>
            )}
            {on('website') && (
              <Link to="/website-setup" className="rounded-xl border border-slate-200 px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50">
                Set up your website →
              </Link>
            )}
          </div>
        </div>
      )}

      {/* Main boards — each section appears only when its module is enabled */}
      {hasBoard && (
        <div className={`grid grid-cols-1 gap-6 ${showFeeSection && (showAdmissionSection || showNoticeSection) ? 'lg:grid-cols-12' : ''}`}>
          {showFeeSection && (
            <div className={`${showAdmissionSection || showNoticeSection ? 'lg:col-span-7' : ''} bg-white rounded-2xl border border-slate-200 overflow-hidden`}>
              <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between">
                <div>
                  <h2 className="text-sm font-bold text-slate-900">Class-Wise Fee Collection</h2>
                  <p className="text-[11px] text-slate-500">Paid vs Pending breakdown across classes</p>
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
                        <span className="text-[11px] text-slate-500">({c.student_count} students)</span>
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

          {(showAdmissionSection || showNoticeSection) && (
            <div className={`${showFeeSection ? 'lg:col-span-5' : ''} space-y-6`}>
              {showAdmissionSection && (
                <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden">
                  <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between">
                    <h2 className="text-sm font-bold text-slate-900">Recent Admissions</h2>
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

              {showNoticeSection && (
                <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden">
                  <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between">
                    <h2 className="text-sm font-bold text-slate-900">Latest Notices</h2>
                    <Link to="/notices" className="text-xs font-semibold text-brand-700 hover:underline">
                      Manage
                    </Link>
                  </div>
                  <div className="divide-y divide-slate-100">
                    {recent_notices.slice(0, 4).map((n) => (
                      <div key={n.id} className="px-5 py-3 flex items-center justify-between gap-3">
                        <p className="text-xs font-semibold text-slate-800 truncate">{n.title}</p>
                        <span className="shrink-0 rounded-full border border-slate-200 bg-slate-50 px-2 py-0.5 text-[10px] font-semibold text-slate-600">
                          {n.category}
                        </span>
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
