import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Check, Crown, Sparkles, X } from 'lucide-react';
import { apiFetch } from '../api/client';
import { useAuth } from '../context/AuthContext';
import UpgradeDialog from './UpgradeDialog';

function dismissKey(schoolId) {
  return `freePlanCardDismissed:${schoolId}`;
}

/**
 * Confirms the automatic Free tier activation to a self-serve client.
 *
 * The plan is provisioned server-side at signup (and repaired on login), so this
 * card only mirrors `/billing/me/entitlements`: it is proof of activation, not a
 * gate. Dismissible per tenant; never rendered for paid tiers.
 */
export default function FreePlanCard() {
  const { school } = useAuth();
  const schoolId = school?.id;
  const planCode = (school?.plan_code || '').toLowerCase();
  const [ent, setEnt] = useState(null);
  const [hidden, setHidden] = useState(true);
  const [upgradeOpen, setUpgradeOpen] = useState(false);

  useEffect(() => {
    if (!schoolId) return undefined;
    let alive = true;
    setHidden(localStorage.getItem(dismissKey(schoolId)) === '1');
    apiFetch('/billing/me/entitlements')
      .then((res) => {
        if (alive) setEnt(res || null);
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [schoolId]);

  if (planCode !== 'free' || hidden) return null;

  const limits = ent?.limits || {};
  const remaining = ent?.remaining || {};
  const aiCap = Number(limits.ai_generations_per_month || 0);
  const aiLeft = Number(remaining.ai_builds ?? aiCap);

  // Bullets come from the entitlements the backend enforces (`limit_lines`), so
  // this card cannot drift from the plan row shown on the pricing page.
  const perks = [
    ...(Array.isArray(ent?.limit_lines) ? ent.limit_lines : ['1 website theme']),
    aiCap > 0 ? `${Math.max(0, aiLeft)} of ${aiCap} AI build${aiCap === 1 ? '' : 's'} left` : '',
  ].filter(Boolean);

  const dismiss = () => {
    if (schoolId) localStorage.setItem(dismissKey(schoolId), '1');
    setHidden(true);
  };

  return (
    <>
      <div className="rounded-2xl border border-emerald-200 bg-emerald-50/60 px-4 py-3">
        <div className="flex flex-wrap items-center gap-3">
          <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-600 px-2.5 py-1 text-[10px] font-bold uppercase tracking-wide text-white">
            <Check className="w-3 h-3" />
            Free plan active
          </span>
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-emerald-900">
            {perks.map((perk) => (
              <span key={perk} className="inline-flex items-center gap-1">
                <Check className="w-3 h-3 text-emerald-600" />
                {perk}
              </span>
            ))}
          </div>
          <div className="ml-auto flex items-center gap-2">
            <button
              type="button"
              onClick={() => setUpgradeOpen(true)}
              className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white hover:bg-slate-800"
            >
              <Crown className="w-3.5 h-3.5" />
              Upgrade
            </button>
            <Link
              to="/website-setup"
              className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-800 hover:underline"
            >
              <Sparkles className="w-3.5 h-3.5" />
              Build website
            </Link>
            <button
              type="button"
              onClick={dismiss}
              aria-label="Dismiss"
              className="rounded-md p-1 text-emerald-700/60 hover:bg-emerald-100 hover:text-emerald-900"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      </div>
      <UpgradeDialog open={upgradeOpen} onClose={() => setUpgradeOpen(false)} defaultPlan="growth" />
    </>
  );
}
