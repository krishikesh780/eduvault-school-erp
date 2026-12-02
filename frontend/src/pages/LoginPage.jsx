import React, { useEffect, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { ArrowLeft, ArrowRight, CheckCircle2, Eye, EyeOff, GraduationCap } from 'lucide-react';
import { toast } from 'sonner';
import { useAuth } from '../context/AuthContext';

const SCHOOL_DEMO = {
  name: 'Delhi Public International Academy',
  email: 'dpia@eduvault.in',
  pass: 'demo123',
};

export default function LoginPage() {
  const { login, register, forgotPassword } = useAuth();
  const navigate = useNavigate();
  const [mode, setMode] = useState('login');
  const [busy, setBusy] = useState(false);
  const [showPass, setShowPass] = useState(false);
  const [resetMsg, setResetMsg] = useState('');
  const [resetErr, setResetErr] = useState('');
  const [resetCooldown, setResetCooldown] = useState(0);
  const [resetSentTo, setResetSentTo] = useState('');

  const [params] = useSearchParams();
  const [resetDone, setResetDone] = useState(false);

  useEffect(() => {
    if (params.get('reset') === '1') {
      setResetDone(true);
      setMode('login');
      setResetMsg('');
    }
  }, [params]);

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [reg, setReg] = useState({
    school_name: '',
    principal_name: '',
    email: '',
    password: '',
    phone: '',
    city: '',
    board: 'CBSE',
  });

  async function doLogin(eEmail, ePass) {
    setBusy(true);
    try {
      const sch = await login(eEmail, ePass);
      toast.success(`Signed in as ${sch.school_name}`);
      if (sch.role === 'super_admin') {
        const p = sch.permissions || {};
        if (sch.account_type !== 'team' || p.manage_saas_website) navigate('/admin/saas-website');
        else if (p.manage_schools) navigate('/admin/clients');
        else navigate('/admin/settings');
      } else {
        navigate('/dashboard');
      }
    } catch (err) {
      toast.error(err.message || 'Sign in failed');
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

  async function handleSubmit(e) {
    e.preventDefault();
    if (mode === 'login') {
      await doLogin(email, password);
    } else {
      setBusy(true);
      try {
        const sch = await register(reg);
        toast.success(`Welcome, ${sch.school_name}!`);
        navigate('/dashboard');
      } catch (err) {
        toast.error(err.message || 'Registration failed');
      } finally {
        setBusy(false);
      }
    }
  }

  return (
    <div className="min-h-screen bg-[#FFFDF9] text-[#1D2B4F] flex flex-col justify-between relative overflow-hidden">
      {/* Subtle Theme Glow */}
      <div className="pointer-events-none fixed -top-32 -right-32 w-96 h-96 rounded-full bg-[#FBBF24]/15 blur-3xl" />
      <div className="pointer-events-none fixed -bottom-32 -left-32 w-96 h-96 rounded-full bg-[#EE6330]/10 blur-3xl" />

      {/* Minimal Top Bar */}
      <header className="relative z-10 max-w-6xl w-full mx-auto px-4 sm:px-6 h-16 flex items-center justify-between">
        <Link to="/" className="flex items-center gap-2.5">
          <div className="w-9 h-9 rounded-xl bg-gradient-to-br from-[#FBBF24] to-[#EE6330] text-white flex items-center justify-center shadow-sm">
            <GraduationCap className="w-5 h-5" />
          </div>
          <div>
            <span className="font-bold text-lg text-[#1D2B4F] block leading-none">EduVault</span>
            <span className="text-[10px] font-semibold text-[#EE6330] block mt-0.5">
              by SELECTION AIM
            </span>
          </div>
        </Link>

        <Link
          to="/"
          className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#1D2B4F] hover:text-[#EE6330] transition"
        >
          <ArrowLeft className="w-3.5 h-3.5" />
          Back to Home
        </Link>
      </header>

      {/* Centered Clean Auth Card */}
      <main className="relative z-10 flex-1 flex items-center justify-center px-4 py-8">
        <div
          className={`w-full ${
            mode === 'register' ? 'max-w-lg' : 'max-w-md'
          } rounded-2xl bg-white border border-orange-100 shadow-xl p-6 sm:p-8`}
        >
          <div className="text-center mb-6">
            <h1 className="text-2xl font-bold text-[#1D2B4F]">
              {mode === 'login' ? 'Welcome Back' : 'Register Your School'}
            </h1>
            <p className="text-xs text-gray-500 mt-1">
              {mode === 'login'
                ? 'Sign in to access your EduVault ERP portal'
                : 'Create your school workspace in under a minute'}
            </p>
          </div>

          {/* Mode Toggle */}
          <div className="grid grid-cols-2 gap-1 p-1 rounded-full bg-[#FFF7ED] border border-orange-100 mb-6">
            <button
              type="button"
              onClick={() => setMode('login')}
              className={`py-2 rounded-full text-xs font-semibold transition ${
                mode === 'login'
                  ? 'bg-gradient-to-r from-[#F59E0B] to-[#EE6330] text-white shadow-sm'
                  : 'text-[#1D2B4F] hover:text-[#EE6330]'
              }`}
            >
              Sign In
            </button>
            <button
              type="button"
              onClick={() => setMode('register')}
              className={`py-2 rounded-full text-xs font-semibold transition ${
                mode === 'register'
                  ? 'bg-gradient-to-r from-[#F59E0B] to-[#EE6330] text-white shadow-sm'
                  : 'text-[#1D2B4F] hover:text-[#EE6330]'
              }`}
            >
              Register School
            </button>
          </div>

          <form onSubmit={handleSubmit} className="space-y-4">
            {mode === 'login' ? (
              <>
                <div>
                  <label className="block text-xs font-semibold text-[#1D2B4F] mb-1">Email</label>
                  <input
                    id="login-email"
                    type="email"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="you@school.edu.in"
                    className="w-full px-3.5 py-2.5 text-sm border border-gray-200 rounded-xl focus:outline-none focus:border-[#F59E0B]"
                  />
                </div>
                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label className="block text-xs font-semibold text-[#1D2B4F]">Password</label>
                    <button
                      type="button"
                      onClick={handleForgot}
                      disabled={busy}
                      className="text-xs font-semibold text-[#F59E0B] hover:underline disabled:opacity-50"
                    >
                      {busy ? 'Sending…' : 'Forgot password?'}
                    </button>
                  </div>
                  <div className="relative">
                    <input
                      type={showPass ? 'text' : 'password'}
                      required
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder="Enter your password"
                      className="w-full px-3.5 py-2.5 pr-10 text-sm border border-gray-200 rounded-xl focus:outline-none focus:border-[#F59E0B]"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPass((v) => !v)}
                      aria-label="Toggle password visibility"
                      className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-400 hover:text-[#1D2B4F]"
                    >
                      {showPass ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                </div>
              </>
            ) : (
              <>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-semibold text-[#1D2B4F] mb-1">
                      School Name *
                    </label>
                    <input
                      type="text"
                      required
                      value={reg.school_name}
                      onChange={(e) => setReg({ ...reg, school_name: e.target.value })}
                      placeholder="Modern Public School"
                      className="w-full px-3 py-2 text-sm border border-gray-200 rounded-xl focus:outline-none focus:border-[#F59E0B]"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-[#1D2B4F] mb-1">
                      Principal Name *
                    </label>
                    <input
                      type="text"
                      required
                      value={reg.principal_name}
                      onChange={(e) => setReg({ ...reg, principal_name: e.target.value })}
                      placeholder="Dr. Rajesh Verma"
                      className="w-full px-3 py-2 text-sm border border-gray-200 rounded-xl focus:outline-none focus:border-[#F59E0B]"
                    />
                  </div>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-semibold text-[#1D2B4F] mb-1">
                      School Email *
                    </label>
                    <input
                      type="email"
                      required
                      value={reg.email}
                      onChange={(e) => setReg({ ...reg, email: e.target.value })}
                      placeholder="admin@school.edu.in"
                      className="w-full px-3 py-2 text-sm border border-gray-200 rounded-xl focus:outline-none focus:border-[#F59E0B]"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-[#1D2B4F] mb-1">
                      Password *
                    </label>
                    <input
                      type="password"
                      required
                      minLength={6}
                      value={reg.password}
                      onChange={(e) => setReg({ ...reg, password: e.target.value })}
                      placeholder="Min 6 characters"
                      className="w-full px-3 py-2 text-sm border border-gray-200 rounded-xl focus:outline-none focus:border-[#F59E0B]"
                    />
                  </div>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div>
                    <label className="block text-xs font-semibold text-[#1D2B4F] mb-1">Phone</label>
                    <input
                      type="text"
                      value={reg.phone}
                      onChange={(e) => setReg({ ...reg, phone: e.target.value })}
                      placeholder="+91..."
                      className="w-full px-3 py-2 text-sm border border-gray-200 rounded-xl focus:outline-none focus:border-[#F59E0B]"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-[#1D2B4F] mb-1">City</label>
                    <input
                      type="text"
                      value={reg.city}
                      onChange={(e) => setReg({ ...reg, city: e.target.value })}
                      placeholder="Gurugram"
                      className="w-full px-3 py-2 text-sm border border-gray-200 rounded-xl focus:outline-none focus:border-[#F59E0B]"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-[#1D2B4F] mb-1">Board</label>
                    <select
                      value={reg.board}
                      onChange={(e) => setReg({ ...reg, board: e.target.value })}
                      className="w-full px-3 py-2 text-sm border border-gray-200 rounded-xl bg-white focus:outline-none focus:border-[#F59E0B]"
                    >
                      <option>CBSE</option>
                      <option>ICSE</option>
                      <option>State Board</option>
                      <option>IB / Cambridge</option>
                    </select>
                  </div>
                </div>
              </>
            )}

            {mode === 'login' && resetErr && (
              <div className="rounded-xl bg-amber-50 border border-amber-200 px-3.5 py-3">
                <p className="text-xs font-semibold text-amber-800 mb-1">Reset link not sent</p>
                <p className="text-[11px] leading-relaxed text-amber-700">{resetErr}</p>
              </div>
            )}
            {mode === 'login' && resetDone && (
              <div className="rounded-xl bg-emerald-50 border border-emerald-200 px-3.5 py-3">
                <p className="text-xs font-semibold text-emerald-800 mb-1">Password updated</p>
                <p className="text-[11px] leading-relaxed text-emerald-700">
                  Your password was changed successfully. Sign in below with the new password.
                </p>
              </div>
            )}
            {mode === 'login' && resetMsg && (
              <div className="rounded-xl bg-emerald-50 border border-emerald-300 px-3.5 py-3">
                <div className="flex items-start gap-2.5">
                  <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0 mt-0.5" strokeWidth={2.5} />
                  <div className="min-w-0">
                    <p className="text-xs font-bold text-emerald-900">
                      {resetCooldown ? 'Reset link already sent' : 'Reset link sent successfully'}
                    </p>
                    {resetSentTo && (
                      <p className="text-[11px] leading-relaxed text-emerald-800 mt-0.5 break-all">
                        Sent to <span className="font-semibold">{resetSentTo}</span>
                      </p>
                    )}
                    <p className="text-[11px] leading-relaxed text-emerald-700 mt-1">{resetMsg}</p>
                  </div>
                </div>
                <ul className="mt-2 ml-7 text-[11px] leading-relaxed text-emerald-700 list-disc pl-3 space-y-0.5">
                  <li>Open the email and tap the link to set a new password.</li>
                  <li>The link works once and expires shortly.</li>
                  <li>Not there in 2 minutes? Check Spam / Junk / Promotions.</li>
                </ul>
              </div>
            )}

            <button
              type="submit"
              disabled={busy}
              className="w-full py-2.5 rounded-full bg-gradient-to-r from-[#F59E0B] to-[#EE6330] text-white text-sm font-semibold shadow-sm hover:opacity-95 disabled:opacity-50 transition inline-flex items-center justify-center gap-2"
            >
              {busy ? 'Please wait...' : mode === 'login' ? 'Sign In' : 'Create School Account'}
              {!busy && <ArrowRight className="w-4 h-4" />}
            </button>
          </form>

          {/* Single Compact School Demo Box (No Super Admin Credentials Shown) */}
          {mode === 'login' && (
            <div className="mt-6 pt-5 border-t border-gray-100">
              <div className="rounded-xl bg-[#FFFDF9] border border-orange-200/70 px-3.5 py-3 flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <p className="text-[11px] font-bold text-[#EE6330] uppercase tracking-wide">
                    Demo School Account
                  </p>
                  <p className="text-xs text-gray-600 font-mono truncate mt-0.5">
                    {SCHOOL_DEMO.email} · {SCHOOL_DEMO.pass}
                  </p>
                </div>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => doLogin(SCHOOL_DEMO.email, SCHOOL_DEMO.pass)}
                  className="px-3.5 py-1.5 rounded-full bg-[#1D2B4F] hover:bg-[#EE6330] text-white text-xs font-semibold whitespace-nowrap shrink-0 transition disabled:opacity-50"
                >
                  Try Demo
                </button>
              </div>
            </div>
          )}
        </div>
      </main>

      {/* Clean Minimal Footer */}
      <footer className="relative z-10 py-4 text-center text-[11px] text-gray-400">
        © {new Date().getFullYear()} EduVault · Powered by SELECTION AIM
      </footer>
    </div>
  );
}
