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
    plan_code: '',
  });

  // Deep link from the pricing card: "Start free" opens the register tab with the
  // free plan pre-selected (paid tiers go through the enquiry form instead).
  const requestedPlan = (params.get('plan') || '').trim().toLowerCase();
  // `?school=` is context only (a client-domain visitor), never an auth hint:
  // the credentials still decide which tenant signs in.
  const schoolContext = (params.get('school') || '').trim();
  const [planCode, setPlanCode] = useState(requestedPlan);
  const freeSignup = planCode === 'free';

  useEffect(() => {
    if (params.get('mode') === 'register') setMode('register');
  }, [params]);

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

  function goToDashboard(account, { freshSignup = false } = {}) {
    if (account.role === 'super_admin') {
      const codes = account.permission_codes || [];
      const can = (code) => codes.includes(code);
      if (account.account_type !== 'team' || can('platform.websites.manage')) navigate('/admin/saas-website', { replace: true });
      else if (can('platform.tenants.manage')) navigate('/admin/clients', { replace: true });
      else if (can('platform.billing.manage')) navigate('/admin/billing', { replace: true });
      else navigate('/admin/settings', { replace: true });
      return;
    }
    // A brand-new account already has a generated website, so land on it
    // pre-filled instead of an empty overview.
    if (freshSignup) {
      navigate('/website-setup', { replace: true });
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
        const account = await register({ ...reg, plan_code: planCode || '' });
        const entryTier = !planCode || planCode === 'free';
        toast.success(
          entryTier
            ? `Welcome, ${account.school_name}! Your Free plan is active.`
            : `Welcome, ${account.school_name}!`,
        );
        goToDashboard(account, { freshSignup: true });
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
        <div className="grid w-full max-w-3xl overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xl lg:grid-cols-2">
          {/* Brand panel — brand, one line, done */}
          <aside className="hidden flex-col justify-between bg-[#1D2B4F] p-8 text-white lg:flex">
            <div className="flex flex-1 flex-col justify-center">
              <BrandMark className="h-12 w-12" />
              <h2 className="mt-6 text-2xl font-black leading-snug">
                One login for your
                <span className="block text-amber-300">{brandName} workspace.</span>
              </h2>
              <p className="mt-3 max-w-xs text-xs leading-relaxed text-white/60">
                Websites, enquiries, billing and reporting in one dashboard.
              </p>
            </div>
            <p className="text-[10px] text-white/35">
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
                ? 'One account for your website and dashboard.'
                : 'Pick a category and launch in a minute.'}
            </p>

            {schoolContext && mode === 'login' ? (
              <p className="mt-2 text-[11px] font-medium text-slate-500">
                Signing in from <span className="font-mono text-slate-700">{schoolContext}</span>
              </p>
            ) : null}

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

            {mode === 'register' && freeSignup && (
              <div className="mt-4 flex items-center justify-between gap-2 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2">
                <span className="text-xs font-semibold text-emerald-800">
                  Free plan · no card needed
                </span>
                <button
                  type="button"
                  onClick={() => setPlanCode('')}
                  className="text-[11px] font-semibold text-emerald-700 hover:underline"
                >
                  Change
                </button>
              </div>
            )}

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
                          {c.label}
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
                <div className="flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-[11px] text-amber-800">
                  <span className="font-semibold">Reset link not sent.</span>
                  <span className="min-w-0">{resetErr}</span>
                </div>
              )}
              {mode === 'login' && resetDone && (
                <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-[11px] font-semibold text-emerald-800">
                  Password updated — sign in with your new password.
                </div>
              )}
              {mode === 'login' && resetMsg && (
                <div className="flex items-start gap-2 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-[11px] text-emerald-800">
                  <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-600" />
                  <span className="min-w-0">
                    {resetCooldown ? 'Reset link already sent' : 'Reset link sent'}
                    {resetSentTo ? ` to ${resetSentTo}` : ''} — open it and set a new password.
                  </span>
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

            <p className="mt-5 border-t border-slate-100 pt-4 text-[11px] text-slate-400">
              Need help? Contact your account administrator.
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
