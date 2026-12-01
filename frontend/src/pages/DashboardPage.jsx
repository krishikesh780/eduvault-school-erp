import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  AlertCircle,
  ArrowRight,
  ClipboardList,
  ExternalLink,
  Globe,
  IndianRupee,
  Users,
} from 'lucide-react';
import { toast } from 'sonner';
import { apiFetch } from '../api/client';
import { useAuth } from '../context/AuthContext';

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

export default function DashboardPage() {
  const { school } = useAuth();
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

  const { kpis, website, class_fee_summary = [], recent_admissions = [] } = data;
  const isAdmin = school?.role === 'super_admin';

  return (
    <div className="p-6 max-w-6xl mx-auto space-y-6">
      {/* Clean Header */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-bold text-slate-900 tracking-tight">
            {school?.school_name}
          </h1>
          <p className="text-xs text-slate-500 mt-0.5">
            Session 2026–27{school?.city ? ` · ${school.city}` : ''}
          </p>
        </div>

        <div className="flex items-center gap-2">
          {!isAdmin && (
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
            <Link
              to={isAdmin ? '/admin/clients' : '/website-setup'}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-brand-600 text-white text-xs font-semibold hover:bg-brand-700"
            >
              <Globe className="w-3.5 h-3.5" />
              {isAdmin ? 'Manage Websites' : 'Setup Website'}
            </Link>
          )}
        </div>
      </div>

      {/* 4 Clean Executive KPI Cards */}
      <div data-tour="overview-kpis" className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <Link to="/fees" className="bg-white rounded-2xl border border-slate-200 p-5 hover:border-brand-300 transition">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-slate-500">Enrolled Students</span>
            <Users className="w-4 h-4 text-brand-600" />
          </div>
          <div className="mt-3 text-2xl font-extrabold text-slate-900">{kpis.total_students}</div>
          <p className="mt-1 text-xs text-slate-500">{class_fee_summary.length} active classes</p>
        </Link>

        <Link to="/admissions" className="bg-white rounded-2xl border border-slate-200 p-5 hover:border-brand-300 transition">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-slate-500">Admissions</span>
            <ClipboardList className="w-4 h-4 text-amber-600" />
          </div>
          <div className="mt-3 flex items-baseline gap-2">
            <span className="text-2xl font-extrabold text-slate-900">{kpis.total_admissions}</span>
            <span className="text-xs font-medium text-amber-700">{kpis.pending_admissions} active</span>
          </div>
          <p className="mt-1 text-xs text-slate-500">Online &amp; offline desk</p>
        </Link>

        <Link to="/fees" className="bg-white rounded-2xl border border-slate-200 p-5 hover:border-brand-300 transition">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-slate-500">Fees Collected</span>
            <IndianRupee className="w-4 h-4 text-emerald-600" />
          </div>
          <div className="mt-3 text-2xl font-extrabold text-emerald-700">{inr(kpis.total_fee_collected)}</div>
          <p className="mt-1 text-xs text-slate-500">
            {kpis.fee_collection_pct}% of {inr(kpis.total_fee_due)} billed
          </p>
        </Link>

        <Link to="/fees?status=pending" className="bg-white rounded-2xl border border-slate-200 p-5 hover:border-rose-300 transition">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-slate-500">Pending Dues</span>
            <AlertCircle className="w-4 h-4 text-rose-600" />
          </div>
          <div className="mt-3 text-2xl font-extrabold text-rose-600">{inr(kpis.total_fee_pending)}</div>
          <p className="mt-1 text-xs text-slate-500">Track class-wise dues →</p>
        </Link>
      </div>

      {/* Main 2-Column Content */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Left: Class-Wise Fee Collection Summary */}
        <div className="lg:col-span-7 bg-white rounded-2xl border border-slate-200 overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between">
            <div>
              <h2 className="text-sm font-bold text-slate-900">Class-Wise Fee Collection</h2>
              <p className="text-[11px] text-slate-500">Paid vs Pending breakdown across classes</p>
            </div>
            <Link to="/fees" className="inline-flex items-center gap-1 text-xs font-semibold text-brand-700 hover:underline">
              Full Ledger <ArrowRight className="w-3.5 h-3.5" />
            </Link>
          </div>
          {class_fee_summary.length === 0 ? (
            <div className="p-8 text-center text-xs text-slate-400">No class fee records yet.</div>
          ) : (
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
          )}
        </div>

        {/* Right: Recent Admissions */}
        <div className="lg:col-span-5 bg-white rounded-2xl border border-slate-200 overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between">
            <h2 className="text-sm font-bold text-slate-900">Recent Admissions</h2>
            <Link to="/admissions" className="text-xs font-semibold text-brand-700 hover:underline">
              View All
            </Link>
          </div>
          {recent_admissions.length === 0 ? (
            <div className="p-8 text-center text-xs text-slate-400">No applications yet.</div>
          ) : (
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
                    {a.status.replace('_', ' ')}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
