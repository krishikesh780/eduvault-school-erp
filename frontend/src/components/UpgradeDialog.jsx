import React, { useEffect, useState } from 'react';
import { CheckCircle2, Loader2, Sparkles, X } from 'lucide-react';
import { toast } from 'sonner';
import { apiFetch } from '../api/client';

/**
 * Ask to move up a tier. Self-serve tenants cannot assign themselves a paid plan,
 * so this posts an upgrade request (a sales lead) which the platform desk is
 * emailed about immediately.
 *
 * When a payment provider is configured the same dialog offers "Pay now"; while
 * payments are disabled (the shipped default) it is a plain request form.
 */
function planPrice(plan) {
  if (plan.custom_price) return 'Custom';
  const price = Number(plan.price || 0);
  return price === 0 ? 'Free' : `₹${price.toLocaleString('en-IN')}`;
}

export default function UpgradeDialog({ open, onClose, defaultPlan = 'growth' }) {
  const [planCode, setPlanCode] = useState(defaultPlan);
  const [plans, setPlans] = useState([]);
  const [loadingPlans, setLoadingPlans] = useState(false);
  const [phone, setPhone] = useState('');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(false);
  const [payments, setPayments] = useState({ configured: false });

  useEffect(() => {
    if (!open) return;
    setPlanCode(defaultPlan === 'free' ? 'growth' : defaultPlan);
    setSent(false);
  }, [open, defaultPlan]);

  // The upgrade ladder is the plan catalogue, not a copy: a price or bullet
  // edited in Billing -> Plans must appear here without a frontend deploy.
  useEffect(() => {
    if (!open) return undefined;
    let alive = true;
    setLoadingPlans(true);
    apiFetch('/public/plans')
      .then((data) => {
        if (!alive) return;
        const rows = (Array.isArray(data?.plans) ? data.plans : []).filter(
          (plan) => plan && plan.code !== 'free',
        );
        setPlans(rows);
        if (rows.length && !rows.some((plan) => plan.code === planCode)) {
          setPlanCode(rows[0].code);
        }
      })
      .catch(() => {
        if (alive) setPlans([]);
      })
      .finally(() => {
        if (alive) setLoadingPlans(false);
      });
    return () => {
      alive = false;
    };
    // `planCode` is intentionally not a dependency: this runs once per open.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  useEffect(() => {
    if (!open) return undefined;
    let alive = true;
    apiFetch('/billing/payment-config')
      .then((data) => {
        if (alive) setPayments(data || { configured: false });
      })
      .catch(() => {
        if (alive) setPayments({ configured: false });
      });
    return () => {
      alive = false;
    };
  }, [open]);

  if (!open) return null;

  const chosen = plans.find((p) => p.code === planCode) || plans[0] || { code: planCode, name: 'your plan' };

  async function submit() {
    setBusy(true);
    try {
      await apiFetch('/billing/me/upgrade-request', {
        method: 'POST',
        body: JSON.stringify({ plan_code: planCode, phone: phone.trim(), note: note.trim() }),
      });
      setSent(true);
      toast.success('Request sent. Our team will call you shortly.');
    } catch (err) {
      toast.error(err.message || 'Could not send the request.');
    } finally {
      setBusy(false);
    }
  }

  async function payNow() {
    setBusy(true);
    try {
      const data = await apiFetch(`/billing/checkout/${planCode}`, { method: 'POST' });
      if (data?.checkout_url) {
        window.location.href = data.checkout_url;
        return;
      }
      toast.message('Payment is being set up. Send a request and our team will activate it.');
    } catch (err) {
      toast.error(err.message || 'Payment is not enabled yet.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose?.();
      }}
    >
      <div className="relative w-full max-w-lg overflow-y-auto rounded-2xl bg-white p-5 shadow-2xl">
        <button
          type="button"
          onClick={onClose}
          className="absolute right-3 top-3 rounded-full bg-slate-100 p-1.5 text-slate-500 hover:bg-slate-200"
          aria-label="Close"
        >
          <X className="h-4 w-4" />
        </button>

        {sent ? (
          <div className="py-8 text-center">
            <CheckCircle2 className="mx-auto h-10 w-10 text-emerald-500" />
            <h3 className="mt-3 text-base font-black text-slate-900">Request received</h3>
            <p className="mt-1 text-xs text-slate-500">
              Our team will call you to activate the {chosen.name} plan. Nothing changes on your account
              until then.
            </p>
            <button
              type="button"
              onClick={onClose}
              className="mt-4 rounded-xl bg-brand-600 px-4 py-2 text-xs font-bold text-white hover:bg-brand-700"
            >
              Done
            </button>
          </div>
        ) : (
          <>
            <div className="flex items-center gap-2">
              <Sparkles className="h-4 w-4 text-brand-600" />
              <h3 className="text-base font-black text-slate-900">Upgrade your plan</h3>
            </div>
            <p className="mt-1 text-xs text-slate-500">
              Pick the plan you need. Our team activates it for you.
            </p>

            <div className="mt-3 space-y-2">
              {loadingPlans && !plans.length ? (
                <p className="flex items-center gap-2 rounded-xl border border-slate-200 p-3 text-[11px] text-slate-500">
                  <Loader2 className="h-3.5 w-3.5 animate-spin" /> Loading plans…
                </p>
              ) : null}
              {!loadingPlans && !plans.length ? (
                <p className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-[11px] text-amber-700">
                  Plans could not be loaded. Send a request and our team will help you choose.
                </p>
              ) : null}
              {plans.map((plan) => {
                const active = plan.code === planCode;
                const lines = Array.isArray(plan.enforced_lines) ? plan.enforced_lines.slice(0, 4) : [];
                return (
                  <button
                    key={plan.code}
                    type="button"
                    onClick={() => setPlanCode(plan.code)}
                    className={`w-full rounded-xl border p-3 text-left transition ${
                      active
                        ? 'border-brand-500 bg-brand-50/60 ring-1 ring-brand-200'
                        : 'border-slate-200 hover:border-slate-300'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-sm font-black text-slate-900">{plan.name}</span>
                      <span className="text-xs font-bold text-slate-700">{planPrice(plan)}</span>
                    </div>
                    <div className="mt-1 flex flex-wrap gap-x-3 gap-y-1">
                      {lines.map((line) => (
                        <span key={line} className="flex items-center gap-1 text-[11px] text-slate-500">
                          <CheckCircle2 className="h-3 w-3 text-emerald-500" /> {line}
                        </span>
                      ))}
                    </div>
                  </button>
                );
              })}
            </div>

            <div className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-2">
              <label className="block">
                <span className="mb-1 block text-[11px] font-bold text-slate-600">Phone</span>
                <input
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  placeholder="Number we can call"
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs focus:border-brand-400 focus:outline-none"
                />
              </label>
              <label className="block">
                <span className="mb-1 block text-[11px] font-bold text-slate-600">Note (optional)</span>
                <input
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                  placeholder="What do you need?"
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs focus:border-brand-400 focus:outline-none"
                />
              </label>
            </div>

            <div className="mt-4 flex flex-wrap items-center justify-end gap-2">
              {payments?.configured && (
                <button
                  type="button"
                  onClick={payNow}
                  disabled={busy}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-brand-300 px-4 py-2 text-xs font-bold text-brand-700 hover:bg-brand-50 disabled:opacity-60"
                >
                  {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : null}
                  Pay now
                </button>
              )}
              <button
                type="button"
                onClick={submit}
                disabled={busy}
                className="inline-flex items-center gap-1.5 rounded-xl bg-brand-600 px-4 py-2 text-xs font-bold text-white hover:bg-brand-700 disabled:opacity-60"
              >
                {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : null}
                Send request
              </button>
            </div>
            <p className="mt-2 text-[10px] text-slate-400">
              {payments?.configured
                ? 'Card payments are enabled. You can also ask our team to set it up.'
                : 'Online payment is coming soon — for now our team activates paid plans for you.'}
            </p>
          </>
        )}
      </div>
    </div>
  );
}
