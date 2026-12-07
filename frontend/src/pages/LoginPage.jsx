import React, { useEffect, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import {
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  Eye,
  EyeOff,
  Loader2,
  Lock,
  Mail,
  ShieldCheck,
} from 'lucide-react';
import { toast } from 'sonner';
import { useAuth } from '../context/AuthContext';
import { useBrandName } from '../lib/brandName';
import { useCatalog } from '../lib/catalog';
import { BrandMark } from '../components/BrandLogo';

const BOARDS = ['CBSE', 'ICSE', 'State Board', 'IB / Cambridge'];

/**
 * ONE login page for the whole product — Super Admin, every school owner and
 * every staff member sign in here. No tenant theming, no demo credentials.
 */
export default function LoginPage() {
  const { login, register, forgotPassword } = useAuth();
  const brandName = useBrandName();
  const { items: catalogItems } = useCatalog();
  const navigate = useNavigate();
  const [params] = useSearchParams();

  const [mode, setMode] = useState('login');
  const [busy, setBusy] = useState(false);
  const [showPass, setShowPass] = useState(false);

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');

  const [resetMsg, setResetMsg] = useState('');
  const [resetErr, setResetErr] = useState('');
  const [resetCooldown, setResetCooldown] = useState(0);
  const [resetSentTo, setResetSentTo] = useState('');
  const [resetDone, setResetDone] = useState(false);

  const [reg, setReg] = useState({
    school_name: '',
    principal_name: '',
    email: '',
    password: '',
    phone: '',
    city: '',
    board: 'CBSE',
    business_category: 'school',
  });

  useEffect(() => {
    document.title = `${brandName} — Sign in`;
  }, [brandName]);

  const cats = catalogItems.map((c) => ({ id: c.key, label: c.label, hint: c.short || '' }));
  const activeCategory =
    cats.find((c) => c.id === reg.business_category) || cats[0] || { id: 'school', label: 'School' };
  const isSchool = activeCategory.id === 'school';

  useEffect(() => {
    if (params.get('reset') === '1') {
      setResetDone(true);
      setMode('login');
      setResetMsg('');
    }
  }, [params]);

  function goToDashboard(account) {
    if (account.role === 'super_admin') {
      const p = account.permissions || {};
      if (account.account_type !== 'team' || p.manage_saas_website) navigate('/admin/saas-website', { replace: true });
      else if (p.manage_schools) navigate('/admin/clients', { replace: true });
      else navigate('/admin/settings', { replace: true });
      return;
    }
    navigate('/dashboard', { replace: true });
  }

  async function handleSubmit(e) {
    e.preventDefault();
    setBusy(true);
    try {
      if (mode === 'login') {
        const account = await login(email, password);
        toast.success(`Signed in as ${account.school_name}`);
        goToDashboard(account);
      } else {
        const account = await register(reg);
        toast.success(`Welcome, ${account.school_name}!`);
        goToDashboard(account);
      }
    } catch (err) {
      toast.error(err.message || (mode === 'login' ? 'Sign in failed' : 'Registration failed'));
    } finally {
      setBusy(false);
    }
  }

  async function handleForgot() {
    const target = (email || reg.email || '').trim();
    setResetDone(false);
    if (!target || !target.includes('@')) {
      setResetMsg('');
      setResetSentTo('');
      setResetErr('Enter the email you use to sign in, then tap "Forgot password?" again.');
      document.getElementById('login-email')?.focus();
      return;
    }
    setBusy(true);
    setResetErr('');
    setResetMsg('');
    setResetSentTo('');
    try {
      const res = await forgotPassword(target);
      if (res?.delivered === false) {
        setResetErr(
          res?.message ||
            'We could not send the reset email right now. Please try again in a few minutes.',
        );
        return;
      }
      setResetCooldown(res?.cooldown || 0);
      setResetSentTo(target);
      setResetMsg(
        res?.message || `Password reset link sent to ${target}. Check your inbox and Spam / Junk.`,
      );
    } catch (err) {
      setResetErr(
        err?.status === 429
          ? 'Too many requests. Please wait a minute before trying again.'
          : err.message || 'Unable to send the reset link. Please try again.',
      );
    } finally {
      setBusy(false);
    }
  }

  const field =
    'w-full rounded-lg border border-slate-200 bg-white py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-[#EE6330] focus:ring-2 focus:ring-[#EE6330]/25 transition';

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 flex flex-col">
      {/* Top bar */}
      <header className="border-b border-slate-200 bg-white">
        <div className="mx-auto flex h-16 w-full max-w-6xl items-center justify-between px-4 sm:px-6">
          <Link to="/" className="flex items-center gap-2.5">
            <span className="flex h-9 w-9 items-center justify-center overflow-hidden rounded-lg shadow-sm">
              <BrandMark className="h-9 w-9" />
            </span>
            <span className="leading-tight">
              <span className="block text-base font-bold text-[#1D2B4F]">{brandName}</span>
              <span className="block text-[10px] font-semibold tracking-wide text-[#EE6330]">
                by SELECTION AIM
              </span>
            </span>
          </Link>
          <Link
            to="/"
            className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-600 hover:text-[#EE6330] transition"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            Back to Home
          </Link>
        </div>
      </header>

      <main className="flex flex-1 items-center justify-center px-4 py-10">
        <div className="grid w-full max-w-4xl overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xl lg:grid-cols-[0.9fr_1fr]">
          {/* Brand panel */}
          <aside className="hidden flex-col justify-between bg-[#1D2B4F] p-8 text-white lg:flex">
            <div>
              <span className="inline-flex items-center gap-1.5 rounded-full bg-white/10 px-3 py-1 text-[10px] font-bold uppercase tracking-widest text-amber-300">
                <ShieldCheck className="h-3.5 w-3.5" />
                Secure Sign In
              </span>
              <h2 className="mt-6 text-2xl font-black leading-snug">
                One platform for every business and every role.
              </h2>
              <p className="mt-3 text-xs leading-relaxed text-white/70">
                Websites, enquiries, staff, billing and reporting — managed from a single
                dashboard.
              </p>
              <ul className="mt-7 space-y-3 text-xs text-white/85">
                {[
                  'Built for schools, coaching, clinics, agencies, gyms & more',
                  'Tenant-isolated data for every client account',
                  'Role-based permissions for your whole team',
                ].map((t) => (
                  <li key={t} className="flex items-start gap-2">
                    <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-amber-300" />
                    {t}
                  </li>
                ))}
              </ul>
              <div className="mt-6 flex flex-wrap gap-1.5">
                {cats.map((c) => (
                  <span
                    key={c.id}
                    className="rounded-full border border-white/15 bg-white/5 px-2 py-0.5 text-[10px] font-semibold text-white/70"
                  >
                    {c.label}
                  </span>
                ))}
              </div>
            </div>
            <p className="mt-10 text-[10px] text-white/40">
              © {new Date().getFullYear()} {brandName} · SELECTION AIM
            </p>
          </aside>

          {/* Form panel */}
          <section className="p-6 sm:p-8">
            <h1 className="text-xl font-black text-[#1D2B4F] sm:text-2xl">
              {mode === 'login' ? `Sign in to ${brandName}` : `Create your ${brandName} account`}
            </h1>
            <p className="mt-1 text-xs text-slate-500">
              {mode === 'login'
                ? 'Use the email and password issued by your account administrator.'
                : 'Pick your business category and launch your workspace in under a minute.'}
            </p>

            {/* Mode toggle */}
            <div className="mt-5 grid grid-cols-2 gap-1 rounded-lg bg-slate-100 p-1">
              {[
                { id: 'login', label: 'Sign In' },
                { id: 'register', label: 'Create Account' },
              ].map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setMode(t.id)}
                  className={`rounded-md py-2 text-xs font-semibold transition ${
                    mode === t.id
                      ? 'bg-white text-[#1D2B4F] shadow-sm'
                      : 'text-slate-500 hover:text-[#1D2B4F]'
                  }`}
                >
                  {t.label}
                </button>
              ))}
            </div>

            <form onSubmit={handleSubmit} className="mt-5 space-y-4">
              {mode === 'login' ? (
                <>
                  <div>
                    <label htmlFor="login-email" className="mb-1 block text-xs font-semibold text-slate-700">
                      Email ID
                    </label>
                    <div className="relative">
                      <Mail className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                      <input
                        id="login-email"
                        type="email"
                        required
                        autoComplete="username"
                        value={email}
                        onChange={(e) => setEmail(e.target.value)}
                        placeholder="you@yourbusiness.com"
                        className={`${field} pl-9 pr-3.5`}
                      />
                    </div>
                  </div>

                  <div>
                    <div className="mb-1 flex items-center justify-between">
                      <label htmlFor="login-password" className="block text-xs font-semibold text-slate-700">
                        Password
                      </label>
                      <button
                        type="button"
                        onClick={handleForgot}
                        disabled={busy}
                        className="text-[11px] font-semibold text-[#EE6330] hover:underline disabled:opacity-50"
                      >
                        {busy ? 'Sending…' : 'Forgot password?'}
                      </button>
                    </div>
                    <div className="relative">
                      <Lock className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                      <input
                        id="login-password"
                        type={showPass ? 'text' : 'password'}
                        required
                        autoComplete="current-password"
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                        placeholder="Enter your password"
                        className={`${field} pl-9 pr-10`}
                      />
                      <button
                        type="button"
                        onClick={() => setShowPass((v) => !v)}
                        aria-label="Toggle password visibility"
                        className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700"
                      >
                        {showPass ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                      </button>
                    </div>
                  </div>
                </>
              ) : (
                <>
                  <div>
                    <label className="mb-1 block text-xs font-semibold text-slate-700">
                      Business Category *
                    </label>
                    <select
                      value={reg.business_category}
                      onChange={(e) => setReg({ ...reg, business_category: e.target.value })}
                      className={`${field} px-3`}
                    >
                      {cats.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.label} — {c.hint}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="grid gap-3 sm:grid-cols-2">
                    <div>
                      <label className="mb-1 block text-xs font-semibold text-slate-700">
                        {isSchool ? 'School Name *' : 'Business Name *'}
                      </label>
                      <input
                        type="text"
                        required
                        value={reg.school_name}
                        onChange={(e) => setReg({ ...reg, school_name: e.target.value })}
                        placeholder={isSchool ? 'Modern Public School' : activeCategory.label}
                        className={`${field} px-3.5`}
                      />
                    </div>
                    <div>
                      <label className="mb-1 block text-xs font-semibold text-slate-700">
                        {isSchool ? 'Principal Name *' : 'Owner / Contact Name *'}
                      </label>
                      <input
                        type="text"
                        required
                        value={reg.principal_name}
                        onChange={(e) => setReg({ ...reg, principal_name: e.target.value })}
                        placeholder="Full name"
                        className={`${field} px-3.5`}
                      />
                    </div>
                  </div>
                  <div className="grid gap-3 sm:grid-cols-2">
                    <div>
                      <label className="mb-1 block text-xs font-semibold text-slate-700">
                        Work Email *
                      </label>
                      <input
                        type="email"
                        required
                        value={reg.email}
                        onChange={(e) => setReg({ ...reg, email: e.target.value })}
                        placeholder="you@yourbusiness.com"
                        className={`${field} px-3.5`}
                      />
                    </div>
                    <div>
                      <label className="mb-1 block text-xs font-semibold text-slate-700">Password *</label>
                      <input
                        type="password"
                        required
                        minLength={6}
                        value={reg.password}
                        onChange={(e) => setReg({ ...reg, password: e.target.value })}
                        placeholder="Min 6 characters"
                        className={`${field} px-3.5`}
                      />
                    </div>
                  </div>
                  <div className={`grid gap-3 ${isSchool ? 'sm:grid-cols-3' : 'sm:grid-cols-2'}`}>
                    <div>
                      <label className="mb-1 block text-xs font-semibold text-slate-700">Phone</label>
                      <input
                        type="text"
                        value={reg.phone}
                        onChange={(e) => setReg({ ...reg, phone: e.target.value })}
                        placeholder="+91…"
                        className={`${field} px-3.5`}
                      />
                    </div>
                    <div>
                      <label className="mb-1 block text-xs font-semibold text-slate-700">City</label>
                      <input
                        type="text"
                        value={reg.city}
                        onChange={(e) => setReg({ ...reg, city: e.target.value })}
                        placeholder="Gurugram"
                        className={`${field} px-3.5`}
                      />
                    </div>
                    {isSchool && (
                      <div>
                        <label className="mb-1 block text-xs font-semibold text-slate-700">Board</label>
                        <select
                          value={reg.board}
                          onChange={(e) => setReg({ ...reg, board: e.target.value })}
                          className={`${field} px-3`}
                        >
                          {BOARDS.map((b) => (
                            <option key={b}>{b}</option>
                          ))}
                        </select>
                      </div>
                    )}
                  </div>
                </>
              )}

              {mode === 'login' && resetErr && (
                <div className="rounded-lg border border-amber-200 bg-amber-50 px-3.5 py-3">
                  <p className="mb-1 text-xs font-semibold text-amber-800">Reset link not sent</p>
                  <p className="text-[11px] leading-relaxed text-amber-700">{resetErr}</p>
                </div>
              )}
              {mode === 'login' && resetDone && (
                <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-3.5 py-3">
                  <p className="mb-1 text-xs font-semibold text-emerald-800">Password updated</p>
                  <p className="text-[11px] leading-relaxed text-emerald-700">
                    Your password was changed successfully. Sign in with your new password.
                  </p>
                </div>
              )}
              {mode === 'login' && resetMsg && (
                <div className="rounded-lg border border-emerald-300 bg-emerald-50 px-3.5 py-3">
                  <div className="flex items-start gap-2.5">
                    <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-emerald-600" strokeWidth={2.5} />
                    <div className="min-w-0">
                      <p className="text-xs font-bold text-emerald-900">
                        {resetCooldown ? 'Reset link already sent' : 'Reset link sent successfully'}
                      </p>
                      {resetSentTo && (
                        <p className="mt-0.5 break-all text-[11px] leading-relaxed text-emerald-800">
                          Sent to <span className="font-semibold">{resetSentTo}</span>
                        </p>
                      )}
                      <p className="mt-1 text-[11px] leading-relaxed text-emerald-700">{resetMsg}</p>
                    </div>
                  </div>
                  <ul className="ml-7 mt-2 list-disc space-y-0.5 pl-3 text-[11px] leading-relaxed text-emerald-700">
                    <li>Open the email and tap the link to set a new password.</li>
                    <li>The link works once and expires shortly.</li>
                    <li>Not there in 2 minutes? Check Spam / Junk / Promotions.</li>
                  </ul>
                </div>
              )}

              <button
                type="submit"
                disabled={busy}
                className="inline-flex w-full items-center justify-center gap-2 rounded-lg bg-gradient-to-r from-[#F59E0B] to-[#EE6330] py-2.5 text-sm font-bold text-white shadow-sm transition hover:opacity-95 disabled:opacity-50"
              >
                {busy && <Loader2 className="h-4 w-4 animate-spin" />}
                {busy ? 'Please wait…' : mode === 'login' ? 'Sign In' : 'Create Account'}
                {!busy && <ArrowRight className="h-4 w-4" />}
              </button>
            </form>

            <p className="mt-5 border-t border-slate-100 pt-4 text-[11px] leading-relaxed text-slate-500">
              Works for schools, coaching, universities, agencies, clinics, gyms and more. Need
              help or forgot your credentials? Contact your account administrator — platform
              access is issued by the {brandName} team.
            </p>
          </section>
        </div>
      </main>

      <footer className="py-4 text-center text-[11px] text-slate-400">
        © {new Date().getFullYear()} {brandName} · Powered by SELECTION AIM
      </footer>
    </div>
  );
}
