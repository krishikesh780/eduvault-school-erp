import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  ArrowRight,
  CheckCircle2,
  Clock,
  LogOut,
  Mail,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  XCircle,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useBrandName } from '../lib/brandName';
import { BrandMark } from '../components/BrandLogo';

const SUPPORT_EMAIL = 'admin@selectionaim.com';
const SUPPORT_PHONE = '9795298080';

const COPY = {
  pending: {
    icon: Clock,
    tone: 'amber',
    title: 'Your school is under review',
    body:
      'Thanks for registering. Our platform team verifies every school before unlocking the ERP, website builder and admissions modules.',
  },
  rejected: {
    icon: XCircle,
    tone: 'rose',
    title: 'Registration not approved',
    body:
      'This school registration could not be verified. Reply to the note below or contact our team and we will help you re-apply.',
  },
  suspended: {
    icon: ShieldAlert,
    tone: 'gray',
    title: 'Account suspended',
    body:
      'Access to this campus has been paused by the platform team. Contact support to restore it.',
  },
};

export default function PendingApprovalPage() {
  const { school, logout, refreshSession } = useAuth();
  const brandName = useBrandName();
  const navigate = useNavigate();
  const [checking, setChecking] = useState(false);
  const [checkedAt, setCheckedAt] = useState(null);

  const status = (school?.status || 'pending').toLowerCase();
  const copy = COPY[status] || COPY.pending;
  const Icon = copy.icon;

  // Auto-unlock: the moment an admin approves, the dashboard opens itself.
  useEffect(() => {
    let alive = true;
    const tick = async () => {
      const me = await refreshSession();
      if (alive && me && (me.status || 'active') === 'active' && me.role !== 'super_admin') {
        navigate('/dashboard', { replace: true });
      }
    };
    const id = setInterval(tick, 25000);
    return () => {
      alive = false;
      clearInterval(id);
    };
  }, [navigate, refreshSession]);

  async function checkNow() {
    setChecking(true);
    const me = await refreshSession();
    setCheckedAt(new Date());
    setChecking(false);
    if (me && (me.status || 'active') === 'active' && me.role !== 'super_admin') {
      navigate('/dashboard', { replace: true });
    }
  }

  const tone = {
    amber: { ring: 'bg-amber-50 text-amber-600 border-amber-200', dot: 'bg-amber-500' },
    rose: { ring: 'bg-rose-50 text-rose-600 border-rose-200', dot: 'bg-rose-500' },
    gray: { ring: 'bg-gray-100 text-gray-500 border-gray-200', dot: 'bg-gray-400' },
  }[copy.tone];

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 flex flex-col">
      <header className="border-b border-slate-200 bg-white">
        <div className="mx-auto flex h-16 w-full max-w-5xl items-center justify-between px-4 sm:px-6">
          <div className="flex items-center gap-2.5">
            <span className="flex h-9 w-9 items-center justify-center overflow-hidden rounded-lg shadow-sm">
              <BrandMark className="h-9 w-9" />
            </span>
            <span className="leading-tight">
              <span className="block text-base font-bold text-[#1D2B4F]">{brandName}</span>
              <span className="block text-[10px] font-semibold tracking-wide text-[#EE6330]">
                by SELECTION AIM
              </span>
            </span>
          </div>
          <button
            type="button"
            onClick={() => {
              logout();
              navigate('/login', { replace: true });
            }}
            className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-600 transition hover:text-[#EE6330]"
          >
            <LogOut className="h-3.5 w-3.5" /> Sign out
          </button>
        </div>
      </header>

      <main className="flex flex-1 items-center justify-center px-4 py-10">
        <div className="w-full max-w-2xl overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xl">
          <div className="border-b border-slate-100 bg-[#1D2B4F] px-6 py-6 text-white sm:px-8">
            <div className="flex items-start gap-3">
              <span className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-full border ${tone.ring}`}>
                <Icon className="h-5 w-5" />
              </span>
              <div className="min-w-0">
                <p className="text-[10px] font-bold uppercase tracking-widest text-amber-300">
                  {status === 'pending' ? 'Approval pending' : status === 'rejected' ? 'Not approved' : 'Suspended'}
                </p>
                <h1 className="mt-1 text-lg font-black leading-snug sm:text-xl">{copy.title}</h1>
                <p className="mt-1 truncate text-xs text-white/70">
                  {school?.school_name}
                  {school?.email ? ` · ${school.email}` : ''}
                </p>
              </div>
            </div>
          </div>

          <div className="px-6 py-5 sm:px-8">
            <p className="text-xs leading-relaxed text-slate-600">{copy.body}</p>

            {school?.review_note && (
              <div className="mt-4 rounded-lg border border-rose-200 bg-rose-50 px-3.5 py-2.5">
                <p className="text-[10px] font-bold uppercase tracking-wide text-rose-700">Reviewer note</p>
                <p className="mt-1 text-[11px] leading-relaxed text-rose-700">{school.review_note}</p>
              </div>
            )}

            <div className="mt-5 space-y-3">
              {[
                {
                  title: 'Account created',
                  desc: 'Your school details are saved securely.',
                  done: true,
                },
                {
                  title: 'Platform verification',
                  desc: 'Our team checks affiliation, contact and domain details.',
                  done: status === 'active',
                  active: status === 'pending',
                },
                {
                  title: 'Full access unlocked',
                  desc: 'Admissions, attendance, fees, notices and the AI website builder.',
                  done: status === 'active',
                },
              ].map((step) => (
                <div key={step.title} className="flex items-start gap-3">
                  <span
                    className={`mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full ${
                      step.done
                        ? 'bg-emerald-100 text-emerald-600'
                        : step.active
                        ? 'bg-amber-100 text-amber-600'
                        : 'bg-slate-100 text-slate-400'
                    }`}
                  >
                    {step.done ? (
                      <CheckCircle2 className="h-3.5 w-3.5" />
                    ) : step.active ? (
                      <Clock className="h-3.5 w-3.5" />
                    ) : (
                      <ShieldCheck className="h-3.5 w-3.5" />
                    )}
                  </span>
                  <div className="min-w-0">
                    <p className="text-[11px] font-bold text-slate-800">{step.title}</p>
                    <p className="text-[11px] leading-relaxed text-slate-500">{step.desc}</p>
                  </div>
                </div>
              ))}
            </div>

            <div className="mt-6 flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={checkNow}
                disabled={checking}
                className="inline-flex items-center gap-1.5 rounded-lg bg-gradient-to-r from-[#F59E0B] to-[#EE6330] px-4 py-2 text-xs font-bold text-white shadow-sm transition hover:opacity-95 disabled:opacity-60"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${checking ? 'animate-spin' : ''}`} />
                {checking ? 'Checking…' : 'Check status'}
              </button>
              <a
                href={`mailto:${SUPPORT_EMAIL}?subject=${encodeURIComponent(
                  `School approval — ${school?.school_name || ''}`
                )}`}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                <Mail className="h-3.5 w-3.5" /> Contact support
              </a>
              <span className="text-[10px] text-slate-400">
                {checkedAt
                  ? `Checked at ${checkedAt.toLocaleTimeString()}`
                  : 'Auto-checks every 25 seconds'}
              </span>
            </div>

            <p className="mt-5 border-t border-slate-100 pt-3 text-[10px] leading-relaxed text-slate-400">
              Need faster verification? Email {SUPPORT_EMAIL} or call {SUPPORT_PHONE} with your
              affiliation number and a school contact number.{' '}
              <ArrowRight className="inline h-3 w-3" />
            </p>
          </div>
        </div>
      </main>

      <footer className="py-4 text-center text-[11px] text-slate-400">
        © {new Date().getFullYear()} {brandName} · Powered by SELECTION AIM
      </footer>
    </div>
  );
}
