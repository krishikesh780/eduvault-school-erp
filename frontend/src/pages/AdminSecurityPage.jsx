import React, { useEffect, useMemo, useState } from 'react';
import { Navigate, useNavigate } from 'react-router-dom';
import {
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  Copy,
  Database,
  Fingerprint,
  History,
  KeyRound,
  Loader2,
  Lock,
  LogOut,
  RefreshCw,
  ShieldCheck,
  ShieldAlert,
  XCircle,
} from 'lucide-react';
import { toast } from 'sonner';
import { apiFetch } from '../api/client';
import { useAuth } from '../context/AuthContext';
import { Skeleton } from '../components/ui/Loading';

const GRACE_OPTIONS = [
  { value: 1, label: '1 hour (strict)' },
  { value: 24, label: '24 hours (recommended)' },
  { value: 72, label: '3 days' },
  { value: 168, label: '7 days (slow rollout)' },
];

function scoreTone(score) {
  if (score >= 85) return { ring: 'text-emerald-500', chip: 'bg-emerald-50 text-emerald-700 border-emerald-200', word: 'Protected' };
  if (score >= 60) return { ring: 'text-amber-500', chip: 'bg-amber-50 text-amber-700 border-amber-200', word: 'Mostly protected' };
  return { ring: 'text-rose-500', chip: 'bg-rose-50 text-rose-700 border-rose-200', word: 'Needs attention' };
}

const STATUS_ICON = {
  ok: <CheckCircle2 className="w-4 h-4 text-emerald-500" />,
  warn: <AlertTriangle className="w-4 h-4 text-amber-500" />,
  fail: <XCircle className="w-4 h-4 text-rose-500" />,
};

const ACTION_LABEL = {
  rotate_signing_key: 'Rotate key',
  rotate_db_password: 'Rotate password',
  sign_out_everyone: 'Sign out everyone',
  open_team: 'Fix accounts',
};

function Card({ children, className = '' }) {
  return <div className={`bg-white border border-orange-100 rounded-2xl p-5 shadow-sm ${className}`}>{children}</div>;
}

function StatusPill({ status }) {
  const map = {
    active: 'bg-emerald-50 text-emerald-700 border-emerald-200',
    grace: 'bg-amber-50 text-amber-700 border-amber-200',
    retired: 'bg-gray-100 text-gray-500 border-gray-200',
  };
  return (
    <span className={`px-2 py-0.5 rounded-full border text-[10px] font-bold uppercase tracking-wide ${map[status] || map.retired}`}>
      {status}
    </span>
  );
}

