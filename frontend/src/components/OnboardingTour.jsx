import React, { useEffect, useLayoutEffect, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { ArrowLeft, ArrowRight, HelpCircle, Sparkles, X } from 'lucide-react';

const SCHOOL_STEPS = [
  {
    selector: '[data-tour="overview-kpis"]',
    route: '/dashboard',
    title: '1. Campus Overview & Live KPIs',
    body: 'Track active students, online admissions, fee collections, and your live school website from one screen.',
    prefer: 'bottom',
  },
  {
    selector: '[data-tour="nav-admissions"]',
    route: '/dashboard',
    title: '2. Online Admissions Pipeline',
    body: 'Every parent form submitted on your school website lands here automatically. Review, schedule tests, and enroll into Students in 1 click.',
    prefer: 'right',
  },
  {
    selector: '[data-tour="nav-fees"]',
    route: '/dashboard',
    title: '3. Fee Management & Receipts',
    body: 'Bulk-assign class fees, collect instalments, print receipts, and track paid vs pending dues class-wise.',
    prefer: 'right',
  },
  {
    selector: '[data-tour="nav-automation"]',
    route: '/dashboard',
    title: '4. Fee Reminder Automation',
    body: 'Send fee-due reminders manually or schedule them at a fixed time — Email first, then WhatsApp, then SMS.',
    prefer: 'right',
  },
  {
    selector: '[data-tour="nav-website"]',
    route: '/dashboard',
    title: '5. Managed School Website & Theme Sync',
    body: 'Edit your school website pages, pick an institutional theme or custom crest color, and submit — your dashboard theme updates live.',
    prefer: 'right',
  },
];

const ADMIN_STEPS = [
  {
    selector: '[data-tour="nav-clients"]',
    route: '/admin/clients',
    title: '1. Clients',
    body: 'Provision a school in one click — the owner login, website, features and staff are all created here.',
    prefer: 'right',
  },
  {
    selector: '[data-tour="nav-clients"]',
    route: '/admin/clients',
    title: '2. Full Client Control',
    body: 'Select any client to edit its profile, publish its website, choose dashboard modules and manage its users.',
    prefer: 'right',
  },
];

export default function OnboardingTour({ schoolId, isAdmin = false, enabled = true }) {
  const storageKey = `eduvault_tour_done_${schoolId || 'guest'}`;
  const location = useLocation();
  const navigate = useNavigate();
  const steps = isAdmin ? ADMIN_STEPS : SCHOOL_STEPS;
  const homeRoute = isAdmin ? '/admin/clients' : '/dashboard';

  const [open, setOpen] = useState(false);
  const [stepIdx, setStepIdx] = useState(0);
  const [rect, setRect] = useState(null);

  // Quick Tour is Super Admin only — client dashboards stay clean.
  useEffect(() => {
    if (!schoolId || !enabled) return;
    if (location.pathname !== homeRoute) return;
    if (!localStorage.getItem(storageKey)) {
      const t = setTimeout(() => {
        setStepIdx(0);
        setOpen(true);
      }, 450);
      return () => clearTimeout(t);
    }
    return undefined;
  }, [schoolId, location.pathname, homeRoute, storageKey, enabled]);

  // Allow launching tour cleanly from sidebar button
  useEffect(() => {
    if (!enabled) return undefined;
    const handler = () => {
      setStepIdx(0);
      if (location.pathname !== homeRoute) navigate(homeRoute);
      setOpen(true);
    };
    window.addEventListener('eduvault:start-tour', handler);
    return () => window.removeEventListener('eduvault:start-tour', handler);
  }, [homeRoute, location.pathname, navigate, enabled]);

  const step = steps[stepIdx];

  useLayoutEffect(() => {
    if (!enabled || !open || !step) {
      setRect(null);
      return undefined;
    }
    if (step.route && location.pathname !== step.route) {
      navigate(step.route);
      return undefined;
    }

    const measure = () => {
      const el = document.querySelector(step.selector);
      if (!el) {
        setRect(null);
        return;
      }
      el.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
      const r = el.getBoundingClientRect();
      setRect({ top: r.top, left: r.left, width: r.width, height: r.height });
    };

    measure();
    const t = setTimeout(measure, 220);
    window.addEventListener('resize', measure);
    window.addEventListener('scroll', measure, true);
    return () => {
      clearTimeout(t);
      window.removeEventListener('resize', measure);
      window.removeEventListener('scroll', measure, true);
    };
  }, [open, stepIdx, step, location.pathname, navigate]);

  function closeTour() {
    localStorage.setItem(storageKey, '1');
    setOpen(false);
  }

  function startTour() {
    setStepIdx(0);
    if (location.pathname !== homeRoute) navigate(homeRoute);
    setOpen(true);
  }

  function computeCardStyle() {
    const cardW = 320;
    const cardH = 190;
    const pad = 14;
    const vw = window.innerWidth;
    const vh = window.innerHeight;

    if (!rect) {
      return { top: Math.max(80, vh / 2 - cardH / 2), left: Math.max(16, vw / 2 - cardW / 2), width: cardW };
    }

    const placements = {
      bottom: { top: rect.top + rect.height + pad, left: rect.left },
      top: { top: rect.top - cardH - pad, left: rect.left },
      right: { top: rect.top, left: rect.left + rect.width + pad },
      left: { top: rect.top, left: rect.left - cardW - pad },
    };

    const order = [step.prefer, 'bottom', 'right', 'top', 'left'];
    for (const dir of order) {
      const p = placements[dir];
      if (!p) continue;
      if (p.top >= 12 && p.top + cardH <= vh - 12 && p.left >= 12 && p.left + cardW <= vw - 12) {
        return { top: p.top, left: p.left, width: cardW };
      }
    }

    const fallback = placements[step.prefer] || placements.bottom;
    return {
      top: Math.min(Math.max(16, fallback.top), vh - cardH - 16),
      left: Math.min(Math.max(16, fallback.left), vw - cardW - 16),
      width: cardW,
    };
  }

  return (
    <>
      {enabled && open && step && (
        <div className="fixed inset-0 z-50 pointer-events-auto">
          <div className="fixed inset-0 bg-slate-950/50 transition-opacity" onClick={closeTour} />

          {rect && (
            <div
              className="fixed rounded-xl ring-4 ring-brand-400 shadow-[0_0_0_9999px_rgba(15,23,42,0.48)] pointer-events-none transition-all duration-300"
              style={{
                top: Math.max(4, rect.top - 5),
                left: Math.max(4, rect.left - 5),
                width: rect.width + 10,
                height: rect.height + 10,
              }}
            />
          )}

          <div
            className="fixed z-50 bg-white rounded-2xl shadow-2xl border border-brand-200 p-4 transition-all duration-300"
            style={computeCardStyle()}
          >
            <div className="flex items-center justify-between mb-2">
              <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-brand-50 text-brand-700 text-[11px] font-bold">
                <Sparkles className="w-3 h-3" /> Step {stepIdx + 1} of {steps.length}
              </span>
              <button
                type="button"
                onClick={closeTour}
                className="text-slate-400 hover:text-slate-700 text-xs inline-flex items-center gap-0.5 font-medium"
              >
                Skip <X className="w-3.5 h-3.5" />
              </button>
            </div>

            <h3 className="text-sm font-bold text-slate-900">{step.title}</h3>
            <p className="text-xs text-slate-600 mt-1 leading-relaxed">{step.body}</p>

            <div className="flex items-center justify-between mt-4 pt-3 border-t border-slate-100">
              <div className="flex gap-1">
                {steps.map((_, i) => (
                  <span
                    key={i}
                    className={`h-1.5 rounded-full transition-all ${
                      i === stepIdx ? 'w-5 bg-brand-600' : 'w-1.5 bg-slate-200'
                    }`}
                  />
                ))}
              </div>

              <div className="flex items-center gap-1.5">
                {stepIdx > 0 && (
                  <button
                    type="button"
                    onClick={() => setStepIdx((i) => i - 1)}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-200 text-xs font-semibold text-slate-600 hover:bg-slate-50"
                  >
                    <ArrowLeft className="w-3 h-3" /> Back
                  </button>
                )}
                {stepIdx < steps.length - 1 ? (
                  <button
                    type="button"
                    onClick={() => setStepIdx((i) => i + 1)}
                    className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-brand-600 hover:bg-brand-700 text-white text-xs font-semibold"
                  >
                    Next <ArrowRight className="w-3 h-3" />
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={closeTour}
                    className="inline-flex items-center gap-1 px-3.5 py-1.5 rounded-lg bg-brand-600 hover:bg-brand-700 text-white text-xs font-semibold"
                  >
                    Got it!
                  </button>
                )}
              </div>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
