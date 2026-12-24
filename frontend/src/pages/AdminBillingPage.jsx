import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Archive,
  ArrowLeftRight,
  BadgeIndianRupee,
  BellRing,
  CalendarClock,
  Check,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Copy,
  CreditCard,
  FileText,
  Loader2,
  Mail,
  Pencil,
  Plug,
  Plus,
  Printer,
  Receipt,
  ReceiptText,
  RefreshCw,
  RotateCcw,
  Search,
  Send,
  Settings2,
  Sparkles,
  Trash2,
  TrendingUp,
  Wallet,
  X,
  XCircle,
} from 'lucide-react';
import { toast } from 'sonner';
import { apiFetch } from '../api/client';
import { money as fmtMoney, setCurrency, currencySymbol } from '../lib/currency';
import { useAuth } from '../context/AuthContext';
import { SkeletonPanel } from '../components/ui/Loading';
import PlanCard from '../components/billing/PlanCard';
import { previewPlan } from '../lib/planCard';

const ACCENT = '#EE6330';

const STATUS_STYLE = {
  paid: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  active: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  delivered: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  sent: 'bg-sky-50 text-sky-700 border-sky-200',
  partial: 'bg-amber-50 text-amber-700 border-amber-200',
  due_soon: 'bg-amber-50 text-amber-700 border-amber-200',
  trial: 'bg-indigo-50 text-indigo-700 border-indigo-200',
  overdue: 'bg-rose-50 text-rose-700 border-rose-200',
  past_due: 'bg-rose-50 text-rose-700 border-rose-200',
  cancelled: 'bg-slate-100 text-slate-600 border-slate-200',
  paused: 'bg-slate-100 text-slate-600 border-slate-200',
  void: 'bg-slate-100 text-slate-500 border-slate-200',
  draft: 'bg-slate-100 text-slate-600 border-slate-200',
  accepted: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  declined: 'bg-rose-50 text-rose-700 border-rose-200',
  expired: 'bg-slate-100 text-slate-600 border-slate-200',
  not_set: 'bg-slate-100 text-slate-600 border-slate-200',
  missing: 'bg-amber-50 text-amber-700 border-amber-200',
  none: 'bg-slate-100 text-slate-600 border-slate-200',
  setup: 'bg-slate-100 text-slate-600 border-slate-200',
};

const STATUS_LABEL = {
  not_set: 'No plan',
  missing: 'No plan',
  due_soon: 'Renewal soon',
  past_due: 'Past due',
  paid: 'Paid',
  partial: 'Part paid',
  accepted: 'Accepted',
  void: 'Void',
  expired: 'Expired',
};

const PLAN_STEPS = [
  { id: 1, label: 'Basics & Pricing', hint: 'Name, price, cycle & visibility' },
  { id: 2, label: 'Features & AI Quota', hint: 'AI quota, quotas & feature toggles' },
  { id: 3, label: 'Modules Included', hint: 'Which modules & caps this plan unlocks' },
  { id: 4, label: 'Card Copy & Review', hint: 'Included / not included lines & preview' },
];

const MODULE_FEATURE_MAP = {
  automation: 'email_automation',
  inquiries: 'inquiry_dashboard',
};
const FEATURE_MODULE_MAP = {
  email_automation: 'automation',
  inquiry_dashboard: 'inquiries',
};

const FEATURE_GROUPS = [
  {
    title: 'AI Writing',
    description: 'AI writes content on all pages; one write drafts the whole website.',
    quotaKeys: ['ai_generations_per_month'],
    featureKeys: ['ai_studio'],
  },
  {
    title: 'Website & Design',
    description: 'Theme editor, page editing and theme analytics.',
    quotaKeys: [],
    featureKeys: ['theme_editor', 'site_editor', 'theme_reports'],
  },
  {
    title: 'Team & Access',
    description: 'Seats, domains, integrations and white label.',
    quotaKeys: ['staff_seats', 'custom_domains'],
    featureKeys: ['team_roles', 'api_access', 'white_label', 'plugins', 'priority_support', 'setup_support'],
  },
  {
    title: 'Communication & Marketing',
    description: 'Enquiries, email and booking capabilities.',
    quotaKeys: [],
    featureKeys: ['email_send', 'email_automation', 'email_scheduler', 'appointment_booking', 'inquiry_dashboard'],
  },
];

const CYCLES = [
  { id: 'monthly', label: 'Monthly' },
  { id: 'quarterly', label: 'Quarterly' },
  { id: 'half_yearly', label: 'Half-yearly' },
  { id: 'yearly', label: 'Yearly' },
  { id: 'one_time', label: 'One-time' },
];

const PAYMENT_METHODS = [
  { id: 'upi', label: 'UPI' },
  { id: 'bank', label: 'Bank transfer' },
  { id: 'cash', label: 'Cash' },
  { id: 'card', label: 'Card' },
  { id: 'cheque', label: 'Cheque' },
  { id: 'other', label: 'Other' },
];

const money = (value, override) => fmtMoney(value, override);


const shortDate = (value) => {
  if (!value) return '—';
  const d = new Date(`${String(value).slice(0, 10)}T00:00:00`);
  if (Number.isNaN(d.getTime())) return value;
  return d.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' });
};

const todayIso = () => new Date().toISOString().slice(0, 10);
const shiftDays = (days) => {
  const d = new Date();
  d.setDate(d.getDate() + days);
  return d.toISOString().slice(0, 10);
};

function Chip({ status, children }) {
  const style = STATUS_STYLE[status] || STATUS_STYLE.draft;
  return (
    <span className={`inline-flex items-center rounded-full border px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide ${style}`}>
      {children || STATUS_LABEL[status] || status || '—'}
    </span>
  );
}

function Modal({ open, onClose, title, subtitle, children, wide = false, footer = null, bodyId = undefined }) {
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-black/40 p-4 sm:p-6">
      <div
        className={`relative my-4 w-full ${wide ? 'max-w-5xl' : 'max-w-2xl'} rounded-2xl border border-orange-100 bg-white shadow-2xl`}
      >
        <div className="flex items-start justify-between gap-4 border-b border-orange-100 px-5 py-4">
          <div>
            <h3 className="text-base font-bold text-[#1D2B4F]">{title}</h3>
            {subtitle && <p className="mt-0.5 text-xs text-slate-500">{subtitle}</p>}
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-full p-1.5 text-slate-400 transition hover:bg-slate-100 hover:text-slate-700"
            aria-label="Close"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
        <div id={bodyId} className="max-h-[74vh] overflow-y-auto px-5 py-4">{children}</div>
        {footer && <div className="flex flex-wrap items-center justify-end gap-2 border-t border-orange-100 px-5 py-3">{footer}</div>}
      </div>
    </div>
  );
}

function Field({ label, hint, children, className = '' }) {
  return (
    <label className={`block text-[11px] font-semibold text-slate-600 ${className}`}>
      {label}
      <div className="mt-1">{children}</div>
      {hint && <span className="mt-1 block text-[10px] font-normal text-slate-400">{hint}</span>}
    </label>
  );
}

const inputClass =
  'w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm font-normal text-[#1D2B4F] outline-none transition focus:border-[#EE6330]';

function Kpi({ icon: Icon, label, value, hint, tone = 'slate' }) {
  const tones = {
    slate: 'text-[#1D2B4F]',
    emerald: 'text-emerald-600',
    rose: 'text-rose-600',
    amber: 'text-amber-600',
    indigo: 'text-indigo-600',
  };
  return (
    <div className="rounded-2xl border border-orange-100 bg-white p-4 shadow-sm">
      <div className="flex items-center gap-2 text-[10px] font-bold uppercase tracking-wide text-slate-400">
        <Icon className="h-3.5 w-3.5" />
        {label}
      </div>
      <div className={`mt-2 text-xl font-extrabold tracking-tight ${tones[tone] || tones.slate}`}>{value}</div>
      {hint && <div className="mt-1 text-[10px] text-slate-400">{hint}</div>}
    </div>
  );
}

const emptyDoc = (type, taxPercent = 18) => ({
  id: null,
  doc_type: type,
  school_id: '',
  client_name: '',
  client_email: '',
  client_phone: '',
  client_address: '',
  status: 'draft',
  issue_date: todayIso(),
  due_date: shiftDays(type === 'quotation' ? 15 : 7),
  period_start: '',
  period_end: '',
  lines: [{ description: '', quantity: 1, rate: '' }],
  discount: '',
  tax_percent: taxPercent,
  notes: '',
  terms: '',
});