export default function AdminSecurityPage() {
  const { hasPermission } = useAuth();
  const navigate = useNavigate();
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState('');
  const [openCheck, setOpenCheck] = useState('');
  const [grace, setGrace] = useState(24);
  const [rotatePwd, setRotatePwd] = useState('');
  const [dbForm, setDbForm] = useState({ password: '', url: '', tested: null, message: '' });
  const [sessionPwd, setSessionPwd] = useState('');

  const isPlatform = hasPermission('platform.security.manage');
  // Rotating keys is a security action; viewing the audit log needs audit.read.
  const canManage = isPlatform || hasPermission('audit.read');

  async function load() {
    setLoading(true);
    try {
      const res = await apiFetch('/admin/security/overview');
      setData(res);
      if (res?.grace_hours) setGrace(res.grace_hours);
    } catch (err) {
      toast.error(err.message || 'Could not load security status');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    if (canManage) load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [canManage]);

  const checks = data?.checks || [];
  const failing = useMemo(() => checks.filter((c) => c.status !== 'ok'), [checks]);
  const tone = scoreTone(data?.score || 0);

  if (!canManage) return <Navigate to="/dashboard" replace />;

  async function rotateKey() {
    if (rotatePwd.length < 4) {
      toast.error('Enter your own login password to confirm.');
      return;
    }
    setBusy('rotate');
    try {
      const res = await apiFetch('/admin/security/keys/rotate', {
        method: 'POST',
        body: JSON.stringify({ password: rotatePwd, grace_hours: Number(grace), note: 'Manual rotation' }),
      });
      toast.success(res.message || 'New key is live');
      setRotatePwd('');
      await load();
    } catch (err) {
      toast.error(err.message || 'Rotation failed');
    } finally {
      setBusy('');
    }
  }

  async function retireKey(keyId) {
    if (!rotatePwd) {
      toast.error('Enter your own login password first (in the rotation box).');
      return;
    }
    setBusy(`retire-${keyId}`);
    try {
      const res = await apiFetch(`/admin/security/keys/${keyId}/retire`, {
        method: 'POST',
        body: JSON.stringify({ password: rotatePwd }),
      });
      toast.success(res.message || 'Key retired');
      await load();
    } catch (err) {
      toast.error(err.message || 'Could not retire key');
    } finally {
      setBusy('');
    }
  }

  async function signOutEveryone() {
    if (!sessionPwd) {
      toast.error('Enter your own login password to confirm.');
      return;
    }
    setBusy('sessions');
    try {
      const res = await apiFetch('/admin/security/sign-out-everyone', {
        method: 'POST',
        body: JSON.stringify({ password: sessionPwd }),
      });
      toast.success(res.message || 'Sessions cleared');
      setSessionPwd('');
      await load();
    } catch (err) {
      toast.error(err.message || 'Could not clear sessions');
    } finally {
      setBusy('');
    }
  }

  async function testDb() {
    if (!dbForm.url.trim()) {
      toast.error('Paste the new connection link from Supabase first.');
      return;
    }
    setBusy('db-test');
    try {
      const res = await apiFetch('/admin/security/database/test', {
        method: 'POST',
        body: JSON.stringify({ database_url: dbForm.url.trim() }),
      });
      setDbForm((f) => ({ ...f, tested: res.ok, message: res.message }));
      if (res.ok) toast.success('Connection works — safe to switch');
      else toast.error(res.message || 'Connection failed');
    } catch (err) {
      setDbForm((f) => ({ ...f, tested: false, message: err.message }));
      toast.error(err.message || 'Test failed');
    } finally {
      setBusy('');
    }
  }

  async function applyDb() {
    if (!dbForm.password) {
      toast.error('Enter your own login password to confirm.');
      return;
    }
    setBusy('db-apply');
    try {
      const res = await apiFetch('/admin/security/database/apply', {
        method: 'POST',
        body: JSON.stringify({ password: dbForm.password, database_url: dbForm.url.trim() }),
      });
      toast.success(res.message || 'Saved');
      setDbForm({ password: '', url: '', tested: null, message: '' });
      await load();
    } catch (err) {
      toast.error(err.message || 'Could not apply the new password');
    } finally {
      setBusy('');
    }
  }

  function runAction(action) {
    if (action === 'open_team') {
      navigate('/admin/settings');
      return;
    }
    if (action === 'rotate_signing_key') {
      document.getElementById('signing-key-card')?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      document.getElementById('rotate-password')?.focus();
      return;
    }
    if (action === 'rotate_db_password') {
      document.getElementById('database-card')?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      document.getElementById('db-url')?.focus();
      return;
    }
    if (action === 'sign_out_everyone') {
      document.getElementById('sessions-card')?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      document.getElementById('session-password')?.focus();
    }
  }

  return (
    <div className="p-6 max-w-6xl mx-auto space-y-5">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-4 bg-white border border-orange-100 rounded-2xl p-5 shadow-sm">
        <div className="flex items-center gap-4">
          <div className="relative w-16 h-16 shrink-0">
            <svg viewBox="0 0 36 36" className="w-16 h-16 -rotate-90">
              <circle cx="18" cy="18" r="15.5" fill="none" stroke="#FDEBD3" strokeWidth="3.5" />
              <circle
                cx="18"
                cy="18"
                r="15.5"
                fill="none"
                stroke="currentColor"
                strokeWidth="3.5"
                strokeLinecap="round"
                className={tone.ring}
                strokeDasharray={`${((data?.score || 0) / 100) * 97.4} 97.4`}
              />
            </svg>
            <span className="absolute inset-0 flex items-center justify-center text-sm font-bold text-[#1D2B4F]">
              {loading ? '–' : `${data?.score || 0}%`}
            </span>
          </div>
          <div>
            <h1 className="text-xl font-bold text-[#1D2B4F] flex items-center gap-2">
              <ShieldCheck className="w-5 h-5 text-[#EE6330]" />
              Security &amp; Audit
            </h1>
            <p className="text-xs text-gray-500 mt-0.5">
              {tone.word} · {' '}
              {failing.length ? `${failing.length} item(s) need attention` : 'nothing to fix right now'}
            </p>
            <p className="text-[11px] text-gray-400 mt-1">
              Everything on this page is one click. No developer or code change needed.
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={load}
          className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full border border-orange-200 bg-[#FFFDF9] text-xs font-semibold text-[#1D2B4F] hover:bg-[#FFF7ED] hover:text-[#EE6330] transition"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          Re-check
        </button>
      </div>

      {/* Health checklist */}
      <Card>
        <h2 className="text-sm font-bold text-[#1D2B4F] flex items-center gap-2 mb-1">
          <ShieldAlert className="w-4 h-4 text-[#EE6330]" />
          Safety checklist
        </h2>
        <p className="text-xs text-gray-500 mb-4">
          Green means safe. Amber means “do it soon”. Red means “do it before real clients sign in”.
        </p>
        <div className="space-y-2">
          {loading && !data && (
            <div className="space-y-2">
              {Array.from({ length: 5 }).map((_, i) => (
                <Skeleton key={i} className="h-11 w-full rounded-xl" />
              ))}
            </div>
          )}
          {checks.map((c) => {
            const open = openCheck === c.id;
            return (
              <div
                key={c.id}
                className={`rounded-xl border p-3 transition ${
                  c.status === 'ok'
                    ? 'border-emerald-100 bg-emerald-50/30'
                    : c.status === 'warn'
                      ? 'border-amber-200 bg-amber-50/40'
                      : 'border-rose-200 bg-rose-50/40'
                }`}
              >
                <div className="flex items-start gap-3">
                  <div className="mt-0.5">{STATUS_ICON[c.status]}</div>
                  <div className="flex-1 min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-xs font-bold text-[#1D2B4F]">{c.label}</span>
                      <span className="text-[10px] text-gray-500 break-all">{c.detail}</span>
                    </div>
                    <button
                      type="button"
                      onClick={() => setOpenCheck(open ? '' : c.id)}
                      className="mt-1 inline-flex items-center gap-1 text-[10px] font-semibold text-[#c2461c] hover:underline"
                    >
                      Why this matters
                      <ChevronDown className={`w-3 h-3 transition ${open ? 'rotate-180' : ''}`} />
                    </button>
                    {open && (
                      <div className="mt-2 space-y-1 text-[11px] text-gray-600 leading-relaxed">
                        <p>{c.why}</p>
                        <p className="font-semibold text-[#1D2B4F]">What to do: {c.fix}</p>
                      </div>
                    )}
                  </div>
                  {c.status !== 'ok' && c.action && (
                    <button
                      type="button"
                      onClick={() => runAction(c.action)}
                      className="shrink-0 px-3 py-1.5 rounded-full bg-[#1D2B4F] text-white text-[10px] font-bold hover:bg-[#EE6330] transition"
                    >
                      {ACTION_LABEL[c.action] || 'Fix now'}
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </Card>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {/* Signing key */}
        <Card className="space-y-3" id="signing-key-card">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-sm font-bold text-[#1D2B4F] flex items-center gap-2">
              <KeyRound className="w-4 h-4 text-[#EE6330]" />
              Website signing key
            </h2>
            <span className={`px-2 py-0.5 rounded-full border text-[10px] font-bold ${tone.chip}`}>
              {data?.max_age_days ? `rotate every ${data.max_age_days}d` : 'rotation'}
            </span>
          </div>
          <p className="text-[11px] text-gray-500 leading-relaxed">
            This key signs every login pass. Rotating it replaces the lock without disturbing anyone
            who is already signed in — old passes stop working only after the grace window.
          </p>

          <div className="space-y-1">
            {(data?.keys || []).filter((k) => k.status !== 'retired').map((k) => (
              <div key={k.key_id} className="flex items-center gap-2 rounded-lg border border-orange-100 bg-[#FFFDF9] px-2.5 py-2">
                <Fingerprint className="w-3.5 h-3.5 text-[#EE6330] shrink-0" />
                <div className="min-w-0 flex-1">
                  <p className="text-[11px] font-semibold text-[#1D2B4F] truncate">
                    {k.key_id} · {k.fingerprint}
                  </p>
                  <p className="text-[10px] text-gray-500">
                    {k.age_days}d old · {k.created_by || 'system'}
                    {k.status === 'grace' && k.retire_at ? ` · old sessions valid till ${new Date(k.retire_at).toLocaleString()}` : ''}
                  </p>
                </div>
                <StatusPill status={k.status} />
                {k.status === 'grace' && (
                  <button
                    type="button"
                    onClick={() => retireKey(k.key_id)}
                    disabled={busy === `retire-${k.key_id}`}
                    className="text-[10px] font-bold text-rose-600 hover:underline disabled:opacity-50"
                  >
                    Retire now
                  </button>
                )}
              </div>
            ))}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-1">
            <label className="block">
              <span className="text-[10px] font-bold uppercase tracking-wide text-gray-500">Old passes stay valid for</span>
              <select
                value={grace}
                onChange={(e) => setGrace(Number(e.target.value))}
                className="mt-1 w-full px-3 py-2 text-xs border border-orange-200/80 rounded-lg bg-white"
              >
                {GRACE_OPTIONS.map((o) => (
                  <option key={o.value} value={o.value}>
                    {o.label}
                  </option>
                ))}
              </select>
            </label>
            <label className="block">
              <span className="text-[10px] font-bold uppercase tracking-wide text-gray-500">Confirm with your password</span>
              <input
                id="rotate-password"
                type="password"
                value={rotatePwd}
                onChange={(e) => setRotatePwd(e.target.value)}
                placeholder="Your login password"
                className="mt-1 w-full px-3 py-2 text-xs border border-orange-200/80 rounded-lg focus:outline-none focus:border-[#F59E0B]"
              />
            </label>
          </div>
          <button
            type="button"
            onClick={rotateKey}
            disabled={busy === 'rotate'}
            className="w-full inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-full bg-gradient-to-r from-[#F59E0B] to-[#EE6330] text-white text-xs font-bold shadow-sm hover:opacity-95 disabled:opacity-50 transition"
          >
            {busy === 'rotate' ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <RefreshCw className="w-3.5 h-3.5" />}
            Rotate key now
          </button>
        </Card>

        {/* Database password */}
        <Card className="space-y-3" id="database-card">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-sm font-bold text-[#1D2B4F] flex items-center gap-2">
              <Database className="w-4 h-4 text-[#EE6330]" />
              Database password
            </h2>
            <span className="text-[10px] font-bold text-gray-500">{data?.database?.strength_label || ''}</span>
          </div>

          <div className="rounded-lg border border-orange-100 bg-[#FFFDF9] px-2.5 py-2">
            <p className="text-[10px] font-bold uppercase tracking-wide text-gray-500">Current connection</p>
            <div className="flex items-center gap-2">
              <code className="text-[10px] text-[#1D2B4F] truncate flex-1">{data?.database?.masked_url || '—'}</code>
              <button
                type="button"
                onClick={() => {
                  navigator.clipboard?.writeText(data?.database?.masked_url || '');
                  toast.success('Copied (password hidden)');
                }}
                className="text-gray-400 hover:text-[#EE6330]"
                title="Copy masked link"
              >
                <Copy className="w-3.5 h-3.5" />
              </button>
            </div>
            <div className="mt-1.5 h-1.5 rounded-full bg-orange-100 overflow-hidden">
              <div
                className={`h-full ${(data?.database?.strength || 0) >= 70 ? 'bg-emerald-500' : (data?.database?.strength || 0) >= 45 ? 'bg-amber-500' : 'bg-rose-500'}`}
                style={{ width: `${Math.max(4, data?.database?.strength || 0)}%` }}
              />
            </div>
            {data?.database?.rotated_at && (
              <p className="text-[10px] text-gray-500 mt-1">
                Last rotated {new Date(data.database.rotated_at).toLocaleDateString()}
              </p>
            )}
          </div>

          <ol className="text-[11px] text-gray-600 space-y-1 leading-relaxed list-decimal list-inside">
            <li>Open Supabase → Project Settings → Database → <b>Reset database password</b>.</li>
            <li>Copy the new <b>Connection string</b> (Session/Transaction pooler, SSL on).</li>
            <li>Paste it below, tap <b>Test connection</b>, then <b>Switch password</b>.</li>
          </ol>

          <input
            id="db-url"
            value={dbForm.url}
            onChange={(e) => setDbForm((f) => ({ ...f, url: e.target.value, tested: null, message: '' }))}
            placeholder="postgresql://postgres.xxxx:NEW-PASSWORD@...:5432/postgres?sslmode=require"
            className="w-full px-3 py-2 text-[11px] border border-orange-200/80 rounded-lg focus:outline-none focus:border-[#F59E0B]"
          />
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            <button
              type="button"
              onClick={testDb}
              disabled={busy === 'db-test'}
              className="inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-full border border-orange-200 bg-[#FFFDF9] text-xs font-semibold text-[#1D2B4F] hover:bg-[#FFF7ED] disabled:opacity-50 transition"
            >
              {busy === 'db-test' ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Database className="w-3.5 h-3.5" />}
              Test connection
            </button>
            <input
              type="password"
              value={dbForm.password}
              onChange={(e) => setDbForm((f) => ({ ...f, password: e.target.value }))}
              placeholder="Your login password"
              className="px-3 py-2 text-xs border border-orange-200/80 rounded-lg focus:outline-none focus:border-[#F59E0B]"
            />
          </div>
          {dbForm.tested !== null && (
            <p className={`text-[11px] font-semibold ${dbForm.tested ? 'text-emerald-600' : 'text-rose-600'} break-all`}>
              {dbForm.tested ? '✓ ' : '✕ '}
              {dbForm.message}
            </p>
          )}
          <button
            type="button"
            onClick={applyDb}
            disabled={busy === 'db-apply' || dbForm.tested !== true}
            className="w-full inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-full bg-[#1D2B4F] text-white text-xs font-bold hover:bg-[#EE6330] disabled:opacity-40 transition"
          >
            {busy === 'db-apply' ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Lock className="w-3.5 h-3.5" />}
            Switch password
          </button>
          <p className="text-[10px] text-gray-400">
            The old password keeps working until you restart the backend, so a mistake cannot lock the
            site out. A backup of the settings file is kept automatically.
          </p>
        </Card>
      </div>

      {/* Sessions + activity */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <Card className="space-y-3" id="sessions-card">
          <h2 className="text-sm font-bold text-[#1D2B4F] flex items-center gap-2">
            <LogOut className="w-4 h-4 text-[#EE6330]" />
            Signed-in devices
          </h2>
          <p className="text-[11px] text-gray-500 leading-relaxed">
            Use this after a suspected leak: every “remember me” pass is cleared and people must sign
            in again. Current 15-minute passes expire on their own.
          </p>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            <input
              id="session-password"
              type="password"
              value={sessionPwd}
              onChange={(e) => setSessionPwd(e.target.value)}
              placeholder="Your login password"
              className="px-3 py-2 text-xs border border-orange-200/80 rounded-lg focus:outline-none focus:border-[#F59E0B]"
            />
            <button
              type="button"
              onClick={signOutEveryone}
              disabled={busy === 'sessions'}
              className="inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-full border border-rose-200 bg-rose-50 text-rose-700 text-xs font-bold hover:bg-rose-100 disabled:opacity-50 transition"
            >
              {busy === 'sessions' ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <LogOut className="w-3.5 h-3.5" />}
              Sign out everyone
            </button>
          </div>
        </Card>

        <Card className="space-y-2">
          <h2 className="text-sm font-bold text-[#1D2B4F] flex items-center gap-2">
            <History className="w-4 h-4 text-[#EE6330]" />
            Security activity
          </h2>
          {!(data?.activity || []).length && (
            <p className="text-[11px] text-gray-500">No security changes recorded yet.</p>
          )}
          <div className="space-y-1.5 max-h-52 overflow-y-auto pr-1">
            {(data?.activity || []).map((a, idx) => (
              <div key={idx} className="rounded-lg border border-orange-100 bg-[#FFFDF9] px-2.5 py-1.5">
                <p className="text-[11px] font-semibold text-[#1D2B4F] capitalize">{a.action}</p>
                <p className="text-[10px] text-gray-500 break-all">
                  {a.meta?.actor ? `${a.meta.actor} · ` : ''}
                  {a.target}
                  {a.at ? ` · ${new Date(a.at).toLocaleString()}` : ''}
                </p>
              </div>
            ))}
          </div>
        </Card>
      </div>

      <p className="text-[10px] text-gray-400 text-center pb-2">
        Keys are encrypted in the database with a master key kept outside it ({data?.master_key_source || '—'}).
        Environment: {data?.environment || '—'}.
      </p>
    </div>
  );
}
