import React, { useEffect, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { ArrowLeft, CheckCircle2, Eye, EyeOff, Loader2, ShieldAlert } from 'lucide-react';
import { toast } from 'sonner';
import { apiFetch } from '../api/client';
import { useBrandName } from '../lib/brandName';

export default function ResetPasswordPage() {
  const [params] = useSearchParams();
  const brandName = useBrandName();
  const navigate = useNavigate();
  const oobCode = params.get('oobCode') || params.get('code') || '';

  const [checking, setChecking] = useState(true);
  const [email, setEmail] = useState('');
  const [linkError, setLinkError] = useState('');
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [showPass, setShowPass] = useState(false);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);

  useEffect(() => {
    if (!oobCode) {
      setChecking(false);
      setLinkError('This link looks incomplete. Please open the link from your reset email again.');
      return;
    }
    apiFetch(`/auth/reset-password/verify?oob_code=${encodeURIComponent(oobCode)}`)
      .then((res) => setEmail(res.email || ''))
      .catch((err) => setLinkError(err.message || 'This reset link is invalid or has expired.'))
      .finally(() => setChecking(false));
  }, [oobCode]);

  async function handleSubmit(e) {
    e.preventDefault();
    if (password.length < 8) {
      toast.error('Password must be at least 8 characters');
      return;
    }
    if (password !== confirm) {
      toast.error('Both passwords must match');
      return;
    }
    setBusy(true);
    try {
      const res = await apiFetch('/auth/reset-password', {
        method: 'POST',
        body: JSON.stringify({ oob_code: oobCode, new_password: password }),
      });
      setDone(true);
      toast.success(res?.message || 'Password updated');
      setTimeout(() => navigate('/login', { replace: true }), 2200);
    } catch (err) {
      toast.error(err.message || 'Could not reset the password');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="min-h-screen bg-[#FBF7F1] flex flex-col">
      <header className="px-6 py-5">
        <Link to="/" className="inline-flex items-center gap-2 text-sm font-semibold text-[#1D2B4F]">
          <ArrowLeft className="w-4 h-4" /> Back to Home
        </Link>
      </header>

      <main className="flex-1 flex items-center justify-center px-4 pb-16">
        <div className="w-full max-w-md bg-white rounded-2xl border border-gray-200 shadow-sm p-7">
          {checking ? (
            <div className="flex flex-col items-center gap-3 py-10 text-[#1D2B4F]">
              <Loader2 className="w-6 h-6 animate-spin" />
              <p className="text-sm font-medium">Checking your reset link…</p>
            </div>
          ) : linkError ? (
            <div className="text-center py-4">
              <ShieldAlert className="w-10 h-10 text-amber-500 mx-auto mb-3" />
              <h1 className="text-lg font-bold text-[#1D2B4F] mb-2">Link not valid</h1>
              <p className="text-sm text-gray-600 leading-relaxed">{linkError}</p>
              <p className="text-xs text-gray-500 mt-3">
                Reset links can only be used once and expire after a short time.
              </p>
              <Link
                to="/login"
                className="inline-flex items-center justify-center mt-5 w-full py-2.5 rounded-full bg-gradient-to-r from-[#F59E0B] to-[#EE6330] text-white text-sm font-semibold"
              >
                Request a new link
              </Link>
            </div>
          ) : done ? (
            <div className="text-center py-4">
              <CheckCircle2 className="w-10 h-10 text-emerald-500 mx-auto mb-3" />
              <h1 className="text-lg font-bold text-[#1D2B4F] mb-2">Password updated</h1>
              <p className="text-sm text-gray-600">
                You can now sign in to your {brandName} portal with the new password.
              </p>
              <p className="text-xs text-gray-500 mt-3">Taking you to the sign-in page…</p>
            </div>
          ) : (
            <>
              <h1 className="text-xl font-bold text-[#1D2B4F]">Set a new password</h1>
              <p className="text-sm text-gray-600 mt-1">
                {email ? (
                  <>
                    Resetting the password for <span className="font-semibold text-[#1D2B4F]">{email}</span>
                  </>
                ) : (
                  'Choose a new password for your account.'
                )}
              </p>

              <form onSubmit={handleSubmit} className="space-y-4 mt-5">
                <div>
                  <label className="block text-xs font-semibold text-[#1D2B4F] mb-1">New password</label>
                  <div className="relative">
                    <input
                      type={showPass ? 'text' : 'password'}
                      required
                      minLength={8}
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder="At least 8 characters"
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
                <div>
                  <label className="block text-xs font-semibold text-[#1D2B4F] mb-1">Confirm new password</label>
                  <input
                    type={showPass ? 'text' : 'password'}
                    required
                    minLength={8}
                    value={confirm}
                    onChange={(e) => setConfirm(e.target.value)}
                    placeholder="Re-enter the password"
                    className="w-full px-3.5 py-2.5 text-sm border border-gray-200 rounded-xl focus:outline-none focus:border-[#F59E0B]"
                  />
                </div>
                <button
                  type="submit"
                  disabled={busy}
                  className="w-full py-2.5 rounded-full bg-gradient-to-r from-[#F59E0B] to-[#EE6330] text-white text-sm font-semibold shadow-sm hover:opacity-95 disabled:opacity-50 transition"
                >
                  {busy ? 'Updating…' : 'Update password'}
                </button>
              </form>
            </>
          )}
        </div>
      </main>
    </div>
  );
}