export default function AdminBillingPage() {
  const { hasPermission } = useAuth();
  const canBilling = hasPermission('platform.billing.manage');

  const [tab, setTab] = useState('overview');
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState('');
  const [overview, setOverview] = useState(null);
  const [clients, setClients] = useState([]);
  const [allClients, setAllClients] = useState([]);
  const [clientSummary, setClientSummary] = useState({});
  const [clientQuery, setClientQuery] = useState('');
  const [clientFilter, setClientFilter] = useState('all');
  const [plans, setPlans] = useState([]);
  const [catalog, setCatalog] = useState(null);
  const [settings, setSettings] = useState(null);
  const [settingsForm, setSettingsForm] = useState({});
  useEffect(() => {
    if (settings?.currency) setCurrency(settings.currency);
  }, [settings?.currency]);
  const [documents, setDocuments] = useState([]);
  const [docStatus, setDocStatus] = useState('all');
  const [docQuery, setDocQuery] = useState('');
  const [docTotal, setDocTotal] = useState(0);
  const [docBuckets, setDocBuckets] = useState({});
  const [docLoadingMore, setDocLoadingMore] = useState(false);

  const [clientDetail, setClientDetail] = useState(null);
  const [clientDetailLoading, setClientDetailLoading] = useState(false);
  const [subForm, setSubForm] = useState(null);
  const [serviceForm, setServiceForm] = useState({ name: '', amount: '', cycle: 'monthly', quantity: 1 });

  const [docEditor, setDocEditor] = useState(null);
  const [docSaving, setDocSaving] = useState(false);
  const [sendTarget, setSendTarget] = useState(null);
  const [sendForm, setSendForm] = useState({ to: '', subject: '', message: '' });
  const [payTarget, setPayTarget] = useState(null);
  const [payForm, setPayForm] = useState({ amount: '', method: 'upi', reference: '', paid_on: todayIso(), note: '' });
  const [planEditor, setPlanEditor] = useState(null);
  const [planStep, setPlanStep] = useState(1);
  const [planMaxStep, setPlanMaxStep] = useState(1);
  const [planError, setPlanError] = useState('');
  // Card lines for the unsaved draft, straight from the same server helper the
  // saved plan and `/public/plans` use — the preview cannot invent its own list.
  const [planPreview, setPlanPreview] = useState(null);
  const [planPreviewBusy, setPlanPreviewBusy] = useState(false);
  const [reminderDays, setReminderDays] = useState(30);

  // Orders tab (the "My Orders" ledger across every tenant).
  const [orders, setOrders] = useState([]);
  const [ordersTotal, setOrdersTotal] = useState(0);
  const [scheduledChanges, setScheduledChanges] = useState([]);
  const [orderQuery, setOrderQuery] = useState('');
  const [orderStatus, setOrderStatus] = useState('all');
  const [ordersLoading, setOrdersLoading] = useState(false);

  const activePlanList = useMemo(() => plans.filter((p) => p.is_active), [plans]);

  // One debounced call to the server preview while the editor is open. The
  // editor used to rebuild the list locally, so its order and wording drifted
  // from the published card; now both read `plans.plan_card` output.
  const previewDraft = planEditor
    ? {
        code: planEditor.code || '',
        name: planEditor.name || '',
        description: planEditor.description || '',
        price: planEditor.custom_price ? null : Number(planEditor.price || 0),
        billing_cycle: planEditor.billing_cycle,
        custom_price: Boolean(planEditor.custom_price),
        features: String(planEditor.features_text || '')
          .split('\n')
          .map((line) => line.trim())
          .filter(Boolean),
        not_included: String(planEditor.not_included_text || '')
          .split('\n')
          .map((line) => line.trim())
          .filter(Boolean),
        limits: planEditor.limits || {},
        modules: planEditor.modules || [],
        modules_by_category: planEditor.modules_by_category || {},
      }
    : null;
  const previewKey = previewDraft ? JSON.stringify(previewDraft) : '';

  useEffect(() => {
    if (!previewDraft) {
      setPlanPreview(null);
      return undefined;
    }
    const controller = new AbortController();
    const timer = setTimeout(() => {
      setPlanPreviewBusy(true);
      apiFetch('/admin/billing/plans/preview', {
        method: 'POST',
        body: JSON.stringify(previewDraft),
        signal: controller.signal,
      })
        .then((res) => setPlanPreview(res))
        .catch((error) => {
          if (error?.name !== 'AbortError') {
            /* keep the last good lines; the save path still validates */
          }
        })
        .finally(() => setPlanPreviewBusy(false));
    }, 300);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [previewKey]);

  async function loadOrders() {
    setOrdersLoading(true);
    try {
      const params = new URLSearchParams();
      if (orderQuery.trim()) params.set('q', orderQuery.trim());
      if (orderStatus && orderStatus !== 'all') params.set('status', orderStatus);
      params.set('limit', '100');
      const data = await apiFetch(`/admin/billing/orders?${params.toString()}`);
      setOrders(Array.isArray(data?.items) ? data.items : []);
      setOrdersTotal(Number(data?.total || 0));
      await loadScheduledChanges();
    } finally {
      setOrdersLoading(false);
    }
  }

  // Prorated changes the engine will land on their own (downgrades, deferrals).
  async function loadScheduledChanges() {
    try {
      const data = await apiFetch('/admin/billing/plan-changes?status=scheduled&limit=50');
      setScheduledChanges(Array.isArray(data?.items) ? data.items : []);
    } catch {
      setScheduledChanges([]);
    }
  }

  async function applyChangeNow(changeId) {
    try {
      await apiFetch(`/admin/billing/plan-changes/${changeId}/apply`, { method: 'POST' });
      toast.success('Plan change applied.');
      await loadOrders();
      await loadClients();
    } catch (error) {
      toast.error(error?.message || 'Could not apply this change.');
    }
  }

  async function cancelChange(changeId) {
    try {
      await apiFetch(`/admin/billing/plan-changes/${changeId}/cancel`, { method: 'POST' });
      toast.success('Plan change cancelled.');
      await loadScheduledChanges();
    } catch (error) {
      toast.error(error?.message || 'Could not cancel this change.');
    }
  }

  async function loadOverview() {
    const data = await apiFetch('/admin/billing/overview');
    setOverview(data);
  }

  async function loadClients(filterOverride) {
    const filter = filterOverride || clientFilter;
    const params = new URLSearchParams();
    if (clientQuery.trim()) params.set('q', clientQuery.trim());
    if (filter && filter !== 'all') params.set('status', filter);
    const data = await apiFetch(`/admin/billing/clients?${params.toString()}`);
    setClients(data.clients || []);
    setClientSummary(data.summary || {});
  }

  async function loadAllClients() {
    const data = await apiFetch('/admin/billing/clients?limit=500');
    setAllClients(data.clients || []);
  }

  async function loadPlans() {
    const [data, meta] = await Promise.all([
      apiFetch('/admin/billing/plans'),
      apiFetch('/admin/billing/catalog').catch(() => null),
    ]);
    setPlans(data.plans || []);
    if (meta) setCatalog(meta);
  }

  async function loadSettings() {
    const data = await apiFetch('/admin/billing/settings');
    setSettings(data.settings || {});
    setSettingsForm(data.settings || {});
  }

  async function loadDocuments(type, { append = false } = {}) {
    const params = new URLSearchParams({ doc_type: type, limit: '100' });
    if (docStatus !== 'all') params.set('status', docStatus);
    if (docQuery.trim()) params.set('q', docQuery.trim());
    if (append) params.set('offset', String(documents.length));
    const data = await apiFetch(`/admin/billing/documents?${params.toString()}`);
    setDocuments((prev) => (append ? [...prev, ...(data.documents || [])] : data.documents || []));
    setDocTotal(data.total || 0);
    setDocBuckets(data.statuses || {});
  }

  async function bootstrap() {
    setLoading(true);
    try {
      await Promise.all([loadOverview(), loadPlans(), loadSettings()]);
      await Promise.all([loadClients(), loadAllClients()]);
    } catch (error) {
      toast.error(error?.message || 'Could not load billing data.');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    bootstrap();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Deep links from Client Control: ?client=<school_id> opens that client,
  // ?doc=<id> opens one document. Keeps Documents → "Open" a real action.
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const docId = params.get('doc');
    const schoolId = params.get('client');
    if (docId) {
      setTab('invoices');
      openDocument(Number(docId));
    } else if (schoolId) {
      setTab('clients');
      openClient(Number(schoolId));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (tab === 'invoices' || tab === 'quotations') {
      loadDocuments(tab === 'invoices' ? 'invoice' : 'quotation').catch((error) =>
        toast.error(error?.message || 'Could not load documents.'),
      );
    }
    if (tab === 'clients') {
      loadClients().catch(() => {});
    }
    if (tab === 'renewals') {
      // Renewals must ignore the Clients-tab filter, or the list goes empty.
      loadClients('all').catch(() => {});
    }
    if (tab === 'orders') {
      loadOrders().catch((error) => toast.error(error?.message || 'Could not load orders.'));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tab, docStatus]);

  async function refreshAll() {
    setBusy('refresh');
    try {
      await Promise.all([loadOverview(), loadClients(), loadAllClients(), loadPlans(), loadSettings()]);
      if (tab === 'invoices') await loadDocuments('invoice');
      if (tab === 'quotations') await loadDocuments('quotation');
      toast.success('Billing data refreshed.');
    } catch (error) {
      toast.error(error?.message || 'Refresh failed.');
    } finally {
      setBusy('');
    }
  }

  // ── client drawer ────────────────────────────────────────────────────────
  async function openClient(schoolId) {
    setClientDetailLoading(true);
    setClientDetail({ school_id: schoolId });
    try {
      const data = await apiFetch(`/admin/billing/clients/${schoolId}`);
      setClientDetail(data);
      const sub = data.subscription || {};
      setSubForm({
        plan_id: sub.plan_id || '',
        status: sub.status === 'none' ? 'active' : sub.status,
        billing_cycle: sub.billing_cycle || 'monthly',
        price: sub.price ?? '',
        discount_percent: sub.discount_percent ?? 0,
        seats: sub.seats ?? 1,
        started_on: sub.started_on || todayIso(),
        renews_on: sub.renews_on || '',
        auto_renew: sub.auto_renew !== false,
        notes: sub.notes || '',
        limits: { ...(sub.limits || {}) },
      });
      setServiceForm({ name: '', amount: '', cycle: 'monthly', quantity: 1 });
    } catch (error) {
      toast.error(error?.message || 'Could not open client billing.');
      setClientDetail(null);
    } finally {
      setClientDetailLoading(false);
    }
  }

  async function saveSubscription() {
    if (!clientDetail) return;
    setBusy('subscription');
    try {
      await apiFetch(`/admin/billing/clients/${clientDetail.client.school_id}/subscription`, {
        method: 'PUT',
        body: JSON.stringify({
          plan_id: subForm.plan_id ? Number(subForm.plan_id) : null,
          status: subForm.status,
          billing_cycle: subForm.billing_cycle,
          price: subForm.price === '' ? null : Number(subForm.price),
          discount_percent: Number(subForm.discount_percent || 0),
          seats: Number(subForm.seats || 1),
          started_on: subForm.started_on,
          renews_on: subForm.renews_on,
          auto_renew: subForm.auto_renew,
          notes: subForm.notes,
          limits: subForm.limits || {},
        }),
      });
      toast.success('Subscription saved.');
      await openClient(clientDetail.client.school_id);
      await Promise.all([loadOverview(), loadClients()]);
    } catch (error) {
      toast.error(error?.message || 'Could not save subscription.');
    } finally {
      setBusy('');
    }
  }

  // Prorated switch: the engine prices it, the desk reads the breakdown out and
  // then applies it (or schedules it for the next renewal).
  async function changePlanProrated() {
    if (!clientDetail) return;
    const schoolId = clientDetail.client.school_id;
    const planId = subForm.plan_id ? Number(subForm.plan_id) : null;
    if (!planId) {
      toast.error('Choose a plan first.');
      return;
    }
    setBusy('change-plan');
    try {
      const quote = await apiFetch(
        `/admin/billing/clients/${schoolId}/plan-change/quote?plan_id=${planId}&billing_cycle=${encodeURIComponent(subForm.billing_cycle || '')}`,
      );
      const summary = [
        `Change type: ${String(quote.change_type || '').replace('_', ' ')}`,
        quote.prorated ? `Unused credit: -${money(quote.credit)}` : null,
        `Charge: ${money(quote.charge)}`,
        quote.tax_minor ? `Tax: ${money(quote.tax)}` : null,
        `Payable: ${money(quote.total)}`,
        `Effective: ${quote.effective_on}, renews ${quote.renewal_on}`,
      ]
        .filter(Boolean)
        .join('\n');
      if (!window.confirm(`${summary}\n\nApply this change now?`)) {
        setBusy('');
        return;
      }
      await apiFetch(`/admin/billing/clients/${schoolId}/plan-change`, {
        method: 'POST',
        body: JSON.stringify({
          plan_id: planId,
          billing_cycle: subForm.billing_cycle || null,
          confirm: true,
          apply_now: true,
          note: subForm.notes || '',
        }),
      });
      toast.success('Plan changed.');
      await openClient(schoolId);
      await Promise.all([loadOverview(), loadClients(), loadScheduledChanges()]);
    } catch (error) {
      toast.error(error?.message || 'Could not change this plan.');
    } finally {
      setBusy('');
    }
  }

  async function resetClientUsage() {
    if (!clientDetail) return;
    if (!window.confirm('Reset this month\'s theme-edit / AI usage for this client?')) return;
    setBusy('entitlements');
    try {
      await apiFetch(`/admin/billing/clients/${clientDetail.client.school_id}/entitlements/reset`, { method: 'POST' });
      toast.success('Usage reset for this month.');
      await openClient(clientDetail.client.school_id);
    } catch (error) {
      toast.error(error?.message || 'Could not reset usage.');
    } finally {
      setBusy('');
    }
  }

  async function applyPlanModules() {
    if (!clientDetail) return;
    setBusy('entitlements');
    try {
      const data = await apiFetch(`/admin/billing/clients/${clientDetail.client.school_id}/entitlements/apply-modules`, {
        method: 'POST',
      });
      const keys = (data.enabled_modules || []).join(', ');
      toast.success(keys ? `Modules enabled: ${keys}` : 'Already in sync with the plan.');
      await openClient(clientDetail.client.school_id);
    } catch (error) {
      toast.error(error?.message || 'Could not apply plan modules.');
    } finally {
      setBusy('');
    }
  }

  async function addService() {
    if (!clientDetail || !serviceForm.name.trim()) {
      toast.error('Enter a service name.');
      return;
    }
    setBusy('service');
    try {
      await apiFetch(`/admin/billing/clients/${clientDetail.client.school_id}/services`, {
        method: 'POST',
        body: JSON.stringify({
          name: serviceForm.name,
          amount: Number(serviceForm.amount || 0),
          cycle: serviceForm.cycle,
          quantity: Number(serviceForm.quantity || 1),
        }),
      });
      toast.success('Service added.');
      setServiceForm({ name: '', amount: '', cycle: 'monthly', quantity: 1 });
      await openClient(clientDetail.client.school_id);
      await Promise.all([loadOverview(), loadClients()]);
    } catch (error) {
      toast.error(error?.message || 'Could not add service.');
    } finally {
      setBusy('');
    }
  }

  async function removeService(service) {
    if (!clientDetail) return;
    if (!window.confirm(`Remove “${service.name}” from this client?`)) return;
    setBusy(`service-${service.id}`);
    try {
      await apiFetch(`/admin/billing/clients/${clientDetail.client.school_id}/services/${service.id}`, {
        method: 'DELETE',
      });
      toast.success('Service removed.');
      await openClient(clientDetail.client.school_id);
      await Promise.all([loadOverview(), loadClients()]);
    } catch (error) {
      toast.error(error?.message || 'Could not remove service.');
    } finally {
      setBusy('');
    }
  }

  async function generateInvoice(schoolId, type = 'invoice') {
    setBusy(`generate-${schoolId}`);
    try {
      const data = await apiFetch(`/admin/billing/clients/${schoolId}/generate-invoice`, {
        method: 'POST',
        body: JSON.stringify({ doc_type: type, include_services: true, due_days: 7 }),
      });
      toast.success(`${type === 'quotation' ? 'Quotation' : 'Invoice'} ${data.document.number} created.`);
      if (clientDetail) await openClient(schoolId);
      await Promise.all([loadOverview(), loadClients()]);
      setDocEditor({ ...data.document, lines: data.document.lines.map((line) => ({ ...line, rate: line.rate })) });
      setTab(type === 'quotation' ? 'quotations' : 'invoices');
    } catch (error) {
      toast.error(error?.message || 'Could not generate document.');
    } finally {
      setBusy('');
    }
  }

  // ── documents ────────────────────────────────────────────────────────────
  function newDocument(type) {
    setDocEditor(emptyDoc(type, Number(settings?.default_tax_percent ?? 18)));
  }

  function editDocument(doc) {
    setDocEditor({
      ...doc,
      lines: (doc.lines || []).map((line) => ({
        description: line.description,
        quantity: line.quantity,
        rate: line.rate,
        note: line.note || '',
      })),
      discount: doc.discount || '',
      tax_percent: doc.tax_percent ?? 18,
    });
  }

  function setDocField(key, value) {
    setDocEditor((prev) => ({ ...prev, [key]: value }));
  }

  function setLine(index, key, value) {
    setDocEditor((prev) => {
      const lines = [...prev.lines];
      lines[index] = { ...lines[index], [key]: value };
      return { ...prev, lines };
    });
  }

  function addLine() {
    setDocEditor((prev) => ({ ...prev, lines: [...prev.lines, { description: '', quantity: 1, rate: '' }] }));
  }

  function removeLine(index) {
    setDocEditor((prev) => ({ ...prev, lines: prev.lines.filter((_, i) => i !== index) }));
  }

  function onPickClient(value) {
    const id = value ? Number(value) : '';
    const client = allClients.find((row) => row.school_id === id);
    setDocEditor((prev) => ({
      ...prev,
      school_id: id,
      client_name: client?.school_name || prev.client_name,
      client_email: client?.email || prev.client_email,
      client_phone: client?.phone || prev.client_phone,
      client_address: client?.city ? `${client.city}, India` : prev.client_address,
    }));
  }

  async function applySubscriptionLines() {
    if (!docEditor?.school_id) {
      toast.error('Pick a client first.');
      return;
    }
    try {
      const data = await apiFetch(`/admin/billing/clients/${docEditor.school_id}`);
      const sub = data.subscription || {};
      const lines = [];
      if (sub.configured) {
        lines.push({
          description: `${sub.plan_name || 'Subscription'} — ${sub.billing_cycle_label} plan`,
          quantity: 1,
          rate: sub.price || 0,
        });
      }
      (data.services || [])
        .filter((item) => item.is_active)
        .forEach((item) => {
          lines.push({ description: item.name, quantity: item.quantity || 1, rate: item.amount || 0 });
        });
      if (!lines.length) {
        toast.error('This client has no plan or services yet.');
        return;
      }
      const planAmount = sub.configured ? Number(sub.price || 0) : 0;
      const planDiscount = Math.round((planAmount * Number(sub.discount_percent || 0)) / 100);
      setDocEditor((prev) => ({
        ...prev,
        lines,
        discount: planDiscount || prev.discount || '',
        period_start: sub.started_on || prev.period_start,
        period_end: sub.renews_on || prev.period_end,
      }));
      toast.success('Subscription and services added to the document.');
    } catch (error) {
      toast.error(error?.message || 'Could not load subscription.');
    }
  }

  const docTotals = useMemo(() => {
    if (!docEditor) return { subtotal: 0, discount: 0, tax: 0, total: 0 };
    const subtotal = (docEditor.lines || []).reduce(
      (sum, line) => sum + Number(line.quantity || 0) * Number(line.rate || 0),
      0,
    );
    const discount = Math.max(0, Math.min(Number(docEditor.discount || 0), subtotal));
    const tax = Math.round((subtotal - discount) * (Number(docEditor.tax_percent || 0) / 100) * 100) / 100;
    return { subtotal, discount, tax, total: Math.round((subtotal - discount + tax) * 100) / 100 };
  }, [docEditor]);

  async function saveDocument(closeAfter = false) {
    if (!docEditor) return;
    const lines = (docEditor.lines || []).filter((line) => String(line.description || '').trim());
    if (!lines.length) {
      toast.error('Add at least one line item.');
      return;
    }
    setDocSaving(true);
    try {
      const payload = {
        doc_type: docEditor.doc_type,
        school_id: docEditor.school_id ? Number(docEditor.school_id) : null,
        client_name: docEditor.client_name || '',
        client_email: docEditor.client_email || '',
        client_phone: docEditor.client_phone || '',
        client_address: docEditor.client_address || '',
        status: docEditor.status || 'draft',
        issue_date: docEditor.issue_date,
        due_date: docEditor.due_date,
        period_start: docEditor.period_start || '',
        period_end: docEditor.period_end || '',
        lines: lines.map((line) => ({
          description: line.description,
          quantity: Number(line.quantity || 1),
          rate: Number(line.rate || 0),
          note: line.note || '',
        })),
        discount: Number(docEditor.discount || 0),
        tax_percent: Number(docEditor.tax_percent || 0),
        notes: docEditor.notes || '',
        terms: docEditor.terms || '',
      };
      const saved = docEditor.id
        ? await apiFetch(`/admin/billing/documents/${docEditor.id}`, { method: 'PUT', body: JSON.stringify(payload) })
        : await apiFetch('/admin/billing/documents', { method: 'POST', body: JSON.stringify(payload) });
      toast.success(`${saved.doc_type === 'quotation' ? 'Quotation' : 'Invoice'} ${saved.number} saved.`);
      setDocEditor(closeAfter ? null : { ...saved, lines: saved.lines.map((line) => ({ ...line, rate: line.rate })) });
      await Promise.all([loadOverview(), tab === 'invoices' ? loadDocuments('invoice') : tab === 'quotations' ? loadDocuments('quotation') : Promise.resolve()]);
    } catch (error) {
      toast.error(error?.message || 'Could not save document.');
    } finally {
      setDocSaving(false);
    }
  }

  async function openDocument(docId) {
    try {
      const data = await apiFetch(`/admin/billing/documents/${docId}`);
      editDocument(data.document);
    } catch (error) {
      toast.error(error?.message || 'Could not open document.');
    }
  }

  async function pdfPreview(doc) {
    if (!doc) return;
    const draft = (doc.status || 'draft') === 'draft';
    window.open(`/api/v1/public/billing/${doc.public_token}${draft ? '?preview=1' : ''}`, '_blank', 'noopener');
  }

  async function voidDocument(doc) {
    if (!window.confirm(`Void ${doc.number}? This cannot be undone.`)) return;
    setBusy(`void-${doc.id}`);
    try {
      await apiFetch(`/admin/billing/documents/${doc.id}/void`, { method: 'POST' });
      toast.success(`${doc.number} voided.`);
      await Promise.all([loadOverview(), loadDocuments(doc.doc_type)]);
    } catch (error) {
      toast.error(error?.message || 'Could not void document.');
    } finally {
      setBusy('');
    }
  }

  async function deleteDocument(doc) {
    if (!window.confirm(`Delete draft ${doc.number}?`)) return;
    setBusy(`delete-${doc.id}`);
    try {
      await apiFetch(`/admin/billing/documents/${doc.id}`, { method: 'DELETE' });
      toast.success('Draft deleted.');
      await loadDocuments(doc.doc_type);
    } catch (error) {
      toast.error(error?.message || 'Could not delete document.');
    } finally {
      setBusy('');
    }
  }

  async function convertDoc(doc) {
    setBusy(`convert-${doc.id}`);
    try {
      const invoice = await apiFetch(`/admin/billing/documents/${doc.id}/convert`, {
        method: 'POST',
        body: JSON.stringify({}),
      });
      toast.success(`Converted to invoice ${invoice.number}.`);
      setDocEditor({ ...invoice, lines: invoice.lines.map((line) => ({ ...line, rate: line.rate })) });
      await Promise.all([loadOverview(), loadDocuments('quotation')]);
      setTab('invoices');
    } catch (error) {
      toast.error(error?.message || 'Could not convert quotation.');
    } finally {
      setBusy('');
    }
  }

  async function duplicateDoc(doc) {
    setBusy(`duplicate-${doc.id}`);
    try {
      const clone = await apiFetch(`/admin/billing/documents/${doc.id}/duplicate`, {
        method: 'POST',
        body: JSON.stringify({}),
      });
      toast.success(`Renewal invoice ${clone.number} created.`);
      setDocEditor({ ...clone, lines: clone.lines.map((line) => ({ ...line, rate: line.rate })) });
      await loadDocuments('invoice');
    } catch (error) {
      toast.error(error?.message || 'Could not renew invoice.');
    } finally {
      setBusy('');
    }
  }

  function openSend(doc) {
    setSendTarget(doc);
    setSendForm({
      to: doc.client_email || '',
      subject: `${doc.doc_type === 'quotation' ? 'Quotation' : 'Invoice'} ${doc.number} · ${settings?.company_name || 'SELECTION AIM'}`,
      message:
        doc.doc_type === 'quotation'
          ? `Hi ${doc.client_name || 'there'},\n\nPlease find our quotation ${doc.number} for the services discussed.\n\nHappy to walk you through anything.\n`
          : `Hi ${doc.client_name || 'there'},\n\nPlease find invoice ${doc.number} for the current billing period.\n\nThank you for your business.\n`,
    });
  }

  async function sendDocument() {
    if (!sendTarget) return;
    setBusy('send');
    try {
      const result = await apiFetch(`/admin/billing/documents/${sendTarget.id}/send`, {
        method: 'POST',
        body: JSON.stringify({ ...sendForm, mark_sent: true }),
      });
      toast.success(`Emailed ${sendTarget.number} to ${result.to}`);
      setSendTarget(null);
      setDocEditor((prev) =>
        prev && prev.id === result.document.id ? { ...prev, status: result.document.status, sent_at: result.document.sent_at } : prev,
      );
      await Promise.all([loadOverview(), loadDocuments(sendTarget.doc_type)]);
    } catch (error) {
      toast.error(error?.message || 'Email delivery failed.');
    } finally {
      setBusy('');
    }
  }

  function copyLink(doc) {
    const url = `${window.location.origin}/api/v1/public/billing/${doc.public_token}`;
    navigator.clipboard?.writeText(url);
    toast.success('Share link copied.');
  }

  function openPayment(doc) {
    setPayTarget(doc);
    setPayForm({ amount: doc.balance || '', method: 'upi', reference: '', paid_on: todayIso(), note: '' });
  }

  async function submitPayment() {
    if (!payTarget) return;
    setBusy('payment');
    try {
      const data = await apiFetch(`/admin/billing/documents/${payTarget.id}/payments`, {
        method: 'POST',
        body: JSON.stringify({
          amount: Number(payForm.amount || 0),
          method: payForm.method,
          reference: payForm.reference,
          paid_on: payForm.paid_on,
          note: payForm.note,
        }),
      });
      toast.success(
        data.document.status === 'paid'
          ? `${payTarget.number} is fully paid.`
          : `Payment recorded · balance ${money(data.document.balance)}.`,
      );
      setPayTarget(null);
      await Promise.all([loadOverview(), loadDocuments(payTarget.doc_type), loadClients()]);
      if (clientDetail) await openClient(clientDetail.client.school_id);
    } catch (error) {
      toast.error(error?.message || 'Could not record payment.');
    } finally {
      setBusy('');
    }
  }

  // ── plans & settings ─────────────────────────────────────────────────────
  function defaultLimits() {
    const out = {};
    (catalog?.quotas || []).forEach((row) => { out[row.key] = Number(row.default || 0); });
    (catalog?.features || []).forEach((row) => { out[row.key] = false; });
    return out;
  }

  // Quotas owned by a module are edited inside that module, not in the quota grid.
  function moduleBoundQuotaKeys() {
    const out = new Set();
    Object.values(catalog?.module_limits || {}).forEach((rows) => {
      (rows || []).forEach((row) => out.add(row.key));
    });
    return out;
  }

  // Module entitlement editor: "all" categories or one vertical at a time.
  function activeModulesFor(editor, tab) {
    if (!editor) return [];
    if (tab === 'all') return editor.modules || [];
    const byCat = editor.modules_by_category || {};
    if (Object.prototype.hasOwnProperty.call(byCat, tab)) return byCat[tab] || [];
    return editor.modules || [];
  }

  function activeModules(editor) {
    return activeModulesFor(editor, editor?.moduleTab || 'all');
  }

  function moduleDefaultsForTab(tab, limits = {}) {
    const categories = catalog?.categories || [];
    const raw = tab === 'all'
      ? [...new Set(categories.flatMap((c) => c.modules || []))]
      : [...(categories.find((c) => c.key === tab)?.modules || [])];
    const out = raw.filter((key) => {
      const flag = MODULE_FEATURE_MAP[key];
      return !flag || Boolean(limits?.[flag]);
    });
    Object.entries(MODULE_FEATURE_MAP).forEach(([mod, flag]) => {
      if (limits?.[flag] && !out.includes(mod)) out.push(mod);
    });
    return [...new Set(out)];
  }

  function moduleActivatedByDefault(editor, key, tab) {
    const flag = MODULE_FEATURE_MAP[key];
    if (flag) return Boolean(editor?.limits?.[flag]);
    const categories = catalog?.categories || [];
    if (tab === 'all') {
      return categories.length > 0 && categories.every((c) => (c.modules || []).includes(key));
    }
    return Boolean((categories.find((c) => c.key === tab)?.modules || []).includes(key));
  }

  function isModulePicked(editor, key) {
    if (!editor) return false;
    const tab = editor.moduleTab || 'all';
    const byCat = editor.modules_by_category || {};
    const hasExplicit = tab === 'all'
      ? (editor.modules || []).length > 0
      : Object.prototype.hasOwnProperty.call(byCat, tab) || (editor.modules || []).length > 0;
    if (hasExplicit) return activeModulesFor(editor, tab).includes(key);
    return moduleActivatedByDefault(editor, key, tab);
  }

  function withModuleInExplicitLists(editor, mod, on) {
    const modules = [...(editor.modules || [])];
    const byCat = {};
    let changed = false;
    if (modules.length > 0) {
      const idx = modules.indexOf(mod);
      if (on && idx < 0) { modules.push(mod); changed = true; }
      if (!on && idx >= 0) { modules.splice(idx, 1); changed = true; }
    }
    Object.entries(editor.modules_by_category || {}).forEach(([cat, list]) => {
      const next = [...(list || [])];
      const idx = next.indexOf(mod);
      if (on && idx < 0) { next.push(mod); changed = true; }
      if (!on && idx >= 0) { next.splice(idx, 1); changed = true; }
      byCat[cat] = next;
    });
    if (!changed) return editor;
    return { ...editor, modules, modules_by_category: byCat };
  }

  function toggleModule(key) {
    setPlanEditor((prev) => {
      if (!prev) return prev;
      const tab = prev.moduleTab || 'all';
      const nextValue = !isModulePicked(prev, key);
      const featureKey = MODULE_FEATURE_MAP[key];
      if (featureKey) {
        const limits = { ...(prev.limits || {}), [featureKey]: nextValue };
        if (featureKey === 'email_automation' && !nextValue) limits.email_scheduler = false;
        let next = { ...prev, limits };
        const hasExplicit = (next.modules || []).length > 0
          || Object.keys(next.modules_by_category || {}).length > 0;
        if (hasExplicit) next = withModuleInExplicitLists(next, key, nextValue);
        return next;
      }
      const categories = catalog?.categories || [];
      const byCat = { ...(prev.modules_by_category || {}) };
      const globalModules = [...(prev.modules || [])];
      const anyExplicit = globalModules.length > 0 || Object.keys(byCat).length > 0;
      if (tab === 'all') {
        if (!anyExplicit) {
          categories.forEach((cat) => {
            const list = moduleDefaultsForTab(cat.key, prev.limits);
            const idx = list.indexOf(key);
            if (nextValue && idx < 0) list.push(key);
            if (!nextValue && idx >= 0) list.splice(idx, 1);
            byCat[cat.key] = list;
          });
          return { ...prev, modules_by_category: byCat };
        }
        if (globalModules.length > 0) {
          const idx = globalModules.indexOf(key);
          if (nextValue && idx < 0) globalModules.push(key);
          if (!nextValue && idx >= 0) globalModules.splice(idx, 1);
        }
        const globalStill = globalModules.length > 0;
        categories.forEach((cat) => {
          const hasOverride = Object.prototype.hasOwnProperty.call(byCat, cat.key);
          if (!hasOverride && globalStill) return;
          const list = hasOverride ? [...(byCat[cat.key] || [])] : moduleDefaultsForTab(cat.key, prev.limits);
          const idx = list.indexOf(key);
          if (nextValue && idx < 0) list.push(key);
          if (!nextValue && idx >= 0) list.splice(idx, 1);
          byCat[cat.key] = list;
        });
        return { ...prev, modules: globalModules, modules_by_category: byCat };
      }
      let current;
      if (Object.prototype.hasOwnProperty.call(byCat, tab)) {
        current = [...(byCat[tab] || [])];
      } else if (globalModules.length > 0) {
        current = [...globalModules];
      } else {
        current = moduleDefaultsForTab(tab, prev.limits);
      }
      const idx = current.indexOf(key);
      if (nextValue && idx < 0) current.push(key);
      if (!nextValue && idx >= 0) current.splice(idx, 1);
      byCat[tab] = current;
      return { ...prev, modules_by_category: byCat };
    });
  }

  function presetCategoryModules(tab) {
    setPlanEditor((prev) => {
      if (!prev) return prev;
      const categories = catalog?.categories || [];
      if (tab === 'all') {
        const byCat = {};
        categories.forEach((cat) => {
          byCat[cat.key] = moduleDefaultsForTab(cat.key, prev.limits);
        });
        return { ...prev, moduleTab: tab, modules: [], modules_by_category: byCat };
      }
      return {
        ...prev,
        moduleTab: tab,
        modules_by_category: { ...(prev.modules_by_category || {}), [tab]: moduleDefaultsForTab(tab, prev.limits) },
      };
    });
  }

  // The free-tier floor: overview, website, announcements and staff. Inquiries
  // are sold with the paid plans, so they are deliberately not part of this bundle.
  function presetBaseModules(tab) {
    const base = ['overview', 'website', 'notices', 'staff'];
    setPlanEditor((prev) => {
      if (!prev) return prev;
      const limits = {
        ...(prev.limits || {}),
        inquiry_dashboard: false,
        email_automation: false,
        email_scheduler: false,
      };
      if (tab === 'all') return { ...prev, limits, moduleTab: tab, modules: base, modules_by_category: {} };
      return {
        ...prev,
        limits,
        moduleTab: tab,
        modules_by_category: { ...(prev.modules_by_category || {}), [tab]: base },
      };
    });
  }

  function resetPlanSteps() {
    setPlanStep(1);
    setPlanMaxStep(1);
    setPlanError('');
  }

  function goPlanStep(step) {
    if (step < 1 || step > PLAN_STEPS.length) return;
    if (step > planMaxStep) return;
    setPlanStep(step);
    const body = document.getElementById('plan-editor-body');
    if (body) body.scrollTop = 0;
  }

  function nextPlanStep() {
    if (planStep === 1) {
      if (!String(planEditor?.name || '').trim()) {
        setPlanError('Plan name is required before continuing.');
        return;
      }
      setPlanError('');
    }
    const next = Math.min(PLAN_STEPS.length, planStep + 1);
    setPlanStep(next);
    setPlanMaxStep((prev) => Math.max(prev, next));
    const body = document.getElementById('plan-editor-body');
    if (body) body.scrollTop = 0;
  }

  function prevPlanStep() {
    setPlanError('');
    setPlanStep((prev) => Math.max(1, prev - 1));
    const body = document.getElementById('plan-editor-body');
    if (body) body.scrollTop = 0;
  }

  function newPlan() {
    resetPlanSteps();
    setPlanEditor({
      id: null,
      code: '',
      name: '',
      description: '',
      price: '',
      billing_cycle: 'monthly',
      features_text: '',
      not_included_text: '',
      limits: defaultLimits(),
      modules: [],
      modules_by_category: {},
      moduleTab: 'all',
      custom_price: false,
      is_active: true,
      is_public: true,
      sort_order: 100,
    });
  }

  function editPlan(plan) {
    resetPlanSteps();
    setPlanEditor({
      ...plan,
      features_text: (plan.features || []).join('\n'),
      not_included_text: (plan.not_included || []).join('\n'),
      limits: { ...defaultLimits(), ...(plan.limits || {}) },
      modules: [...(plan.modules || [])],
      modules_by_category: { ...(plan.modules_by_category || {}) },
      moduleTab: ((plan.modules || []).length || Object.keys(plan.modules_by_category || {}).length)
        ? 'all'
        : ((catalog?.categories || [])[0]?.key || 'all'),
      custom_price: Boolean(plan.custom_price),
    });
  }

  function setLimit(key, value) {
    setPlanEditor((prev) => {
      if (!prev) return prev;
      const limits = { ...(prev.limits || {}), [key]: value };
      if (key === 'email_scheduler' && value) limits.email_automation = true;
      if (key === 'email_automation' && !value) limits.email_scheduler = false;
      let next = { ...prev, limits };
      const hasExplicit = (next.modules || []).length > 0
        || Object.keys(next.modules_by_category || {}).length > 0;
      if (hasExplicit) {
        if (key === 'inquiry_dashboard') {
          next = withModuleInExplicitLists(next, FEATURE_MODULE_MAP.inquiry_dashboard, Boolean(value));
        }
        if (key === 'email_automation' || (key === 'email_scheduler' && value)) {
          next = withModuleInExplicitLists(next, FEATURE_MODULE_MAP.email_automation, Boolean(limits.email_automation));
        }
      }
      return next;
    });
  }

  // Rewrite the marketing bullets from the limits the backend enforces, using
  // the server's own card lines so the saved copy is worded and ordered exactly
  // like the published card.
  async function generateBullets() {
    if (!planEditor) return;
    setBusy('bullets');
    try {
      const res = await apiFetch('/admin/billing/plans/preview', {
        method: 'POST',
        body: JSON.stringify(previewDraft),
      });
      setPlanEditor((prev) =>
        prev ? { ...prev, features_text: (res?.included_lines || []).join('\n') } : prev,
      );
      setPlanPreview(res);
      toast.success('Bullets now match the enforced limits.');
    } catch (error) {
      toast.error(error?.message || 'Could not build bullets.');
    } finally {
      setBusy('');
    }
  }

  async function savePlan() {
    if (!planEditor) return;
    if (!planEditor.name.trim()) {
      toast.error('Plan name is required.');
      return;
    }
    setBusy('plan');
    try {
      const payload = {
        code: planEditor.code || undefined,
        name: planEditor.name,
        description: planEditor.description,
        price: Number(planEditor.price || 0),
        billing_cycle: planEditor.billing_cycle,
        features: planEditor.features_text.split('\n').map((line) => line.trim()).filter(Boolean),
        not_included: (planEditor.not_included_text || '')
          .split('\n')
          .map((line) => line.trim())
          .filter(Boolean),
        limits: planEditor.limits || {},
        modules: planEditor.modules || [],
        modules_by_category: planEditor.modules_by_category || {},
        custom_price: Boolean(planEditor.custom_price),
        is_featured: Boolean(planEditor.is_featured),
        is_active: planEditor.is_active,
        is_public: planEditor.is_public,
        proration_policy: planEditor.proration_policy || '',
        sort_order: Number(planEditor.sort_order || 100),
      };
      if (planEditor.id) {
        await apiFetch(`/admin/billing/plans/${planEditor.id}`, { method: 'PUT', body: JSON.stringify(payload) });
        toast.success('Plan updated.');
      } else {
        await apiFetch('/admin/billing/plans', { method: 'POST', body: JSON.stringify(payload) });
        toast.success('Plan created.');
      }
      setPlanEditor(null);
      await loadPlans();
    } catch (error) {
      toast.error(error?.message || 'Could not save plan.');
    } finally {
      setBusy('');
    }
  }

  async function deletePlan(plan) {
    if (!window.confirm(`Delete plan “${plan.name}”?`)) return;
    setBusy(`plan-${plan.id}`);
    try {
      await apiFetch(`/admin/billing/plans/${plan.id}`, { method: 'DELETE' });
      toast.success('Plan deleted.');
      await loadPlans();
    } catch (error) {
      toast.error(error?.message || 'Could not delete plan.');
    } finally {
      setBusy('');
    }
  }

  // The pricing card checklist used to be rebuilt here. It now comes from
  // `POST /admin/billing/plans/preview` (same code as `/public/plans`), so this
  // editor cannot disagree with the published card on order or wording.

  async function duplicatePlan(plan) {
    setBusy(`plan-${plan.id}`);
    try {
      await apiFetch(`/admin/billing/plans/${plan.id}/duplicate`, { method: 'POST' });
      toast.success('Plan duplicated — the copy is hidden until you review it.');
      await loadPlans();
    } catch (error) {
      toast.error(error?.message || 'Could not duplicate the plan.');
    } finally {
      setBusy('');
    }
  }

  // The update endpoint takes the whole plan, so archive/restore resends the row
  // with only the visibility toggles changed. Never delete a plan in use.
  async function setPlanActive(plan, active) {
    if (
      !active &&
      !window.confirm(
        `Hide “${plan.name}”? ${plan.subscribers || 0} client(s) keep it; nobody new can choose it.`,
      )
    ) {
      return;
    }
    setBusy(`plan-${plan.id}`);
    try {
      const payload = {
        name: plan.name,
        code: plan.code,
        description: plan.description || '',
        price: plan.price,
        billing_cycle: plan.billing_cycle,
        features: plan.features || [],
        not_included: plan.not_included || [],
        limits: plan.limits || {},
        modules: plan.modules || [],
        modules_by_category: plan.modules_by_category || {},
        custom_price: Boolean(plan.custom_price),
        is_featured: Boolean(plan.is_featured),
        proration_policy: plan.proration_policy || '',
        is_active: active,
        is_public: active ? Boolean(plan.is_public) : false,
        sort_order: Number(plan.sort_order || 100),
      };
      await apiFetch(`/admin/billing/plans/${plan.id}`, {
        method: 'PUT',
        body: JSON.stringify(payload),
      });
      toast.success(active ? 'Plan restored (still hidden until you publish it).' : 'Plan archived.');
      await loadPlans();
    } catch (error) {
      toast.error(error?.message || 'Could not update the plan.');
    } finally {
      setBusy('');
    }
  }

  async function saveSettings() {
    setBusy('settings');
    try {
      const data = await apiFetch('/admin/billing/settings', {
        method: 'PUT',
        body: JSON.stringify({ ...settingsForm, default_tax_percent: Number(settingsForm.default_tax_percent || 0) }),
      });
      setSettings(data.settings);
      setSettingsForm(data.settings);
      toast.success('Billing identity saved.');
    } catch (error) {
      toast.error(error?.message || 'Could not save billing settings.');
    } finally {
      setBusy('');
    }
  }

  async function runReminders(schoolIds = null) {
    setBusy('reminders');
    try {
      const data = await apiFetch('/admin/billing/renewal-reminders', {
        method: 'POST',
        body: JSON.stringify({
          days: Number(reminderDays || 30),
          school_ids: schoolIds,
          create_invoice: true,
          send_email: true,
        }),
      });
      toast.success(`Reminders sent: ${data.sent.length}${data.skipped.length ? ` · skipped ${data.skipped.length}` : ''}`);
      await Promise.all([loadOverview(), loadClients(), loadDocuments('invoice')]);
    } catch (error) {
      toast.error(error?.message || 'Reminder run failed.');
    } finally {
      setBusy('');
    }
  }

  const renewals = useMemo(
    () =>
      clients
        .filter((row) => {
          // Only a plan actually assigned to a live subscription renews.
          if (!row.subscription?.plan_id) return false;
          if (['cancelled', 'paused'].includes(String(row.subscription?.status || '').toLowerCase())) return false;
          const days = row.subscription?.days_to_renew;
          return days !== null && days !== undefined && days <= Number(reminderDays || 30);
        })
        .sort((a, b) => (a.subscription.days_to_renew ?? 0) - (b.subscription.days_to_renew ?? 0)),
    [clients, reminderDays],
  );

  const tabs = [
    { id: 'overview', label: 'Overview', icon: TrendingUp },
    { id: 'clients', label: 'Clients', icon: Sparkles },
    { id: 'orders', label: 'Orders', icon: ReceiptText },
    { id: 'invoices', label: 'Invoices', icon: Receipt },
    { id: 'quotations', label: 'Quotations', icon: FileText },
    { id: 'renewals', label: 'Renewals', icon: CalendarClock },
    { id: 'plans', label: 'Plans', icon: BadgeIndianRupee },
    { id: 'settings', label: 'Settings', icon: Settings2 },
  ];

  if (!canBilling) {
    return (
      <div className="mx-auto max-w-3xl p-6">
        <div className="rounded-2xl border border-orange-100 bg-white p-6 text-sm text-slate-600">
          You do not have the <code className="font-mono">manage_billing</code> permission.
        </div>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-7xl space-y-5 p-6">
      <div className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-orange-100 bg-white p-5 shadow-sm">
        <div>
          <h1 className="text-xl font-bold text-[#1D2B4F]">Billing &amp; Subscriptions</h1>
          <p className="mt-0.5 text-xs text-gray-500">
            Plans, renewals, quotations, invoices and payments — the full client billing desk
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={refreshAll}
            className="inline-flex items-center gap-1.5 rounded-full border border-orange-200 bg-[#FFFDF9] px-4 py-2 text-xs font-semibold text-[#1D2B4F] transition hover:bg-[#FFF7ED] hover:text-[#EE6330]"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${busy === 'refresh' ? 'animate-spin' : ''}`} />
            Refresh
          </button>
          <button
            type="button"
            onClick={() => newDocument('quotation')}
            className="inline-flex items-center gap-1.5 rounded-full border border-orange-200 bg-white px-4 py-2 text-xs font-semibold text-[#1D2B4F] transition hover:bg-[#FFF7ED] hover:text-[#EE6330]"
          >
            <FileText className="h-3.5 w-3.5" />
            New quotation
          </button>
          <button
            type="button"
            onClick={() => newDocument('invoice')}
            className="inline-flex items-center gap-1.5 rounded-full bg-gradient-to-r from-[#F59E0B] to-[#EE6330] px-4 py-2 text-xs font-semibold text-white shadow-sm transition hover:brightness-105"
          >
            <Plus className="h-3.5 w-3.5" />
            New invoice
          </button>
        </div>
      </div>

      <div className="flex flex-wrap gap-2 rounded-2xl border border-orange-100 bg-white p-2 shadow-sm">
        {tabs.map((item) => {
          const Icon = item.icon;
          const active = tab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => setTab(item.id)}
              className={`inline-flex items-center gap-2 rounded-full px-4 py-2 text-xs font-semibold transition ${
                active
                  ? 'bg-gradient-to-r from-[#F59E0B] to-[#EE6330] text-white shadow-sm'
                  : 'text-[#1D2B4F] hover:bg-[#FFF7ED] hover:text-[#EE6330]'
              }`}
            >
              <Icon className="h-4 w-4" />
              {item.label}
            </button>
          );
        })}
      </div>

      {overview && !overview.mailer_ready && (
        <div className="flex items-start gap-2 rounded-2xl border border-amber-200 bg-amber-50 px-4 py-3 text-xs text-amber-800">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
          <span>
            Email gateway is not configured, so invoices and reminders cannot be emailed. Add SMTP credentials in
            <b> Automation → Email</b> first.
          </span>
        </div>
      )}

      {loading && <SkeletonPanel lines={4} />}

      {/* ── OVERVIEW ─────────────────────────────────────────────────────── */}
      {tab === 'overview' && overview && (
        <div className="space-y-5">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-5">
            <Kpi icon={TrendingUp} label="MRR" value={money(overview.mrr)} hint={`ARR ${money(overview.arr)}`} tone="emerald" />
            <Kpi icon={Wallet} label="Collected this month" value={money(overview.collected_this_month)} hint={`Lifetime ${money(overview.collected_lifetime)}`} />
            <Kpi icon={Receipt} label="Outstanding" value={money(overview.outstanding)} hint={`${overview.open_invoices} open invoices`} tone="amber" />
            <Kpi icon={AlertTriangle} label="Overdue" value={money(overview.overdue)} hint={`${overview.overdue_count} invoices past due`} tone="rose" />
            <button
              type="button"
              onClick={() => {
                setClientFilter('missing');
                setTab('clients');
              }}
              className="text-left"
            >
              <Kpi
                icon={Settings2}
                label="Clients without a plan"
                value={String(overview.clients_missing_subscription ?? 0)}
                hint={`${overview.clients_active ?? 0} active of ${overview.clients_total ?? 0} · click to review`}
                tone={(overview.clients_missing_subscription || 0) > 0 ? 'amber' : 'slate'}
              />
            </button>
          </div>

          <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
            <div className="rounded-2xl border border-orange-100 bg-white p-5 shadow-sm lg:col-span-2">
              <div className="mb-3 flex items-center justify-between">
                <h2 className="text-sm font-bold text-[#1D2B4F]">Recent invoices</h2>
                <button type="button" onClick={() => setTab('invoices')} className="inline-flex items-center text-[11px] font-semibold text-[#EE6330]">
                  View all <ChevronRight className="h-3 w-3" />
                </button>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead>
                    <tr className="text-[10px] uppercase tracking-wide text-slate-400">
                      <th className="pb-2">Number</th>
                      <th className="pb-2">Client</th>
                      <th className="pb-2">Issued</th>
                      <th className="pb-2 text-right">Total</th>
                      <th className="pb-2 text-right">Status</th>
                    </tr>
                  </thead>
                  <tbody>
                    {(overview.recent_invoices || []).map((doc) => (
                      <tr key={doc.id} className="border-t border-slate-100">
                        <td className="py-2 font-semibold text-[#1D2B4F]">{doc.number}</td>
                        <td className="py-2 text-slate-600">{doc.client_name || '—'}</td>
                        <td className="py-2 text-slate-500">{shortDate(doc.issue_date)}</td>
                        <td className="py-2 text-right font-semibold text-[#1D2B4F]">{money(doc.total)}</td>
                        <td className="py-2 text-right">
                          <Chip status={doc.status} />
                        </td>
                      </tr>
                    ))}
                    {!overview.recent_invoices?.length && (
                      <tr>
                        <td colSpan={5} className="py-6 text-center text-slate-400">
                          No invoices yet — create your first from a client’s subscription.
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </div>

            <div className="space-y-4">
              <div className="rounded-2xl border border-orange-100 bg-white p-5 shadow-sm">
                <h2 className="mb-3 text-sm font-bold text-[#1D2B4F]">Revenue by plan</h2>
                <div className="space-y-2">
                  {(overview.by_plan || []).map((row) => (
                    <div key={row.plan} className="flex items-center justify-between text-xs">
                      <span className="text-slate-600">
                        {row.plan} <span className="text-slate-400">· {row.count}</span>
                      </span>
                      <span className="font-semibold text-[#1D2B4F]">{money(row.mrr)}</span>
                    </div>
                  ))}
                  {!overview.by_plan?.length && <p className="text-xs text-slate-400">Assign plans to clients to see MRR.</p>}
                </div>
              </div>
              <div className="rounded-2xl border border-orange-100 bg-white p-5 shadow-sm">
                <h2 className="mb-3 text-sm font-bold text-[#1D2B4F]">Latest payments</h2>
                <div className="space-y-2">
                  {(overview.recent_payments || []).map((pay) => (
                    <div key={pay.id} className="flex items-center justify-between text-xs">
                      <span className="text-slate-600">
                        {pay.client_name || pay.number || 'Payment'}
                        <span className="ml-1 text-[10px] uppercase text-slate-400">{pay.method}</span>
                      </span>
                      <span className="font-semibold text-emerald-600">{money(pay.amount)}</span>
                    </div>
                  ))}
                  {!overview.recent_payments?.length && <p className="text-xs text-slate-400">No payments recorded yet.</p>}
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ── CLIENTS ──────────────────────────────────────────────────────── */}
      {tab === 'clients' && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center gap-2 rounded-2xl border border-orange-100 bg-white p-3 shadow-sm">
            <div className="relative min-w-[220px] flex-1">
              <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <input
                value={clientQuery}
                onChange={(event) => setClientQuery(event.target.value)}
                onKeyDown={(event) => event.key === 'Enter' && loadClients()}
                placeholder="Search client, email, phone or city"
                className={`${inputClass} pl-9`}
              />
            </div>
            <select value={clientFilter} onChange={(event) => setClientFilter(event.target.value)} className={`${inputClass} w-auto`}>
              <option value="all">All clients</option>
              <option value="active">Active</option>
              <option value="trial">Trial</option>
              <option value="due_soon">Renewal soon</option>
              <option value="overdue">Overdue</option>
              <option value="missing">No plan</option>
            </select>
            <button
              type="button"
              onClick={() => loadClients().catch((error) => toast.error(error?.message || 'Could not load clients.'))}
              className="rounded-full bg-[#1D2B4F] px-4 py-2 text-xs font-semibold text-white"
            >
              Apply
            </button>
            <div className="ml-auto flex items-center gap-2 text-[11px] text-slate-500">
              <span>{clientSummary.total || 0} clients</span>
              <span className="text-slate-300">·</span>
              <span>MRR {money(clientSummary.mrr)}</span>
            </div>
          </div>

          <div className="overflow-hidden rounded-2xl border border-orange-100 bg-white shadow-sm">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-[#FFFDF9] text-[10px] uppercase tracking-wide text-slate-400">
                  <tr>
                    <th className="px-4 py-3">Client</th>
                    <th className="px-4 py-3">Plan</th>
                    <th className="px-4 py-3">Renewal</th>
                    <th className="px-4 py-3 text-right">Monthly</th>
                    <th className="px-4 py-3 text-right">Outstanding</th>
                    <th className="px-4 py-3 text-right">Status</th>
                    <th className="px-4 py-3" />
                  </tr>
                </thead>
                <tbody>
                  {clients.map((row) => (
                    <tr key={row.school_id} className="border-t border-slate-100 transition hover:bg-[#FFFDF9]">
                      <td className="px-4 py-3">
                        <div className="font-semibold text-[#1D2B4F]">{row.school_name}</div>
                        <div className="text-[10px] text-slate-400">
                          {row.email}
                          {row.city && row.city !== '—' ? ` · ${row.city}` : ''}
                        </div>
                      </td>
                      <td className="px-4 py-3">
                        {row.subscription?.plan_id ? (
                          <div>
                            <div className="font-semibold text-slate-700">{row.subscription.plan_name || 'Custom'}</div>
                            <div className="text-[10px] text-slate-400">{row.subscription.billing_cycle_label}</div>
                            {row.subscription.expiry_state === 'grace' ? (
                              <div className="mt-0.5 inline-flex items-center rounded-full border border-amber-200 bg-amber-50 px-1.5 py-0.5 text-[9px] font-bold uppercase tracking-wide text-amber-700">
                                Grace
                              </div>
                            ) : null}
                          </div>
                        ) : (
                          <span className="text-slate-400">No plan</span>
                        )}
                      </td>
                      <td className="px-4 py-3 text-slate-600">
                        {row.subscription?.renews_on ? shortDate(row.subscription.renews_on) : '—'}
                        {row.subscription?.days_to_renew !== null && row.subscription?.days_to_renew !== undefined && (
                          <div className={`text-[10px] ${row.subscription.days_to_renew < 0 ? 'text-rose-500' : row.subscription.days_to_renew <= 14 ? 'text-amber-600' : 'text-slate-400'}`}>
                            {row.subscription.days_to_renew < 0
                              ? `${Math.abs(row.subscription.days_to_renew)}d overdue`
                              : `in ${row.subscription.days_to_renew}d`}
                          </div>
                        )}
                        {row.subscription?.expiry_state === 'grace' && row.subscription?.grace_ends_on ? (
                          <div className="text-[10px] font-semibold text-amber-600">
                            auto-Free {shortDate(row.subscription.grace_ends_on)}
                          </div>
                        ) : null}
                      </td>
                      <td className="px-4 py-3 text-right font-semibold text-[#1D2B4F]">{money(row.monthly_total)}</td>
                      <td className={`px-4 py-3 text-right font-semibold ${row.outstanding > 0 ? 'text-rose-600' : 'text-slate-400'}`}>
                        {money(row.outstanding)}
                      </td>
                      <td className="px-4 py-3 text-right">
                        <Chip status={row.billing_status} />
                      </td>
                      <td className="px-4 py-3">
                        <div className="flex items-center justify-end gap-1">
                          <button
                            type="button"
                            onClick={() => openClient(row.school_id)}
                            className="rounded-full border border-orange-200 px-3 py-1 text-[11px] font-semibold text-[#1D2B4F] transition hover:bg-[#FFF7ED] hover:text-[#EE6330]"
                          >
                            Manage
                          </button>
                          <button
                            type="button"
                            onClick={() => generateInvoice(row.school_id)}
                            disabled={!row.subscription?.configured || busy === `generate-${row.school_id}`}
                            className="rounded-full bg-[#1D2B4F] px-3 py-1 text-[11px] font-semibold text-white disabled:opacity-40"
                          >
                            Invoice
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                  {!clients.length && (
                    <tr>
                      <td colSpan={7} className="px-4 py-8 text-center text-slate-400">
                        No clients match this filter.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* ── ORDERS: the plan-purchase ledger every client sees as "My Orders" ── */}
      {tab === 'orders' && (
        <div className="space-y-4">
          {scheduledChanges.length ? (
            <div className="overflow-hidden rounded-2xl border border-orange-100 bg-white shadow-sm">
              <div className="flex items-center gap-2 border-b border-orange-50 bg-[#FFFDF9] px-4 py-2 text-[10px] font-bold uppercase tracking-wide text-slate-500">
                <CalendarClock className="h-3.5 w-3.5" /> Scheduled plan changes
              </div>
              <ul className="divide-y divide-orange-50">
                {scheduledChanges.map((change) => (
                  <li key={change.id} className="flex flex-wrap items-center gap-2 px-4 py-2 text-xs">
                    <span className="font-semibold text-[#1D2B4F]">#{change.school_id}</span>
                    <span className="text-slate-500">
                      {change.from_plan_name || '—'} → <span className="font-semibold text-slate-700">{change.to_plan_name}</span>
                    </span>
                    <span className="rounded-full border border-amber-200 bg-amber-50 px-2 py-0.5 text-[10px] font-bold capitalize text-amber-700">
                      {change.change_type.replace('_', ' ')}
                    </span>
                    <span className="text-slate-500">on {shortDate(change.effective_on)}</span>
                    <span className="ml-auto font-semibold text-slate-700">{money(change.total)}</span>
                    <button
                      type="button"
                      onClick={() => applyChangeNow(change.id)}
                      className="rounded-full border border-emerald-200 px-2.5 py-1 text-[10px] font-bold text-emerald-700 hover:bg-emerald-50"
                    >
                      Apply now
                    </button>
                    <button
                      type="button"
                      onClick={() => cancelChange(change.id)}
                      className="rounded-full border border-rose-200 px-2.5 py-1 text-[10px] font-bold text-rose-600 hover:bg-rose-50"
                    >
                      Cancel
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          ) : null}

          <div className="flex flex-wrap items-center gap-2 rounded-2xl border border-orange-100 bg-white p-3 shadow-sm">
            <div className="relative min-w-[220px] flex-1">
              <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <input
                value={orderQuery}
                onChange={(event) => setOrderQuery(event.target.value)}
                onKeyDown={(event) => event.key === 'Enter' && loadOrders().catch(() => {})}
                placeholder="Search client, plan or payment reference"
                className={`${inputClass} pl-9`}
              />
            </div>
            <select
              value={orderStatus}
              onChange={(event) => setOrderStatus(event.target.value)}
              className={`${inputClass} w-auto`}
            >
              <option value="all">All statuses</option>
              {['active', 'trial', 'past_due', 'paused', 'cancelled'].map((value) => (
                <option key={value} value={value}>
                  {value.replace('_', ' ')}
                </option>
              ))}
            </select>
            <button
              type="button"
              onClick={() => loadOrders().catch(() => {})}
              className="inline-flex items-center gap-1.5 rounded-full border border-orange-200 px-3 py-2 text-xs font-semibold text-[#1D2B4F] hover:bg-[#FFF7ED]"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${ordersLoading ? 'animate-spin' : ''}`} /> Apply
            </button>
            <span className="ml-auto text-[11px] text-slate-400">
              {ordersTotal} order{ordersTotal === 1 ? '' : 's'}
            </span>
          </div>

          <div className="overflow-hidden rounded-2xl border border-orange-100 bg-white shadow-sm">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-[#FFFDF9] text-[10px] uppercase tracking-wide text-slate-500">
                  <tr>
                    <th className="px-4 py-2">Order</th>
                    <th className="px-4 py-2">Client</th>
                    <th className="px-4 py-2">Plan</th>
                    <th className="px-4 py-2">Started</th>
                    <th className="px-4 py-2">Renews</th>
                    <th className="px-4 py-2 text-right">Amount</th>
                    <th className="px-4 py-2 text-right">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-orange-50">
                  {orders.map((order) => (
                    <tr key={order.id} className="hover:bg-[#FFFDF9]">
                      <td className="px-4 py-2 font-mono font-semibold text-[#1D2B4F]">
                        {order.order_no}
                        <div className="text-[10px] font-normal uppercase text-slate-400">{order.source}</div>
                      </td>
                      <td className="px-4 py-2">
                        <div className="font-semibold text-[#1D2B4F]">{order.client_name || `School #${order.school_id}`}</div>
                        <div className="text-[10px] text-slate-400">{order.client_email}</div>
                      </td>
                      <td className="px-4 py-2">
                        <div className="font-semibold text-[#1D2B4F]">{order.plan_name || order.plan_code}</div>
                        <div className="text-[10px] capitalize text-slate-400">{order.billing_cycle_label}</div>
                      </td>
                      <td className="px-4 py-2 text-slate-600">{order.started_on || '—'}</td>
                      <td className="px-4 py-2 text-slate-600">{order.renews_on || '—'}</td>
                      <td className="px-4 py-2 text-right font-semibold text-[#1D2B4F]">
                        {order.is_free ? 'Free' : fmtMoney(order.price, order.currency)}
                      </td>
                      <td className="px-4 py-2 text-right">
                        <span
                          className={`inline-flex items-center rounded-full border px-2 py-0.5 text-[10px] font-bold capitalize ${
                            STATUS_STYLE[order.status] || STATUS_STYLE.none
                          }`}
                        >
                          {String(order.status || 'active').replace('_', ' ')}
                        </span>
                      </td>
                    </tr>
                  ))}
                  {!orders.length && (
                    <tr>
                      <td colSpan={7} className="px-4 py-8 text-center text-slate-400">
                        {ordersLoading ? 'Loading orders…' : 'No orders match this filter.'}
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
          <p className="text-[11px] text-slate-400">
            One row per plan a client actually received. Upgrade requests stay in Leads until the plan is
            activated.
          </p>
        </div>
      )}

      {/* ── DOCUMENT LISTS ───────────────────────────────────────────────── */}
      {(tab === 'invoices' || tab === 'quotations') && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center gap-2 rounded-2xl border border-orange-100 bg-white p-3 shadow-sm">
            <div className="relative min-w-[220px] flex-1">
              <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <input
                value={docQuery}
                onChange={(event) => setDocQuery(event.target.value)}
                onKeyDown={(event) => event.key === 'Enter' && loadDocuments(tab === 'invoices' ? 'invoice' : 'quotation')}
                placeholder="Search number, client or email"
                className={`${inputClass} pl-9`}
              />
            </div>
            <select value={docStatus} onChange={(event) => setDocStatus(event.target.value)} className={`${inputClass} w-auto`}>
              <option value="all">All statuses</option>
              {[
                ['draft', 'Draft'],
                ['sent', 'Sent'],
                ['partial', 'Part paid'],
                ['paid', 'Paid'],
                ['overdue', 'Overdue'],
                ['accepted', 'Accepted'],
                ['declined', 'Declined'],
                ['expired', 'Expired (quote past validity)'],
                ['void', 'Void'],
              ].map(([value, label]) => (
                <option key={value} value={value}>
                  {label}{docBuckets?.[value] ? ` (${docBuckets[value]})` : ''}
                </option>
              ))}
            </select>
            <button
              type="button"
              onClick={() => loadDocuments(tab === 'invoices' ? 'invoice' : 'quotation')}
              className="rounded-full bg-[#1D2B4F] px-4 py-2 text-xs font-semibold text-white"
            >
              Search
            </button>
            <div className="ml-auto text-[11px] text-slate-500">{docTotal} documents</div>
          </div>

          <div className="overflow-hidden rounded-2xl border border-orange-100 bg-white shadow-sm">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-[#FFFDF9] text-[10px] uppercase tracking-wide text-slate-400">
                  <tr>
                    <th className="px-4 py-3">Number</th>
                    <th className="px-4 py-3">Client</th>
                    <th className="px-4 py-3">Issued</th>
                    <th className="px-4 py-3">Due</th>
                    <th className="px-4 py-3 text-right">Total</th>
                    <th className="px-4 py-3 text-right">Balance</th>
                    <th className="px-4 py-3 text-right">Status</th>
                    <th className="px-4 py-3" />
                  </tr>
                </thead>
                <tbody>
                  {documents.map((doc) => (
                    <tr key={doc.id} className="border-t border-slate-100 transition hover:bg-[#FFFDF9]">
                      <td className="px-4 py-3">
                        <button type="button" onClick={() => openDocument(doc.id)} className="font-semibold text-[#1D2B4F] hover:text-[#EE6330]">
                          {doc.number}
                        </button>
                      </td>
                      <td className="px-4 py-3">
                        <div className="text-slate-700">{doc.client_name || '—'}</div>
                        <div className="text-[10px] text-slate-400">{doc.client_email}</div>
                      </td>
                      <td className="px-4 py-3 text-slate-500">{shortDate(doc.issue_date)}</td>
                      <td className="px-4 py-3 text-slate-500">{shortDate(doc.due_date)}</td>
                      <td className="px-4 py-3 text-right font-semibold text-[#1D2B4F]">{money(doc.total)}</td>
                      <td className={`px-4 py-3 text-right font-semibold ${doc.balance > 0 ? 'text-rose-600' : 'text-slate-400'}`}>
                        {money(doc.balance)}
                      </td>
                      <td className="px-4 py-3 text-right">
                        <Chip status={doc.status} />
                      </td>
                      <td className="px-4 py-3">
                        <div className="flex flex-wrap items-center justify-end gap-1">
                          <button
                            type="button"
                            title="Preview / print"
                            onClick={() => pdfPreview(doc)}
                            className="rounded-full border border-slate-200 p-1.5 text-slate-500 hover:border-[#EE6330] hover:text-[#EE6330]"
                          >
                            <Printer className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            title="Email"
                            onClick={() => openSend(doc)}
                            className="rounded-full border border-slate-200 p-1.5 text-slate-500 hover:border-[#EE6330] hover:text-[#EE6330]"
                          >
                            <Mail className="h-3.5 w-3.5" />
                          </button>
                          {doc.doc_type === 'invoice' ? (
                            <button
                              type="button"
                              title="Record payment"
                              onClick={() => openPayment(doc)}
                              disabled={doc.balance <= 0 || doc.status === 'void'}
                              className="rounded-full border border-slate-200 p-1.5 text-slate-500 hover:border-emerald-500 hover:text-emerald-600 disabled:opacity-30"
                            >
                              <CreditCard className="h-3.5 w-3.5" />
                            </button>
                          ) : (
                            <button
                              type="button"
                              title="Convert to invoice"
                              onClick={() => convertDoc(doc)}
                              disabled={Boolean(doc.converted_document_id)}
                              className="rounded-full border border-slate-200 p-1.5 text-slate-500 hover:border-indigo-500 hover:text-indigo-600 disabled:opacity-30"
                            >
                              <ArrowLeftRight className="h-3.5 w-3.5" />
                            </button>
                          )}
                          <button
                            type="button"
                            title="Edit"
                            onClick={() => openDocument(doc.id)}
                            className="rounded-full border border-slate-200 p-1.5 text-slate-500 hover:border-[#EE6330] hover:text-[#EE6330]"
                          >
                            <Pencil className="h-3.5 w-3.5" />
                          </button>
                          {doc.doc_type === 'invoice' && (
                            <button
                              type="button"
                              title="Renew (duplicate)"
                              onClick={() => duplicateDoc(doc)}
                              className="rounded-full border border-slate-200 p-1.5 text-slate-500 hover:border-[#EE6330] hover:text-[#EE6330]"
                            >
                              <RefreshCw className="h-3.5 w-3.5" />
                            </button>
                          )}
                          {['draft', 'void'].includes(doc.status) ? (
                            <button
                              type="button"
                              title="Delete document"
                              onClick={() => deleteDocument(doc)}
                              className="rounded-full border border-slate-200 p-1.5 text-slate-400 hover:border-rose-400 hover:text-rose-600"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          ) : (
                            <button
                              type="button"
                              title="Void"
                              onClick={() => voidDocument(doc)}
                              disabled={doc.status === 'void' || doc.status === 'paid'}
                              className="rounded-full border border-slate-200 p-1.5 text-slate-400 hover:border-rose-400 hover:text-rose-600 disabled:opacity-30"
                            >
                              <XCircle className="h-3.5 w-3.5" />
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))}
                  {!documents.length && (
                    <tr>
                      <td colSpan={8} className="px-4 py-8 text-center text-slate-400">
                        No {tab === 'invoices' ? 'invoices' : 'quotations'} yet.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
          {docTotal > documents.length && (
            <div className="flex items-center justify-between rounded-2xl border border-orange-100 bg-white px-4 py-3 text-[11px] text-slate-500 shadow-sm">
              <span>
                Showing {documents.length} of {docTotal} — narrow the search or load more.
              </span>
              <button
                type="button"
                disabled={docLoadingMore}
                onClick={async () => {
                  setDocLoadingMore(true);
                  try {
                    await loadDocuments(tab === 'invoices' ? 'invoice' : 'quotation', { append: true });
                  } catch (error) {
                    toast.error(error?.message || 'Could not load more documents.');
                  } finally {
                    setDocLoadingMore(false);
                  }
                }}
                className="inline-flex items-center gap-1.5 rounded-full border border-orange-200 px-3 py-1.5 font-semibold text-[#1D2B4F] disabled:opacity-50"
              >
                {docLoadingMore ? <Loader2 className="h-3 w-3 animate-spin" /> : null} Load more
              </button>
            </div>
          )}
        </div>
      )}

      {/* ── RENEWALS ─────────────────────────────────────────────────────── */}
      {tab === 'renewals' && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-end gap-3 rounded-2xl border border-orange-100 bg-white p-4 shadow-sm">
            <Field label="Reminder window (days)">
              <input
                type="number"
                min="1"
                max="120"
                value={reminderDays}
                onChange={(event) => setReminderDays(event.target.value)}
                className={`${inputClass} w-28`}
              />
            </Field>
            <button
              type="button"
              onClick={() => runReminders(null)}
              disabled={busy === 'reminders'}
              className="inline-flex items-center gap-1.5 rounded-full bg-gradient-to-r from-[#F59E0B] to-[#EE6330] px-4 py-2 text-xs font-semibold text-white shadow-sm disabled:opacity-60"
            >
              {busy === 'reminders' ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <BellRing className="h-3.5 w-3.5" />}
              Send reminders to all
            </button>
            <p className="text-[11px] text-slate-500">
              Creates the next invoice for every subscription renewing inside this window and emails it.
            </p>
          </div>

          <div className="overflow-hidden rounded-2xl border border-orange-100 bg-white shadow-sm">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-[#FFFDF9] text-[10px] uppercase tracking-wide text-slate-400">
                  <tr>
                    <th className="px-4 py-3">Client</th>
                    <th className="px-4 py-3">Plan</th>
                    <th className="px-4 py-3">Renews</th>
                    <th className="px-4 py-3 text-right">Amount</th>
                    <th className="px-4 py-3" />
                  </tr>
                </thead>
                <tbody>
                  {renewals.map((row) => (
                    <tr key={row.school_id} className="border-t border-slate-100">
                      <td className="px-4 py-3">
                        <div className="font-semibold text-[#1D2B4F]">{row.school_name}</div>
                        <div className="text-[10px] text-slate-400">{row.email}</div>
                      </td>
                      <td className="px-4 py-3 text-slate-600">
                        {row.subscription.plan_name || (row.subscription.plan_id ? 'Custom' : 'No plan')}
                        <span className="ml-1 text-[10px] text-slate-400">{row.subscription.billing_cycle_label}</span>
                      </td>
                      <td className="px-4 py-3">
                        {shortDate(row.subscription.renews_on)}
                        <div className={`text-[10px] ${row.subscription.days_to_renew < 0 ? 'text-rose-500' : 'text-amber-600'}`}>
                          {row.subscription.days_to_renew < 0
                            ? `${Math.abs(row.subscription.days_to_renew)}d overdue`
                            : `in ${row.subscription.days_to_renew}d`}
                        </div>
                      </td>
                      <td className="px-4 py-3 text-right font-semibold text-[#1D2B4F]">{money(row.subscription.price)}</td>
                      <td className="px-4 py-3 text-right">
                        <div className="flex justify-end gap-1">
                          <button
                            type="button"
                            onClick={() => openClient(row.school_id)}
                            className="rounded-full border border-orange-200 px-3 py-1 text-[11px] font-semibold text-[#1D2B4F] hover:text-[#EE6330]"
                          >
                            Manage
                          </button>
                          <button
                            type="button"
                            onClick={() => runReminders([row.school_id])}
                            className="rounded-full bg-[#1D2B4F] px-3 py-1 text-[11px] font-semibold text-white"
                          >
                            Invoice + email
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                  {!renewals.length && (
                    <tr>
                      <td colSpan={5} className="px-4 py-8 text-center text-slate-400">
                        Nothing renewing in the next {reminderDays} days.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* ── PLANS ────────────────────────────────────────────────────────── */}
      {tab === 'plans' && (
        <div className="space-y-4">
          <div className="flex justify-end">
            <button
              type="button"
              onClick={newPlan}
              className="inline-flex items-center gap-1.5 rounded-full bg-gradient-to-r from-[#F59E0B] to-[#EE6330] px-4 py-2 text-xs font-semibold text-white shadow-sm"
            >
              <Plus className="h-3.5 w-3.5" /> New plan
            </button>
          </div>
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
            {plans.map((plan) => (
              <PlanCard
                key={plan.id}
                plan={plan}
                variant="admin"
                footer={
                  <div className="mt-3 space-y-2">
                    <div className="text-[10px] uppercase tracking-wide text-slate-400">
                      {plan.billing_cycle_label} · {plan.code}
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="rounded-full bg-[#1D2B4F]/5 px-2 py-0.5 text-[10px] font-semibold text-[#1D2B4F]">
                        {plan.subscribers || 0} {Number(plan.subscribers || 0) === 1 ? 'client' : 'clients'}
                      </span>
                      {Number(plan.subscribers || 0) > 0 && (
                        <span className="text-[10px] text-slate-400">delete locked — archive instead</span>
                      )}
                    </div>
                    {Array.isArray(plan.warnings) && plan.warnings.length > 0 && (
                      <div
                        className="rounded-lg border border-amber-200 bg-amber-50 px-2 py-1.5 text-[10px] font-medium text-amber-800"
                        title={plan.warnings.join('\n')}
                      >
                        {plan.warnings.length} copy issue{plan.warnings.length === 1 ? '' : 's'} — {plan.warnings[0]}
                      </div>
                    )}
                    <div className="flex flex-wrap gap-1.5">
                      {(() => {
                        const explicit =
                          (plan.modules || []).length > 0 || Object.keys(plan.modules_by_category || {}).length > 0;
                        const count = explicit
                          ? new Set([...(plan.modules || []), ...Object.values(plan.modules_by_category || {}).flat()]).size
                          : null;
                        return (
                          <span
                            className="rounded-full bg-indigo-50 px-2 py-0.5 text-[10px] font-semibold text-indigo-700"
                            title={
                              explicit
                                ? (plan.modules || []).join(', ') || 'Per-category bundles'
                                : 'Uses each category\u2019s built-in modules'
                            }
                          >
                            {explicit ? `${count} modules assigned` : 'Category MVP modules'}
                          </span>
                        );
                      })()}
                    </div>
                  </div>
                }
                actions={
                  <>
                    <button
                      type="button"
                      onClick={() => editPlan(plan)}
                      className="inline-flex items-center gap-1 rounded-full border border-orange-200 px-3 py-1.5 text-[11px] font-semibold text-[#1D2B4F] hover:text-[#EE6330]"
                    >
                      <Pencil className="h-3 w-3" /> Edit
                    </button>
                    <button
                      type="button"
                      onClick={() => duplicatePlan(plan)}
                      disabled={busy === `plan-${plan.id}`}
                      className="inline-flex items-center gap-1 rounded-full border border-slate-200 px-3 py-1.5 text-[11px] font-semibold text-slate-600 hover:text-[#EE6330] disabled:opacity-40"
                    >
                      <Copy className="h-3 w-3" /> Duplicate
                    </button>
                    <button
                      type="button"
                      onClick={() => setPlanActive(plan, !plan.is_active)}
                      disabled={busy === `plan-${plan.id}` || plan.code === 'free'}
                      title={plan.code === 'free' ? 'The Free plan is the signup contract and stays active.' : ''}
                      className="inline-flex items-center gap-1 rounded-full border border-slate-200 px-3 py-1.5 text-[11px] font-semibold text-slate-600 hover:border-amber-300 hover:text-amber-700 disabled:opacity-40"
                    >
                      {plan.is_active ? <Archive className="h-3 w-3" /> : <RotateCcw className="h-3 w-3" />}
                      {plan.is_active ? 'Archive' : 'Restore'}
                    </button>
                    <button
                      type="button"
                      onClick={() => deletePlan(plan)}
                      disabled={plan.code === 'free' || Number(plan.subscribers || 0) > 0}
                      title={
                        plan.code === 'free'
                          ? 'The Free plan cannot be deleted.'
                          : Number(plan.subscribers || 0) > 0
                            ? `${plan.subscribers} client(s) are on this plan — archive it instead.`
                            : 'Delete this plan.'
                      }
                      className="inline-flex items-center gap-1 rounded-full border border-slate-200 px-3 py-1.5 text-[11px] font-semibold text-slate-500 hover:border-rose-300 hover:text-rose-600 disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:border-slate-200 disabled:hover:text-slate-500"
                    >
                      <Trash2 className="h-3 w-3" /> Delete
                    </button>
                  </>
                }
              />
            ))}
          </div>

          {catalog && plans.length > 0 && (
            <div className="overflow-x-auto rounded-2xl border border-orange-100 bg-white shadow-sm">
              <div className="border-b border-orange-50 px-5 py-4">
                <h2 className="text-sm font-bold text-[#1D2B4F]">Entitlement matrix</h2>
                <p className="mt-0.5 text-[11px] text-slate-500">
                  What each plan unlocks on the client dashboard. Backend enforces every row.
                </p>
              </div>
              <table className="min-w-full text-left text-xs">
                <thead className="bg-[#FFF7F2] text-[10px] uppercase tracking-wide text-slate-500">
                  <tr>
                    <th className="px-4 py-3">Limit / feature</th>
                    {plans.map((plan) => (
                      <th key={plan.id} className="px-4 py-3">{plan.name}</th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-orange-50">
                  {[...(catalog.quotas || []), ...(catalog.features || [])].map((row) => (
                    <tr key={row.key} className="hover:bg-orange-50/40">
                      <td className="px-4 py-2.5">
                        <div className="font-semibold text-[#1D2B4F]">{row.label}</div>
                        <div className="text-[10px] text-slate-400">{row.hint}</div>
                      </td>
                      {plans.map((plan) => {
                        const value = plan.limits?.[row.key];
                        const isQuota = (catalog.quotas || []).some((q) => q.key === row.key);
                        return (
                          <td key={plan.id} className="px-4 py-2.5">
                            {isQuota ? (
                              <span className={Number(value) === 0 ? 'font-semibold text-emerald-600' : 'font-semibold text-slate-700'}>
                                {Number(value) === 0 ? 'Unlimited' : value}
                              </span>
                            ) : value ? (
                              <CheckCircle2 className="h-4 w-4 text-emerald-500" />
                            ) : (
                              <X className="h-4 w-4 text-slate-300" />
                            )}
                          </td>
                        );
                      })}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}
      {tab === 'settings' && settings && (
        <div className="space-y-4">
          <div className="rounded-2xl border border-orange-100 bg-white p-5 shadow-sm">
            <h2 className="text-sm font-bold text-[#1D2B4F]">Invoice identity</h2>
            <p className="mt-0.5 text-[11px] text-slate-500">Printed on every quotation, invoice and email.</p>
            <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {[
                ['company_name', 'Company name'],
                ['legal_name', 'Legal name'],
                ['email', 'Billing email'],
                ['phone', 'Phone'],
                ['website', 'Website'],
                ['gstin', 'GSTIN'],
                ['pan', 'PAN'],
                ['logo_url', 'Logo URL'],
                ['brand_color', 'Brand colour (#RRGGBB)'],
              ].map(([key, label]) => (
                <Field key={key} label={label}>
                  <input
                    value={settingsForm[key] || ''}
                    onChange={(event) => setSettingsForm((prev) => ({ ...prev, [key]: event.target.value }))}
                    className={inputClass}
                  />
                </Field>
              ))}
              <Field label="Address" className="sm:col-span-2 lg:col-span-3">
                <textarea
                  rows={2}
                  value={settingsForm.address || ''}
                  onChange={(event) => setSettingsForm((prev) => ({ ...prev, address: event.target.value }))}
                  className={inputClass}
                />
              </Field>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            <div className="rounded-2xl border border-orange-100 bg-white p-5 shadow-sm">
              <h2 className="text-sm font-bold text-[#1D2B4F]">Numbering &amp; tax</h2>
              <div className="mt-3 grid grid-cols-2 gap-3">
                <Field label="Invoice prefix">
                  <input value={settingsForm.invoice_prefix || ''} onChange={(event) => setSettingsForm((prev) => ({ ...prev, invoice_prefix: event.target.value.toUpperCase() }))} className={inputClass} />
                </Field>
                <Field label="Quotation prefix">
                  <input value={settingsForm.quotation_prefix || ''} onChange={(event) => setSettingsForm((prev) => ({ ...prev, quotation_prefix: event.target.value.toUpperCase() }))} className={inputClass} />
                </Field>
                <Field label="Default GST %">
                  <input type="number" step="0.5" value={settingsForm.default_tax_percent ?? 0} onChange={(event) => setSettingsForm((prev) => ({ ...prev, default_tax_percent: event.target.value }))} className={inputClass} />
                </Field>
                <Field label="Currency">
                  <input value={settingsForm.currency || 'INR'} onChange={(event) => setSettingsForm((prev) => ({ ...prev, currency: event.target.value.toUpperCase() }))} className={inputClass} />
                </Field>
              </div>
              <Field label="Default terms" className="mt-3">
                <textarea rows={3} value={settingsForm.default_terms || ''} onChange={(event) => setSettingsForm((prev) => ({ ...prev, default_terms: event.target.value }))} className={inputClass} />
              </Field>
            </div>

            <div className="rounded-2xl border border-orange-100 bg-white p-5 shadow-sm">
              <h2 className="text-sm font-bold text-[#1D2B4F]">Plan change policy</h2>
              <p className="mt-0.5 text-xs text-gray-500">
                How an upgrade, downgrade or billing-cycle change is priced and when it takes effect.
              </p>
              <div className="mt-3 grid gap-3 sm:grid-cols-2">
                <Field label="Proration">
                  <select
                    value={settingsForm.proration_enabled === false ? 'none' : 'daily'}
                    onChange={(event) =>
                      setSettingsForm((prev) => ({ ...prev, proration_enabled: event.target.value === 'daily', proration_mode: event.target.value }))
                    }
                    className={inputClass}
                  >
                    <option value="daily">Daily proration (credit unused days)</option>
                    <option value="none">No proration (charge full price)</option>
                  </select>
                </Field>
                <Field label="Minimum charge (₹)">
                  <input
                    type="number"
                    min="0"
                    step="1"
                    value={settingsForm.proration_minimum_minor ? settingsForm.proration_minimum_minor / 100 : 0}
                    onChange={(event) =>
                      setSettingsForm((prev) => ({ ...prev, proration_minimum_minor: Math.round(Number(event.target.value || 0) * 100) }))
                    }
                    className={inputClass}
                  />
                </Field>
                <Field label="Upgrade takes effect">
                  <select value={settingsForm.upgrade_effective || 'immediate'} onChange={(event) => setSettingsForm((prev) => ({ ...prev, upgrade_effective: event.target.value }))} className={inputClass}>
                    <option value="immediate">Immediately (prorated)</option>
                    <option value="next_cycle">At next renewal</option>
                  </select>
                </Field>
                <Field label="Downgrade takes effect">
                  <select value={settingsForm.downgrade_effective || 'next_cycle'} onChange={(event) => setSettingsForm((prev) => ({ ...prev, downgrade_effective: event.target.value }))} className={inputClass}>
                    <option value="next_cycle">At next renewal (no refund)</option>
                    <option value="immediate">Immediately</option>
                  </select>
                </Field>
                <Field label="Cycle change takes effect">
                  <select value={settingsForm.cycle_change_effective || 'immediate'} onChange={(event) => setSettingsForm((prev) => ({ ...prev, cycle_change_effective: event.target.value }))} className={inputClass}>
                    <option value="immediate">Immediately (new full period)</option>
                    <option value="next_cycle">At next renewal</option>
                  </select>
                </Field>
                <Field label="Tax on the net charge %">
                  <input
                    type="number"
                    step="0.5"
                    min="0"
                    value={settingsForm.proration_tax_percent ?? settingsForm.default_tax_percent ?? 18}
                    onChange={(event) => setSettingsForm((prev) => ({ ...prev, proration_tax_percent: event.target.value }))}
                    className={inputClass}
                  />
                </Field>
              </div>
            </div>

            <div className="rounded-2xl border border-orange-100 bg-white p-5 shadow-sm">
              <h2 className="text-sm font-bold text-[#1D2B4F]">Payment details (shown on invoice &amp; email)</h2>
              <div className="mt-3 space-y-3">
                <Field label="Account holder name">
                  <input value={settingsForm.account_holder || ''} onChange={(event) => setSettingsForm((prev) => ({ ...prev, account_holder: event.target.value }))} className={inputClass} placeholder="SELECTION AIM" />
                </Field>
                <Field label="Bank name">
                  <input value={settingsForm.bank_name || ''} onChange={(event) => setSettingsForm((prev) => ({ ...prev, bank_name: event.target.value }))} className={inputClass} placeholder="State Bank of India" />
                </Field>
                <div className="grid gap-3 sm:grid-cols-2">
                  <Field label="Account number">
                    <input value={settingsForm.bank_account || ''} onChange={(event) => setSettingsForm((prev) => ({ ...prev, bank_account: event.target.value }))} className={inputClass} placeholder="00000000000" />
                  </Field>
                  <Field label="IFSC code">
                    <input value={settingsForm.ifsc_code || ''} onChange={(event) => setSettingsForm((prev) => ({ ...prev, ifsc_code: event.target.value }))} className={inputClass} placeholder="SBIN0000000" />
                  </Field>
                </div>
                <Field label="UPI ID">
                  <input value={settingsForm.upi_id || ''} onChange={(event) => setSettingsForm((prev) => ({ ...prev, upi_id: event.target.value }))} className={inputClass} placeholder="business@upi" />
                </Field>
                <div className="grid gap-3 sm:grid-cols-2">
                  <Field label="PayPal link">
                    <input value={settingsForm.paypal_link || ''} onChange={(event) => setSettingsForm((prev) => ({ ...prev, paypal_link: event.target.value }))} className={inputClass} placeholder="https://paypal.me/username" />
                  </Field>
                  <Field label="Payoneer link">
                    <input value={settingsForm.payoneer_link || ''} onChange={(event) => setSettingsForm((prev) => ({ ...prev, payoneer_link: event.target.value }))} className={inputClass} placeholder="https://payoneer.com/pay/..." />
                  </Field>
                </div>
                <Field label="Other payment notes">
                  <textarea rows={2} value={settingsForm.bank_details || ''} onChange={(event) => setSettingsForm((prev) => ({ ...prev, bank_details: event.target.value }))} className={inputClass} placeholder="Branch, SWIFT/BIC, purpose code, etc." />
                </Field>
                <Field label="Online payment link">
                  <input value={settingsForm.payment_link || ''} onChange={(event) => setSettingsForm((prev) => ({ ...prev, payment_link: event.target.value }))} className={inputClass} />
                </Field>
                <Field label="Footer note">
                  <input value={settingsForm.footer_note || ''} onChange={(event) => setSettingsForm((prev) => ({ ...prev, footer_note: event.target.value }))} className={inputClass} />
                </Field>
              </div>
            </div>
          </div>

          <div className="flex justify-end">
            <button
              type="button"
              onClick={saveSettings}
              disabled={busy === 'settings'}
              className="inline-flex items-center gap-1.5 rounded-full bg-gradient-to-r from-[#F59E0B] to-[#EE6330] px-5 py-2 text-xs font-semibold text-white shadow-sm disabled:opacity-60"
            >
              {busy === 'settings' ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <CheckCircle2 className="h-3.5 w-3.5" />}
              Save billing settings
            </button>
          </div>
        </div>
      )}

      {/* ── CLIENT DRAWER ────────────────────────────────────────────────── */}
      <Modal
        open={Boolean(clientDetail)}
        onClose={() => setClientDetail(null)}
        title={clientDetail?.client?.school_name || 'Client billing'}
        subtitle={clientDetail?.client ? `${clientDetail.client.email} · ${clientDetail.client.city || '—'}` : ''}
        wide
      >
        {clientDetailLoading && <SkeletonPanel lines={5} className="my-2" />}

        {!clientDetailLoading && clientDetail?.subscription && (
          <div className="space-y-5">
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">                <div className="rounded-xl bg-[#FFFDF9] p-3">
                <div className="text-[10px] uppercase text-slate-400">Monthly</div>
                <div className="text-sm font-bold text-[#1D2B4F]">
                  {money(
                    (clientDetail.subscription.monthly_value || 0) *
                      (1 - Number(clientDetail.subscription.discount_percent || 0) / 100) +
                      (clientDetail.services || [])
                        .filter((item) => item.is_active)
                        .reduce((sum, item) => sum + Number(item.monthly_value || 0), 0),
                  )}
                </div>
              </div>
              <div className="rounded-xl bg-[#FFFDF9] p-3">
                <div className="text-[10px] uppercase text-slate-400">Outstanding</div>
                <div className={`text-sm font-bold ${clientDetail.totals.outstanding > 0 ? 'text-rose-600' : 'text-[#1D2B4F]'}`}>{money(clientDetail.totals.outstanding)}</div>
              </div>
              <div className="rounded-xl bg-[#FFFDF9] p-3">
                <div className="text-[10px] uppercase text-slate-400">Lifetime billed</div>
                <div className="text-sm font-bold text-[#1D2B4F]">{money(clientDetail.totals.lifetime_billed)}</div>
              </div>
              <div className="rounded-xl bg-[#FFFDF9] p-3">
                <div className="text-[10px] uppercase text-slate-400">Renewal</div>
                <div className="text-sm font-bold text-[#1D2B4F]">{shortDate(clientDetail.subscription.renews_on)}</div>
              </div>
            </div>

            <div className="rounded-xl border border-orange-100 p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-xs font-bold uppercase tracking-wide text-slate-500">Entitlements &amp; usage</h3>
                <div className="flex items-center gap-2">
                  <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-[10px] font-semibold text-emerald-700">
                    {clientDetail.entitlements?.usage?.theme_edits_used ?? 0}/
                    {Number(clientDetail.entitlements?.limits?.theme_edits_per_month || 0) || '∞'} theme edits this month
                  </span>
                  <button
                    type="button"
                    onClick={() => resetClientUsage()}
                    className="inline-flex items-center gap-1 rounded-full border border-slate-200 px-2.5 py-1 text-[10px] font-semibold text-slate-600 hover:text-[#EE6330]"
                  >
                    <RefreshCw className="h-3 w-3" /> Reset month
                  </button>
                  <button
                    type="button"
                    onClick={() => applyPlanModules()}
                    className="inline-flex items-center gap-1 rounded-full border border-slate-200 px-2.5 py-1 text-[10px] font-semibold text-slate-600 hover:text-[#EE6330]"
                  >
                    <Sparkles className="h-3 w-3" /> Apply plan modules
                  </button>
                </div>
              </div>
              <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-5">
                {(catalog?.quotas || []).map((row) => (
                  <label key={row.key} className="block">
                    <span className="text-[10px] font-semibold uppercase tracking-wide text-slate-500">{row.label}</span>
                    <input
                      type="number"
                      min="0"
                      value={subForm?.limits?.[row.key] ?? 0}
                      onChange={(event) =>
                        setSubForm((prev) => ({
                          ...prev,
                          limits: { ...(prev?.limits || {}), [row.key]: Math.max(0, Number(event.target.value || 0)) },
                        }))
                      }
                      className={`${inputClass} mt-1`}
                    />
                  </label>
                ))}
              </div>
              <div className="mt-3 grid grid-cols-2 gap-1.5 sm:grid-cols-3">
                {(catalog?.features || []).map((row) => (
                  <label key={row.key} className="inline-flex items-center gap-2 rounded-lg bg-[#FFFDF9] px-2 py-1.5 text-[11px] font-semibold text-slate-600" title={row.hint}>
                    <input
                      type="checkbox"
                      checked={Boolean(subForm?.limits?.[row.key])}
                      onChange={(event) =>
                        setSubForm((prev) => ({
                          ...prev,
                          limits: { ...(prev?.limits || {}), [row.key]: event.target.checked },
                        }))
                      }
                      className="h-3.5 w-3.5 accent-[#EE6330]"
                    />
                    {row.label}
                  </label>
                ))}
              </div>
              <p className="mt-2 text-[10px] text-slate-400">These values override the plan for this client only. 0 = unlimited.</p>
              <div className="mt-3 flex flex-wrap gap-1">
                {(clientDetail.entitlements?.modules || []).map((key) => {
                  const cat = (catalog?.categories || []).find((c) => c.key === clientDetail.client?.category);
                  const global = (catalog?.modules || []).find((row) => row.key === key);
                  return (
                    <span key={key} className="rounded-full border border-slate-200 bg-slate-50 px-2 py-0.5 text-[10px] font-semibold text-slate-600">
                      {clientDetail.entitlements?.module_labels?.[key] || cat?.module_labels?.[key] || global?.label || key}
                    </span>
                  );
                })}
              </div>
            </div>

            <div className="rounded-xl border border-orange-100 p-4">
              <div className="flex items-center justify-between">
                <h3 className="text-xs font-bold uppercase tracking-wide text-slate-500">Subscription</h3>
                <Chip status={clientDetail.subscription.configured ? clientDetail.subscription.status : 'not_set'} />
              </div>
              <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
                <Field label="Plan">
                  <select
                    value={subForm?.plan_id || ''}
                    onChange={(event) => {
                      const plan = activePlanList.find((item) => item.id === Number(event.target.value));
                      setSubForm((prev) => ({
                        ...prev,
                        plan_id: event.target.value,
                        ...(plan
                          ? { price: plan.price, billing_cycle: plan.billing_cycle, limits: { ...(plan.limits || {}) } }
                          : (() => {
                              const free = activePlanList.find((item) => (item.code || '').toLowerCase() === 'free');
                              return free
                                ? { price: 0, billing_cycle: free.billing_cycle, limits: { ...(free.limits || {}) }, status: 'active' }
                                : { price: 0, status: 'active' };
                            })()),
                      }));
                    }}
                    className={inputClass}
                  >
                    <option value="">Return to Free Trial</option>
                    {activePlanList.map((plan) => (
                      <option key={plan.id} value={plan.id}>
                        {plan.name} · {money(plan.price)}/{plan.billing_cycle_label.toLowerCase()}
                      </option>
                    ))}
                  </select>
                </Field>
                <Field label="Status">
                  <select value={subForm?.status || 'active'} onChange={(event) => setSubForm((prev) => ({ ...prev, status: event.target.value }))} className={inputClass}>
                    <option value="active">Active</option>
                    <option value="trial">Trial</option>
                    <option value="past_due">Past due</option>
                    <option value="paused">Paused</option>
                    <option value="cancelled">Cancelled</option>
                  </select>
                </Field>
                <Field label="Billing cycle">
                  <select value={subForm?.billing_cycle || 'monthly'} onChange={(event) => setSubForm((prev) => ({ ...prev, billing_cycle: event.target.value }))} className={inputClass}>
                    {CYCLES.map((cycle) => (
                      <option key={cycle.id} value={cycle.id}>{cycle.label}</option>
                    ))}
                  </select>
                </Field>
                <Field label={`Plan price (${currencySymbol()})`}>
                  <input type="number" value={subForm?.price ?? ''} onChange={(event) => setSubForm((prev) => ({ ...prev, price: event.target.value }))} className={inputClass} />
                </Field>
                <Field label="Discount %">
                  <input type="number" min="0" max="100" value={subForm?.discount_percent ?? 0} onChange={(event) => setSubForm((prev) => ({ ...prev, discount_percent: event.target.value }))} className={inputClass} />
                </Field>
                <Field label="Seats">
                  <input type="number" min="1" value={subForm?.seats ?? 1} onChange={(event) => setSubForm((prev) => ({ ...prev, seats: event.target.value }))} className={inputClass} />
                </Field>
                <Field label="Started on">
                  <input type="date" value={subForm?.started_on || ''} onChange={(event) => setSubForm((prev) => ({ ...prev, started_on: event.target.value }))} className={inputClass} />
                </Field>
                <Field label="Renews on">
                  <input type="date" value={subForm?.renews_on || ''} onChange={(event) => setSubForm((prev) => ({ ...prev, renews_on: event.target.value }))} className={inputClass} />
                </Field>
                <label className="mt-6 inline-flex items-center gap-2 text-xs font-semibold text-slate-600">
                  <input type="checkbox" checked={Boolean(subForm?.auto_renew)} onChange={(event) => setSubForm((prev) => ({ ...prev, auto_renew: event.target.checked }))} className="h-4 w-4 accent-[#EE6330]" />
                  Auto-renew
                </label>
                <Field label="Notes" className="sm:col-span-2 lg:col-span-3">
                  <textarea rows={2} value={subForm?.notes || ''} onChange={(event) => setSubForm((prev) => ({ ...prev, notes: event.target.value }))} className={inputClass} />
                </Field>
              </div>
              <div className="mt-3 flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={saveSubscription}
                  disabled={busy === 'subscription'}
                  className="inline-flex items-center gap-1.5 rounded-full bg-gradient-to-r from-[#F59E0B] to-[#EE6330] px-4 py-2 text-xs font-semibold text-white disabled:opacity-60"
                >
                  {busy === 'subscription' ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <CheckCircle2 className="h-3.5 w-3.5" />}
                  Save subscription
                </button>
                <button
                  type="button"
                  onClick={changePlanProrated}
                  disabled={busy === 'change-plan'}
                  className="inline-flex items-center gap-1.5 rounded-full border border-emerald-300 bg-emerald-50 px-4 py-2 text-xs font-semibold text-emerald-800 hover:bg-emerald-100 disabled:opacity-60"
                >
                  {busy === 'change-plan' ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <CalendarClock className="h-3.5 w-3.5" />}
                  Change plan (prorated)
                </button>
                <button
                  type="button"
                  onClick={() => generateInvoice(clientDetail.client.school_id, 'invoice')}
                  disabled={!clientDetail.subscription.configured || busy === `generate-${clientDetail.client.school_id}`}
                  className="inline-flex items-center gap-1.5 rounded-full border border-orange-200 px-4 py-2 text-xs font-semibold text-[#1D2B4F] hover:text-[#EE6330] disabled:opacity-40"
                >
                  <Receipt className="h-3.5 w-3.5" /> Generate invoice
                </button>
                <button
                  type="button"
                  onClick={() => generateInvoice(clientDetail.client.school_id, 'quotation')}
                  disabled={!clientDetail.subscription.configured || busy === `generate-${clientDetail.client.school_id}`}
                  className="inline-flex items-center gap-1.5 rounded-full border border-orange-200 px-4 py-2 text-xs font-semibold text-[#1D2B4F] hover:text-[#EE6330] disabled:opacity-40"
                >
                  <FileText className="h-3.5 w-3.5" /> Generate quotation
                </button>
                <button
                  type="button"
                  onClick={() => runReminders([clientDetail.client.school_id])}
                  className="inline-flex items-center gap-1.5 rounded-full border border-slate-200 px-4 py-2 text-xs font-semibold text-slate-600 hover:text-[#EE6330]"
                >
                  <BellRing className="h-3.5 w-3.5" /> Renewal reminder
                </button>
              </div>
            </div>

            <div className="rounded-xl border border-orange-100 p-4">
              <h3 className="text-xs font-bold uppercase tracking-wide text-slate-500">Add-on services</h3>
              <div className="mt-2 space-y-2">
                {(clientDetail.services || []).map((service) => (
                  <div key={service.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-[#FFFDF9] px-3 py-2 text-xs">
                    <div>
                      <div className="font-semibold text-[#1D2B4F]">{service.name}</div>
                      <div className="text-[10px] text-slate-400">
                        {money(service.amount)} · {service.cycle_label} · qty {service.quantity}
                        {service.is_active ? '' : ' · inactive'}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => removeService(service)}
                      className="rounded-full border border-slate-200 p-1.5 text-slate-400 hover:border-rose-300 hover:text-rose-600"
                      aria-label="Remove service"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                ))}
                {!clientDetail.services?.length && <p className="text-[11px] text-slate-400">No add-on services.</p>}
              </div>
              <div className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-5">
                <input value={serviceForm.name} onChange={(event) => setServiceForm((prev) => ({ ...prev, name: event.target.value }))} placeholder="Service name" className={`${inputClass} sm:col-span-2`} />
                <input type="number" value={serviceForm.amount} onChange={(event) => setServiceForm((prev) => ({ ...prev, amount: event.target.value }))} placeholder="Amount ₹" className={inputClass} />
                <select value={serviceForm.cycle} onChange={(event) => setServiceForm((prev) => ({ ...prev, cycle: event.target.value }))} className={inputClass}>
                  {CYCLES.map((cycle) => (
                    <option key={cycle.id} value={cycle.id}>{cycle.label}</option>
                  ))}
                </select>
                <button
                  type="button"
                  onClick={addService}
                  disabled={busy === 'service'}
                  className="rounded-lg bg-[#1D2B4F] px-3 py-2 text-xs font-semibold text-white disabled:opacity-60"
                >
                  Add
                </button>
              </div>
            </div>

            <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
              <div className="rounded-xl border border-orange-100 p-4">
                <div className="flex items-center justify-between">
                  <h3 className="text-xs font-bold uppercase tracking-wide text-slate-500">Documents</h3>
                  <span className="text-[10px] text-slate-400">{clientDetail.totals.invoice_count} invoices</span>
                </div>
                <div className="mt-2 max-h-56 space-y-1.5 overflow-y-auto">
                  {(clientDetail.documents || []).map((doc) => (
                    <button
                      key={doc.id}
                      type="button"
                      onClick={() => {
                        setClientDetail(null);
                        openDocument(doc.id);
                      }}
                      className="flex w-full items-center justify-between gap-2 rounded-lg bg-[#FFFDF9] px-3 py-2 text-left text-xs hover:bg-[#FFF7ED]"
                    >
                      <span className="font-semibold text-[#1D2B4F]">{doc.number}</span>
                      <span className="text-[10px] text-slate-400">{shortDate(doc.issue_date)}</span>
                      <span className="font-semibold text-[#1D2B4F]">{money(doc.total)}</span>
                      <Chip status={doc.status} />
                    </button>
                  ))}
                  {!clientDetail.documents?.length && <p className="text-[11px] text-slate-400">No documents yet.</p>}
                </div>
              </div>
              <div className="rounded-xl border border-orange-100 p-4">
                <h3 className="text-xs font-bold uppercase tracking-wide text-slate-500">Payments</h3>
                <div className="mt-2 max-h-56 space-y-1.5 overflow-y-auto">
                  {(clientDetail.payments || []).map((pay) => (
                    <div key={pay.id} className="flex items-center justify-between gap-2 rounded-lg bg-[#FFFDF9] px-3 py-2 text-xs">
                      <span className="text-slate-600">{shortDate(pay.paid_on)}</span>
                      <span className="text-[10px] uppercase text-slate-400">{pay.method}</span>
                      <span className="font-semibold text-emerald-600">{money(pay.amount)}</span>
                      <span className="text-[10px] text-slate-400">{pay.number}</span>
                    </div>
                  ))}
                  {!clientDetail.payments?.length && <p className="text-[11px] text-slate-400">No payments recorded.</p>}
                </div>
              </div>
            </div>
          </div>
        )}
      </Modal>

      {/* ── DOCUMENT EDITOR ─────────────────────────────────────────────── */}
      <Modal
        open={Boolean(docEditor)}
        onClose={() => setDocEditor(null)}
        title={
          docEditor
            ? `${docEditor.id ? 'Edit' : 'New'} ${docEditor.doc_type === 'quotation' ? 'quotation' : 'invoice'}${
                docEditor.number ? ` · ${docEditor.number}` : ''
              }`
            : ''
        }
        subtitle="Line items, tax and terms in one place"
        wide
        footer={
          docEditor ? (
            <>
              <button
                type="button"
                onClick={() => setDocEditor(null)}
                className="rounded-full border border-slate-200 px-4 py-2 text-xs font-semibold text-slate-600"
              >
                Cancel
              </button>
              {docEditor.id && (
                <button
                  type="button"
                  onClick={() => pdfPreview(docEditor)}
                  className="inline-flex items-center gap-1.5 rounded-full border border-orange-200 px-4 py-2 text-xs font-semibold text-[#1D2B4F]"
                >
                  <Printer className="h-3.5 w-3.5" /> Preview / print
                </button>
              )}
              {docEditor.id && docEditor.status !== 'void' && (
                <button
                  type="button"
                  onClick={() => openSend(docEditor)}
                  className="inline-flex items-center gap-1.5 rounded-full border border-orange-200 px-4 py-2 text-xs font-semibold text-[#1D2B4F]"
                >
                  <Send className="h-3.5 w-3.5" /> Email
                </button>
              )}
              <button
                type="button"
                onClick={() => saveDocument(false)}
                disabled={docSaving}
                className="inline-flex items-center gap-1.5 rounded-full bg-gradient-to-r from-[#F59E0B] to-[#EE6330] px-4 py-2 text-xs font-semibold text-white disabled:opacity-60"
              >
                {docSaving ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <CheckCircle2 className="h-3.5 w-3.5" />}
                {docEditor.id ? 'Save document' : 'Create draft'}
              </button>
            </>
          ) : null
        }
      >
        {docEditor && (
          <div className="space-y-4">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <Field label="Client">
                <select value={docEditor.school_id || ''} onChange={(event) => onPickClient(event.target.value)} className={inputClass}>
                  <option value="">Manual / no client</option>
                  {allClients.map((row) => (
                    <option key={row.school_id} value={row.school_id}>{row.school_name}</option>
                  ))}
                </select>
              </Field>
              <Field label="Status">
                <select value={docEditor.status || 'draft'} onChange={(event) => setDocField('status', event.target.value)} className={inputClass}>
                  <option value="draft">Draft</option>
                  <option value="sent">Sent</option>
                  {docEditor.doc_type === 'quotation' && (
                    <>
                      <option value="accepted">Accepted</option>
                      <option value="declined">Declined</option>
                      <option value="expired">Expired</option>
                    </>
                  )}
                  <option value="void">Void</option>
                </select>
              </Field>
              <Field label="Issue date">
                <input type="date" value={docEditor.issue_date || ''} onChange={(event) => setDocField('issue_date', event.target.value)} className={inputClass} />
              </Field>
              <Field label={docEditor.doc_type === 'quotation' ? 'Valid until' : 'Due date'}>
                <input type="date" value={docEditor.due_date || ''} onChange={(event) => setDocField('due_date', event.target.value)} className={inputClass} />
              </Field>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <Field label="Billed to">
                <input value={docEditor.client_name || ''} onChange={(event) => setDocField('client_name', event.target.value)} className={inputClass} />
              </Field>
              <Field label="Email">
                <input type="email" value={docEditor.client_email || ''} onChange={(event) => setDocField('client_email', event.target.value)} className={inputClass} />
              </Field>
              <Field label="Phone">
                <input value={docEditor.client_phone || ''} onChange={(event) => setDocField('client_phone', event.target.value)} className={inputClass} />
              </Field>
              <Field label="Address">
                <input value={docEditor.client_address || ''} onChange={(event) => setDocField('client_address', event.target.value)} className={inputClass} />
              </Field>
              <Field label="Service period from">
                <input type="date" value={docEditor.period_start || ''} onChange={(event) => setDocField('period_start', event.target.value)} className={inputClass} />
              </Field>
              <Field label="Service period to">
                <input type="date" value={docEditor.period_end || ''} onChange={(event) => setDocField('period_end', event.target.value)} className={inputClass} />
              </Field>
              <div className="flex items-end sm:col-span-2">
                <button
                  type="button"
                  onClick={applySubscriptionLines}
                  disabled={!docEditor.school_id}
                  className="inline-flex items-center gap-1.5 rounded-full border border-orange-200 px-4 py-2 text-xs font-semibold text-[#1D2B4F] hover:text-[#EE6330] disabled:opacity-40"
                >
                  <Sparkles className="h-3.5 w-3.5" /> Fill from subscription
                </button>
              </div>
            </div>

            <div className="overflow-hidden rounded-xl border border-slate-200">
              <table className="w-full text-left text-xs">
                <thead className="bg-[#FFFDF9] text-[10px] uppercase tracking-wide text-slate-400">
                  <tr>
                    <th className="px-3 py-2">Description</th>
                    <th className="w-20 px-2 py-2">Qty</th>
                    <th className="w-28 px-2 py-2">Rate ₹</th>
                    <th className="w-28 px-2 py-2 text-right">Amount</th>
                    <th className="w-8 px-2 py-2" />
                  </tr>
                </thead>
                <tbody>
                  {(docEditor.lines || []).map((line, index) => (
                    <tr key={index} className="border-t border-slate-100">
                      <td className="px-3 py-2">
                        <input
                          value={line.description}
                          onChange={(event) => setLine(index, 'description', event.target.value)}
                          placeholder="Service description"
                          className="w-full rounded-md border border-transparent px-1 py-1 text-xs outline-none hover:border-slate-200 focus:border-[#EE6330]"
                        />
                      </td>
                      <td className="px-2 py-2">
                        <input
                          type="number"
                          min="0"
                          step="0.5"
                          value={line.quantity ?? 1}
                          onChange={(event) => setLine(index, 'quantity', event.target.value)}
                          className="w-full rounded-md border border-slate-200 px-2 py-1 text-xs"
                        />
                      </td>
                      <td className="px-2 py-2">
                        <input
                          type="number"
                          min="0"
                          value={line.rate ?? ''}
                          onChange={(event) => setLine(index, 'rate', event.target.value)}
                          className="w-full rounded-md border border-slate-200 px-2 py-1 text-xs"
                        />
                      </td>
                      <td className="px-2 py-2 text-right font-semibold text-[#1D2B4F]">
                        {money(Number(line.quantity || 0) * Number(line.rate || 0))}
                      </td>
                      <td className="px-2 py-2">
                        <button type="button" onClick={() => removeLine(index)} className="text-slate-400 hover:text-rose-600" aria-label="Remove line">
                          <X className="h-3.5 w-3.5" />
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <div className="flex items-center justify-between border-t border-slate-100 bg-[#FFFDF9] px-3 py-2">
                <button type="button" onClick={addLine} className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#EE6330]">
                  <Plus className="h-3 w-3" /> Add line
                </button>
                <span className="text-[11px] text-slate-500">Subtotal {money(docTotals.subtotal)}</span>
              </div>
            </div>

            <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
              <div className="space-y-3">
                <Field label="Notes on the document">
                  <textarea rows={3} value={docEditor.notes || ''} onChange={(event) => setDocField('notes', event.target.value)} className={inputClass} />
                </Field>
                <Field label="Terms & conditions">
                  <textarea rows={3} value={docEditor.terms || ''} onChange={(event) => setDocField('terms', event.target.value)} className={inputClass} placeholder="Leave blank to use the default terms from Settings." />
                </Field>
              </div>
              <div className="rounded-xl border border-slate-200 p-4">
                <div className="space-y-2 text-xs">
                  <div className="flex items-center justify-between">
                    <span className="text-slate-500">Subtotal</span>
                    <span className="font-semibold text-[#1D2B4F]">{money(docTotals.subtotal)}</span>
                  </div>
                  <div className="flex items-center justify-between gap-3">
                    <span className="text-slate-500">Discount (₹)</span>
                    <input
                      type="number"
                      min="0"
                      value={docEditor.discount || ''}
                      onChange={(event) => setDocField('discount', event.target.value)}
                      className="w-28 rounded-md border border-slate-200 px-2 py-1 text-right text-xs"
                    />
                  </div>
                  <div className="flex items-center justify-between gap-3">
                    <span className="text-slate-500">GST %</span>
                    <input
                      type="number"
                      min="0"
                      max="100"
                      step="0.5"
                      value={docEditor.tax_percent ?? 0}
                      onChange={(event) => setDocField('tax_percent', event.target.value)}
                      className="w-28 rounded-md border border-slate-200 px-2 py-1 text-right text-xs"
                    />
                  </div>
                  <div className="flex items-center justify-between">
                    <span className="text-slate-500">Tax</span>
                    <span className="font-semibold text-[#1D2B4F]">{money(docTotals.tax)}</span>
                  </div>
                  <div className="mt-2 flex items-center justify-between border-t border-slate-200 pt-2">
                    <span className="font-bold text-[#1D2B4F]">Total</span>
                    <span className="text-lg font-extrabold text-[#EE6330]">{money(docTotals.total)}</span>
                  </div>
                </div>
              </div>
            </div>
          </div>
        )}
      </Modal>

      {/* ── SEND EMAIL ───────────────────────────────────────────────────── */}
      <Modal
        open={Boolean(sendTarget)}
        onClose={() => setSendTarget(null)}
        title={`Email ${sendTarget?.doc_type === 'quotation' ? 'quotation' : 'invoice'} ${sendTarget?.number || ''}`}
        subtitle="Professionally formatted email with a client-viewable link"
        footer={
          <>
            <button type="button" onClick={() => setSendTarget(null)} className="rounded-full border border-slate-200 px-4 py-2 text-xs font-semibold text-slate-600">
              Cancel
            </button>
            <button
              type="button"
              onClick={sendDocument}
              disabled={busy === 'send'}
              className="inline-flex items-center gap-1.5 rounded-full bg-gradient-to-r from-[#F59E0B] to-[#EE6330] px-4 py-2 text-xs font-semibold text-white disabled:opacity-60"
            >
              {busy === 'send' ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Send className="h-3.5 w-3.5" />}
              Send email
            </button>
          </>
        }
      >
        <div className="space-y-3">
          <Field label="To">
            <input type="email" value={sendForm.to} onChange={(event) => setSendForm((prev) => ({ ...prev, to: event.target.value }))} className={inputClass} placeholder="client@example.com" />
          </Field>
          <Field label="Subject">
            <input value={sendForm.subject} onChange={(event) => setSendForm((prev) => ({ ...prev, subject: event.target.value }))} className={inputClass} />
          </Field>
          <Field label="Message" hint="The invoice table, totals and payment details are added automatically below your note.">
            <textarea rows={6} value={sendForm.message} onChange={(event) => setSendForm((prev) => ({ ...prev, message: event.target.value }))} className={inputClass} />
          </Field>
          {sendTarget && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-[#FFFDF9] px-3 py-2 text-[11px] text-slate-500">
              <span>Client link: {shortDate(sendTarget.issue_date)} · {money(sendTarget.total)}</span>
              <button type="button" onClick={() => copyLink(sendTarget)} className="inline-flex items-center gap-1 font-semibold text-[#EE6330]">
                <Copy className="h-3 w-3" /> Copy share link
              </button>
            </div>
          )}
        </div>
      </Modal>

      {/* ── RECORD PAYMENT ───────────────────────────────────────────────── */}
      <Modal
        open={Boolean(payTarget)}
        onClose={() => setPayTarget(null)}
        title={`Record payment · ${payTarget?.number || ''}`}
        subtitle={payTarget ? `${payTarget.client_name} · balance ${money(payTarget.balance)}` : ''}
        footer={
          <>
            <button type="button" onClick={() => setPayTarget(null)} className="rounded-full border border-slate-200 px-4 py-2 text-xs font-semibold text-slate-600">
              Cancel
            </button>
            <button
              type="button"
              onClick={submitPayment}
              disabled={busy === 'payment'}
              className="inline-flex items-center gap-1.5 rounded-full bg-gradient-to-r from-[#F59E0B] to-[#EE6330] px-4 py-2 text-xs font-semibold text-white disabled:opacity-60"
            >
              {busy === 'payment' ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <CreditCard className="h-3.5 w-3.5" />}
              Save payment
            </button>
          </>
        }
      >
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <Field label="Amount (₹)">
            <input type="number" min="0" value={payForm.amount} onChange={(event) => setPayForm((prev) => ({ ...prev, amount: event.target.value }))} className={inputClass} />
          </Field>
          <Field label="Method">
            <select value={payForm.method} onChange={(event) => setPayForm((prev) => ({ ...prev, method: event.target.value }))} className={inputClass}>
              {PAYMENT_METHODS.map((method) => (
                <option key={method.id} value={method.id}>{method.label}</option>
              ))}
            </select>
          </Field>
          <Field label="Reference / UTR">
            <input value={payForm.reference} onChange={(event) => setPayForm((prev) => ({ ...prev, reference: event.target.value }))} className={inputClass} />
          </Field>
          <Field label="Paid on">
            <input type="date" value={payForm.paid_on} onChange={(event) => setPayForm((prev) => ({ ...prev, paid_on: event.target.value }))} className={inputClass} />
          </Field>
          <Field label="Note" className="sm:col-span-2">
            <input value={payForm.note} onChange={(event) => setPayForm((prev) => ({ ...prev, note: event.target.value }))} className={inputClass} />
          </Field>
        </div>
      </Modal>

      {/* ── PLAN EDITOR ──────────────────────────────────────────────────── */}
      <Modal
        open={Boolean(planEditor)}
        onClose={() => setPlanEditor(null)}
        wide
        bodyId="plan-editor-body"
        title={
          <span className="flex flex-wrap items-center gap-2">
            <span>{planEditor?.id ? 'Edit plan' : 'New plan'}</span>
            {planEditor?.name ? <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-bold text-slate-600">{planEditor.name}</span> : null}
            <span className="rounded-full bg-orange-50 px-2 py-0.5 text-[10px] font-bold text-[#EE6330]">
              {planEditor?.custom_price ? 'Custom' : `₹${Number(planEditor?.price || 0)}`}
            </span>
            {planEditor?.is_active ? (
              <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-[10px] font-bold text-emerald-700">Active</span>
            ) : (
              <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-bold text-slate-500">Inactive</span>
            )}
            {planEditor?.is_public ? (
              <span className="rounded-full bg-sky-50 px-2 py-0.5 text-[10px] font-bold text-sky-700">Public</span>
            ) : (
              <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-bold text-slate-500">Hidden</span>
            )}
          </span>
        }
        subtitle={`Step ${planStep} of ${PLAN_STEPS.length} — ${PLAN_STEPS[planStep - 1].hint}`}
        footer={
          <>
            <button type="button" onClick={() => setPlanEditor(null)} className="rounded-full border border-slate-200 px-4 py-2 text-xs font-semibold text-slate-600">
              Cancel
            </button>
            <span className="mr-auto text-[10px] text-slate-400">
              {planStep > 1 ? `Step ${planStep} of ${PLAN_STEPS.length}` : 'All changes apply after Save plan'}
            </span>
            {planStep > 1 && (
              <button
                type="button"
                onClick={prevPlanStep}
                className="inline-flex items-center gap-1 rounded-full border border-slate-200 px-4 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-50"
              >
                <ChevronLeft className="h-3.5 w-3.5" /> Back
              </button>
            )}
            {planStep < PLAN_STEPS.length ? (
              <button
                type="button"
                onClick={nextPlanStep}
                className="inline-flex items-center gap-1 rounded-full bg-[#1D2B4F] px-4 py-2 text-xs font-semibold text-white hover:bg-[#EE6330]"
              >
                Next <ChevronRight className="h-3.5 w-3.5" />
              </button>
            ) : (
              <button
                type="button"
                onClick={savePlan}
                disabled={busy === 'plan'}
                className="inline-flex items-center gap-1.5 rounded-full bg-gradient-to-r from-[#F59E0B] to-[#EE6330] px-4 py-2 text-xs font-semibold text-white disabled:opacity-60"
              >
                {busy === 'plan' ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <CheckCircle2 className="h-3.5 w-3.5" />}
                Save plan
              </button>
            )}
          </>
        }
      >
        {planEditor && (
          <div className="space-y-4">
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-4">
              {PLAN_STEPS.map((step) => {
                const active = planStep === step.id;
                const done = step.id < planStep;
                const reachable = step.id <= planMaxStep;
                return (
                  <button
                    key={step.id}
                    type="button"
                    onClick={() => goPlanStep(step.id)}
                    disabled={!reachable}
                    className={`flex items-center gap-2 rounded-xl border px-3 py-2 text-left transition ${
                      active
                        ? 'border-[#EE6330] bg-[#FFF7ED] text-[#1D2B4F]'
                        : done
                          ? 'border-emerald-200 bg-emerald-50/60 text-[#1D2B4F]'
                          : reachable
                            ? 'border-slate-200 bg-white text-slate-600'
                            : 'border-slate-100 bg-slate-50 text-slate-300'
                    }`}
                  >
                    <span className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-[10px] font-black ${active ? 'bg-[#EE6330] text-white' : done ? 'bg-emerald-500 text-white' : 'bg-slate-200 text-slate-600'}`}>
                      {done ? <Check className="h-3 w-3" /> : step.id}
                    </span>
                    <span>
                      <span className="block text-[11px] font-bold">{step.label}</span>
                      <span className="block text-[9px] text-slate-400">{step.hint}</span>
                    </span>
                  </button>
                );
              })}
            </div>

            {planStep === 1 && (
              <div className="space-y-4">
                <div className="rounded-xl border border-orange-100 bg-[#FFF9F5] p-3">
                  <div className="text-xs font-bold text-[#1D2B4F]">Plan basics</div>
                  <p className="mt-0.5 text-[10px] text-slate-400">Name and describe the plan. The code is used internally and in URLs.</p>
                  <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <Field label="Plan name *">
                      <input
                        value={planEditor.name}
                        onChange={(event) => {
                          setPlanError('');
                          setPlanEditor((prev) => ({ ...prev, name: event.target.value }));
                        }}
                        className={inputClass}
                      />
                      {planError ? <span className="mt-1 block text-[10px] font-semibold text-rose-600">{planError}</span> : null}
                    </Field>
                    <Field label="Code" hint="Leave blank to derive from the name.">
                      <input value={planEditor.code} onChange={(event) => setPlanEditor((prev) => ({ ...prev, code: event.target.value }))} className={inputClass} />
                    </Field>
                    <Field label="Description" className="sm:col-span-2">
                      <textarea rows={2} value={planEditor.description} onChange={(event) => setPlanEditor((prev) => ({ ...prev, description: event.target.value }))} className={inputClass} />
                    </Field>
                  </div>
                </div>

                <div className="rounded-xl border border-orange-100 bg-white p-3">
                  <div className="text-xs font-bold text-[#1D2B4F]">Pricing &amp; billing</div>
                  <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <Field label="Price (₹)" hint={planEditor.custom_price ? 'Disabled while Custom pricing is on.' : '0 = free plan.'}>
                      <input
                        type="number"
                        min="0"
                        disabled={Boolean(planEditor.custom_price)}
                        value={planEditor.price ?? ''}
                        onChange={(event) => setPlanEditor((prev) => ({ ...prev, price: event.target.value }))}
                        className={`${inputClass} disabled:bg-slate-100 disabled:text-slate-400`}
                      />
                    </Field>
                    <Field label="Billing cycle">
                      <select value={planEditor.billing_cycle} onChange={(event) => setPlanEditor((prev) => ({ ...prev, billing_cycle: event.target.value }))} className={inputClass}>
                        {CYCLES.map((cycle) => (
                          <option key={cycle.id} value={cycle.id}>{cycle.label}</option>
                        ))}
                      </select>
                    </Field>
                    <Field label="Proration on a plan switch" hint="Empty = follow Billing → Settings.">
                      <select
                        value={planEditor.proration_policy || ''}
                        onChange={(event) => setPlanEditor((prev) => ({ ...prev, proration_policy: event.target.value }))}
                        className={inputClass}
                      >
                        <option value="">Inherit platform default</option>
                        <option value="prorate">Prorate this plan</option>
                        <option value="none">Never prorate</option>
                      </select>
                    </Field>
                    <Field label="Sort order" hint="Lower numbers appear first on the pricing page.">
                      <input type="number" value={planEditor.sort_order} onChange={(event) => setPlanEditor((prev) => ({ ...prev, sort_order: event.target.value }))} className={inputClass} />
                    </Field>
                  </div>
                  <label className="mt-3 inline-flex items-center gap-2 text-xs font-semibold text-slate-600">
                    <input type="checkbox" checked={Boolean(planEditor.custom_price)} onChange={(event) => setPlanEditor((prev) => ({ ...prev, custom_price: event.target.checked }))} className="h-4 w-4 accent-[#EE6330]" />
                    Custom pricing (show “Custom” instead of a price)
                  </label>
                </div>

                <div className="rounded-xl border border-orange-100 bg-white p-3">
                  <div className="text-xs font-bold text-[#1D2B4F]">Visibility on pricing page</div>
                  <div className="mt-3 flex flex-wrap gap-4">
                    <label className="inline-flex items-center gap-2 text-xs font-semibold text-slate-600">
                      <input type="checkbox" checked={Boolean(planEditor.is_active)} onChange={(event) => setPlanEditor((prev) => ({ ...prev, is_active: event.target.checked }))} className="h-4 w-4 accent-[#EE6330]" />
                      Active
                    </label>
                    <label className="inline-flex items-center gap-2 text-xs font-semibold text-slate-600">
                      <input type="checkbox" checked={Boolean(planEditor.is_public)} onChange={(event) => setPlanEditor((prev) => ({ ...prev, is_public: event.target.checked }))} className="h-4 w-4 accent-[#EE6330]" />
                      Public
                    </label>
                    <label className="inline-flex items-center gap-2 text-xs font-semibold text-slate-600">
                      <input type="checkbox" checked={Boolean(planEditor.is_featured)} onChange={(event) => setPlanEditor((prev) => ({ ...prev, is_featured: event.target.checked }))} className="h-4 w-4 accent-[#EE6330]" />
                      Mark as “Most popular” on the pricing page
                    </label>
                  </div>
                </div>
              </div>
            )}

            {planStep === 2 && (
              <div className="space-y-4">
                {(() => {
                  const knownFeatureKeys = new Set(FEATURE_GROUPS.flatMap((g) => g.featureKeys));
                  const otherFeatures = (catalog?.features || []).filter((row) => !knownFeatureKeys.has(row.key));
                  const quotaByKey = Object.fromEntries((catalog?.quotas || []).map((row) => [row.key, row]));
                  const featureByKey = Object.fromEntries((catalog?.features || []).map((row) => [row.key, row]));
                  const renderQuota = (row) => {
                    if (!row) return null;
                    const value = planEditor.limits?.[row.key] ?? 0;
                    const hint =
                      row.key === 'ai_generations_per_month'
                        ? 'AI writes content on all pages; one write drafts the whole website. 0 = unlimited. Applied automatically to every client assigned this plan.'
                        : row.key === 'custom_domains'
                          ? 'Own .com / .in domains connected to the website. 0 = no custom domain (not unlimited).'
                          : row.hint;
                    return (
                      <label key={row.key} className="block rounded-lg border border-slate-200 bg-white p-2.5">
                        <span className="block text-[11px] font-semibold text-[#1D2B4F]">{row.label}</span>
                        <input
                          type="number"
                          min="0"
                          value={value}
                          onChange={(event) => setLimit(row.key, Math.max(0, Number(event.target.value || 0)))}
                          className={`${inputClass} mt-1`}
                        />
                        {row.key === 'ai_generations_per_month' && (
                          <span className="mt-1 block text-[10px] font-semibold text-[#EE6330]">
                            {Number(value) > 0 ? `${Number(value)} full-site write${Number(value) === 1 ? '' : 's'} / month` : 'Unlimited writes / month'}
                          </span>
                        )}
                        <span className="mt-1 block text-[10px] leading-snug text-slate-400">{hint}</span>
                      </label>
                    );
                  };
                  const renderFeature = (row) => {
                    if (!row) return null;
                    return (
                      <label key={row.key} className="flex items-start gap-2 rounded-lg border border-slate-200 bg-white p-2.5">
                        <input
                          type="checkbox"
                          checked={Boolean(planEditor.limits?.[row.key])}
                          onChange={(event) => setLimit(row.key, event.target.checked)}
                          className="mt-0.5 h-3.5 w-3.5 accent-[#EE6330]"
                        />
                        <span>
                          <span className="block text-[11px] font-semibold text-[#1D2B4F]">{row.label}</span>
                          <span className="block text-[10px] leading-snug text-slate-400">{row.hint}</span>
                        </span>
                      </label>
                    );
                  };
                  return (
                    <>
                      {FEATURE_GROUPS.map((group) => (
                        <div key={group.title} className="rounded-xl border border-orange-100 bg-[#FFF9F5] p-3">
                          <div className="text-xs font-bold text-[#1D2B4F]">{group.title}</div>
                          <p className="mt-0.5 text-[10px] text-slate-400">{group.description}</p>
                          <div className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
                            {group.quotaKeys.map((key) => renderQuota(quotaByKey[key]))}
                            {group.featureKeys.map((key) => renderFeature(featureByKey[key]))}
                          </div>
                        </div>
                      ))}
                      {otherFeatures.length > 0 && (
                        <div className="rounded-xl border border-orange-100 bg-white p-3">
                          <div className="text-xs font-bold text-[#1D2B4F]">Other features</div>
                          <div className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
                            {otherFeatures.map((row) => renderFeature(row))}
                          </div>
                        </div>
                      )}
                    </>
                  );
                })()}
              </div>
            )}

            {planStep === 3 && (
              <div className="space-y-4">
            <div className="rounded-xl border border-orange-100 bg-[#FFF9F5] p-3">
              <div className="flex flex-wrap items-center gap-2">
                <Plug className="h-3.5 w-3.5 text-[#EE6330]" />
                <div className="text-xs font-bold text-[#1D2B4F]">Modules this plan includes</div>
                <span className="text-[10px] text-slate-400">
                  Unchecked modules are hidden from clients on this plan.
                </span>
              </div>
              <p className="mt-1 text-[10px] text-slate-400">
                Parent modules apply to every category. Lead / Enquiry stays in sync with Inquiry dashboard in Step 2 — Free Trial keeps it off; Starter and above turn it on. Leave empty to use the category&apos;s default modules. Overview and My Website are always included.
              </p>
              <div className="mt-2 flex flex-wrap gap-1.5">
                <button
                  type="button"
                  onClick={() => setPlanEditor((prev) => (prev ? { ...prev, moduleTab: 'all' } : prev))}
                  className={`rounded-full px-2.5 py-1 text-[10px] font-bold ${(planEditor.moduleTab || 'all') === 'all' ? 'bg-[#EE6330] text-white' : 'border border-orange-200 bg-white text-slate-600'}`}
                >
                  All categories
                </button>
                {(catalog?.categories || []).map((cat) => {
                  const allowed = new Set(cat.modules || []);
                  const count = (catalog?.modules || []).filter((row) => allowed.has(row.key) && isModulePicked({ ...planEditor, moduleTab: cat.key }, row.key)).length;
                  return (
                    <button
                      key={cat.key}
                      type="button"
                      onClick={() => setPlanEditor((prev) => (prev ? { ...prev, moduleTab: cat.key } : prev))}
                      className={`rounded-full px-2.5 py-1 text-[10px] font-bold ${planEditor.moduleTab === cat.key ? 'bg-[#EE6330] text-white' : 'border border-orange-200 bg-white text-slate-600'}`}
                    >
                      {cat.label}{count ? ` (${count})` : ''}
                    </button>
                  );
                })}
              </div>
              <div className="mt-2 flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => presetCategoryModules(planEditor.moduleTab || 'all')}
                  className="rounded-full border border-orange-200 bg-white px-2.5 py-1 text-[10px] font-semibold text-[#1D2B4F]"
                >
                  Use MVP modules for {(catalog?.categories || []).find((c) => c.key === planEditor.moduleTab)?.label || 'all categories'}
                </button>
                <button
                  type="button"
                  onClick={() => presetBaseModules(planEditor.moduleTab || 'all')}
                  className="rounded-full border border-orange-200 bg-white px-2.5 py-1 text-[10px] font-semibold text-[#1D2B4F]"
                  title="Overview, My Website, Announcement / Update and Staff & Roles — the free-tier bundle. Lead / Enquiry stays off."
                >
                  Use the free-tier modules
                </button>
              </div>
              {['Parent modules', 'Category modules'].map((section) => {
                const parentKeys = new Set(['overview', 'website', 'notices', 'inquiries', 'staff']);
                const tab = planEditor.moduleTab || 'all';
                const allowed = new Set(
                  tab === 'all'
                    ? (catalog?.modules || []).map((row) => row.key)
                    : ((catalog?.categories || []).find((c) => c.key === tab)?.modules || []),
                );
                const rows = (catalog?.modules || []).filter((row) => {
                  if (section === 'Parent modules') return parentKeys.has(row.key);
                  if (parentKeys.has(row.key)) return false;
                  return tab === 'all' || allowed.has(row.key);
                });
                if (!rows.length) return null;
                return (
                  <div key={section} className="mt-3 space-y-1.5">
                    <div className="text-[10px] font-bold uppercase tracking-wide text-slate-400">{section}</div>
                    <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-3">
                {rows.map((row) => {
                  const picked = isModulePicked(planEditor, row.key);
                  const builtinRow = (catalog?.categories || [])
                    .filter((c) => c.key === planEditor.moduleTab)
                    .some((c) => (c.modules || []).includes(row.key));
                  const caps = catalog?.module_limits?.[row.key] || [];
                  return (
                    <div
                      key={row.key}
                      className={`rounded-lg border px-2 py-1.5 ${picked ? 'border-orange-300 bg-white' : 'border-transparent bg-white/60'}`}
                    >
                      <label
                        className={`inline-flex items-center gap-2 text-[11px] font-semibold ${picked ? 'text-[#1D2B4F]' : 'text-slate-500'}`}
                        title={row.group || row.key}
                      >
                        <input
                          type="checkbox"
                          checked={picked}
                          onChange={() => toggleModule(row.key)}
                          className="h-3.5 w-3.5 accent-[#EE6330]"
                        />
                        {((catalog?.categories || []).find((c) => c.key === (planEditor.moduleTab || 'all'))?.module_labels || {})[row.key] || row.label}
                        {row.key === 'inquiries' && (
                          <span className="rounded bg-indigo-50 px-1 text-[8px] font-black uppercase text-indigo-600">
                            {planEditor.limits?.inquiry_dashboard ? 'Starter+' : 'needs Inquiry dashboard'}
                          </span>
                        )}
                        {builtinRow && row.key !== 'inquiries' && <span className="rounded bg-emerald-50 px-1 text-[8px] font-black uppercase text-emerald-600">MVP</span>}
                      </label>
                      {picked && caps.length > 0 && (
                        <div className="mt-1 space-y-1 border-t border-orange-100 pt-1">
                          {caps.map((cap) => (
                            <div key={cap.key} className="flex items-center justify-between gap-1 text-[10px] text-slate-500">
                              <span className="truncate" title={cap.hint}>{cap.label}</span>
                              <input
                                type="number"
                                min="0"
                                value={planEditor.limits?.[cap.key] ?? 0}
                                onChange={(event) => setLimit(cap.key, Math.max(0, Number(event.target.value || 0)))}
                                className="w-14 shrink-0 rounded border border-slate-200 px-1 py-0.5 text-right text-[10px] font-semibold text-[#1D2B4F]"
                                title="0 = unlimited"
                              />
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  );
                })}
                    </div>
                  </div>
                );
              })}
            </div>
              </div>
            )}

            {planStep === 4 && (
              <div className="space-y-4">
                <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
                  <div className="space-y-3">
                    <div className="rounded-xl border border-orange-100 bg-[#FFF9F5] p-3">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div>
                          <div className="text-xs font-bold text-[#1D2B4F]">Included features (one per line)</div>
                          <p className="mt-0.5 text-[10px] text-slate-400">Shown with a tick on the pricing card. Leave empty to auto-fill from entitlements.</p>
                        </div>
                        <button
                          type="button"
                          onClick={generateBullets}
                          disabled={busy === 'bullets'}
                          className="inline-flex items-center gap-1 rounded-full border border-orange-200 bg-white px-2.5 py-1 text-[10px] font-bold text-[#EE6330] hover:bg-orange-50 disabled:opacity-60"
                        >
                          {busy === 'bullets' ? <Loader2 className="h-3 w-3 animate-spin" /> : <Sparkles className="h-3 w-3" />} Generate from entitlements
                        </button>
                      </div>
                      <textarea rows={6} value={planEditor.features_text} onChange={(event) => setPlanEditor((prev) => ({ ...prev, features_text: event.target.value }))} className={`${inputClass} mt-2`} />
                    </div>
                    <div className="rounded-xl border border-orange-100 bg-white p-3">
                      <div className="text-xs font-bold text-[#1D2B4F]">Not included (one per line — shown struck through)</div>
                      <p className="mt-0.5 text-[10px] text-slate-400">Shown exactly as typed, in this order. Leave empty to derive the crossed-out list from the entitlements.</p>
                      <textarea rows={4} value={planEditor.not_included_text || ''} onChange={(event) => setPlanEditor((prev) => ({ ...prev, not_included_text: event.target.value }))} className={`${inputClass} mt-2`} />
                    </div>
                  </div>

                  <div className="rounded-xl border border-slate-200 bg-white p-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="text-xs font-bold text-[#1D2B4F]">Public card preview</div>
                      <span className="text-[10px] text-slate-400">
                        {planPreviewBusy ? 'updating…' : 'server card — same lines as /site#pricing'}
                      </span>
                    </div>
                    <div className="mt-2">
                      <PlanCard
                        variant="preview"
                        plan={previewPlan(
                          {
                            name: planEditor.name,
                            description: planEditor.description,
                            price: Number(planEditor.price || 0),
                            custom_price: planEditor.custom_price,
                            billing_cycle: planEditor.billing_cycle,
                            billing_cycle_label:
                              CYCLES.find((c) => c.id === planEditor.billing_cycle)?.label || 'Monthly',
                            is_featured: planEditor.is_featured,
                            is_active: planEditor.is_active,
                          },
                          planPreview,
                        )}
                      />
                    </div>
                    {(() => {
                      const warnings = planPreview?.warnings || [];
                      const dropped = planPreview?.dropped_lines || [];
                      if (!warnings.length && !dropped.length) return null;
                      return (
                        <div className="mt-2 rounded-lg border border-amber-200 bg-amber-50 p-2">
                          <div className="flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wide text-amber-800">
                            <AlertTriangle className="h-3 w-3" /> Copy contradicts the plan
                          </div>
                          <ul className="mt-1 space-y-0.5 text-[10px] text-amber-800">
                            {warnings.map((note) => (
                              <li key={note}>• {note}</li>
                            ))}
                          </ul>
                          {dropped.length ? (
                            <>
                              <div className="mt-2 text-[10px] font-bold uppercase tracking-wide text-amber-800">
                                Not on the card
                              </div>
                              <ul className="mt-1 space-y-0.5 text-[10px] text-amber-800">
                                {dropped.map((row) => (
                                  <li key={`${row.line}-${row.reason}`}>• {row.line} — {row.reason}</li>
                                ))}
                              </ul>
                            </>
                          ) : null}
                        </div>
                      );
                    })()}
                    <div className="mt-2 rounded-lg border border-orange-100 bg-[#FFF9F5] p-2">
                      <div className="flex flex-wrap items-center justify-between gap-1">
                        <span className="text-[10px] font-bold uppercase tracking-wide text-[#1D2B4F]">
                          Access enforced for this plan
                        </span>
                        <span className="text-[9px] text-slate-400">
                          {planPreview?.uses_category_defaults
                            ? 'Category defaults + enabled feature modules'
                            : 'Resolved from modules & feature toggles'}
                        </span>
                      </div>
                      <div className="mt-1.5 flex flex-wrap gap-1">
                        {(planPreview?.resolved_modules || []).map((moduleKey) => (
                          <span
                            key={moduleKey}
                            className="rounded-full border border-orange-200 bg-white px-2 py-0.5 text-[9px] font-bold text-[#1D2B4F]"
                          >
                            {planPreview?.module_labels?.[moduleKey] || moduleKey}
                          </span>
                        ))}
                      </div>
                      <div className="mt-1.5 flex flex-wrap gap-1">
                        {(catalog?.features || [])
                          .filter((row) => Boolean((planPreview?.limits || planEditor.limits || {})[row.key]))
                          .map((row) => (
                            <span
                              key={row.key}
                              className="rounded-full bg-emerald-50 px-2 py-0.5 text-[9px] font-semibold text-emerald-700"
                            >
                              {row.label}
                            </span>
                          ))}
                      </div>
                      {planPreview?.limits?.ai_generations_per_month !== undefined && (
                        <div className="mt-1.5 text-[9px] font-semibold text-slate-500">
                          AI quota:{' '}
                          {Number(planPreview.limits.ai_generations_per_month) > 0
                            ? `${Number(planPreview.limits.ai_generations_per_month)} full-site writes / month`
                            : 'Unlimited writes / month'}
                          {' · '}Theme edits / month:{' '}
                          {Number(planPreview.limits.theme_edits_per_month) > 0
                            ? Number(planPreview.limits.theme_edits_per_month)
                            : 'Unlimited'}
                        </div>
                      )}
                    </div>
                  </div>
                </div>

                <div className="rounded-xl border border-orange-100 bg-[#FFF9F5] p-3">
                  <div className="text-xs font-bold text-[#1D2B4F]">Summary before saving</div>
                  <div className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-6">
                    <div className="rounded-lg bg-white p-2">
                      <div className="text-[9px] font-bold uppercase tracking-wide text-slate-400">Price</div>
                      <div className="mt-0.5 text-xs font-bold text-[#1D2B4F]">
                        {planEditor.custom_price ? 'Custom' : `₹${Number(planEditor.price || 0)}`}
                      </div>
                    </div>
                    <div className="rounded-lg bg-white p-2">
                      <div className="text-[9px] font-bold uppercase tracking-wide text-slate-400">AI quota / month</div>
                      <div className="mt-0.5 text-xs font-bold text-[#1D2B4F]">
                        {Number(planEditor.limits?.ai_generations_per_month || 0) > 0
                          ? `${Number(planEditor.limits?.ai_generations_per_month)} full-site writes`
                          : 'Unlimited'}
                      </div>
                    </div>
                    <div className="rounded-lg bg-white p-2">
                      <div className="text-[9px] font-bold uppercase tracking-wide text-slate-400">Team seats</div>
                      <div className="mt-0.5 text-xs font-bold text-[#1D2B4F]">
                        {Number(planEditor.limits?.staff_seats || 0) > 0 ? Number(planEditor.limits?.staff_seats) : 'Unlimited'}
                      </div>
                    </div>
                    <div className="rounded-lg bg-white p-2">
                      <div className="text-[9px] font-bold uppercase tracking-wide text-slate-400">Custom domains</div>
                      <div className="mt-0.5 text-xs font-bold text-[#1D2B4F]">
                        {Number(planEditor.limits?.custom_domains || 0) > 0 ? Number(planEditor.limits?.custom_domains) : 'None'}
                      </div>
                    </div>
                    <div className="rounded-lg bg-white p-2">
                      <div className="text-[9px] font-bold uppercase tracking-wide text-slate-400">Modules</div>
                      <div className="mt-0.5 text-xs font-bold text-[#1D2B4F]">
                        {planPreview?.uses_category_defaults
                          ? `${(planPreview?.resolved_modules || []).length || 0}+ defaults`
                          : `${(planPreview?.resolved_modules || []).length || 0}`}
                      </div>
                    </div>
                    <div className="rounded-lg bg-white p-2">
                      <div className="text-[9px] font-bold uppercase tracking-wide text-slate-400">Status</div>
                      <div className="mt-0.5 text-xs font-bold text-[#1D2B4F]">
                        {planEditor.is_active ? 'Active' : 'Inactive'} · {planEditor.is_public ? 'Public' : 'Hidden'}
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            )}
          </div>
        )}
      </Modal>
    </div>
  );
}
