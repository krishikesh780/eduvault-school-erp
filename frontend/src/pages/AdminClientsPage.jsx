import React, { useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  Activity,
  AlertCircle,
  Blocks,
  Building2,
  CheckCircle2,
  Copy,
  CreditCard,
  ExternalLink,
  FileText,
  Globe,
  KeyRound,
  Loader2,
  Mail,
  Palette,
  Pencil,
  PenSquare,
  Plus,
  Power,
  RefreshCw,
  Search,
  ShieldCheck,
  Trash2,
  UserPlus,
  Users,
  Video,
  X,
  Sparkles,
  Settings2,
  Wand2,
} from 'lucide-react';
import { toast } from 'sonner';
import { apiFetch } from '../api/client';
import { catalogSnapshot, useCatalog } from '../lib/catalog';
import { useAuth } from '../context/AuthContext';
import WebsiteVideoManager from '../components/WebsiteVideoManager';
import AdminAiWebsiteBuilder from '../components/AdminAiWebsiteBuilder';
import { PRESET_THEME_HEX, resolveThemeHex } from '../lib/brandTheme';
import { SkeletonLine, SkeletonList } from '../components/ui/Loading';
import { siteHref, sitePrefix } from '../lib/siteRoutes';
import { siteCopy } from '../lib/siteCategoryCopy';
import { categoryModules, categoryRecommendedKeys } from '../lib/categoryModules';
import ThemeLivePreview from '../components/ThemeLivePreview';
import AdminFeaturesPage from './AdminFeaturesPage';
import ClientOverview from '../components/client-control/ClientOverview';
import ClientAccessPanel from '../components/client-control/ClientAccessPanel';
import ClientBillingPanel from '../components/client-control/ClientBillingPanel';
import ClientDocumentsPanel from '../components/client-control/ClientDocumentsPanel';
import ClientActivityPanel from '../components/client-control/ClientActivityPanel';
import ClientDomainPanel from '../components/ClientDomainPanel';

const BOARDS = ['CBSE', 'ICSE', 'IB', 'IB / Cambridge', 'Cambridge', 'State Board'];

/** Grouped permission checkboxes — wording comes from the client's category. */
function StaffPermissionPicker({ rows = [], value = [], onChange }) {
  const grouped = rows.reduce((acc, row) => {
    const group = row.group || 'General';
    acc[group] = acc[group] || [];
    acc[group].push(row);
    return acc;
  }, {});
  const toggle = (code) =>
    onChange(value.includes(code) ? value.filter((c) => c !== code) : [...value, code]);
  return (
    <div className="max-h-52 overflow-y-auto rounded-lg border border-orange-100 bg-orange-50/30 p-2 space-y-2">
      {rows.length === 0 ? (
        <p className="text-[10px] text-gray-500">No permissions available for this category.</p>
      ) : (
        Object.entries(grouped).map(([group, items]) => (
          <div key={group}>
            <div className="text-[9px] font-bold uppercase tracking-wide text-gray-400">{group}</div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-2 gap-y-0.5">
              {items.map((row) => (
                <label key={row.code} className="flex items-center gap-1.5 text-[11px] text-[#1D2B4F]">
                  <input type="checkbox" checked={value.includes(row.code)} onChange={() => toggle(row.code)} />
                  {row.label}
                </label>
              ))}
            </div>
          </div>
        ))
      )}
    </div>
  );
}
const EMPTY_NEW = {
  school_name: '',
  owner_name: '',
  email: '',
  password: '',
  phone: '',
  city: '',
  category: 'school',
  board: 'CBSE',
  slug: '',
  theme_key: '',
  publish: true,
  brand_name: '',
  tagline: '',
  address: '',
  classes_offered: '',
  school_hours: '',
  social_links: [],
};

// Legacy engine layouts (Theme 2/3/4) are skeletons, not portfolio designs.
const LEGACY_THEME_KEYS = ['emerald', 'crimson', 'royal', 'indigo'];
const isPortfolioDesign = (t) => !LEGACY_THEME_KEYS.includes(String(t?.key || '').toLowerCase());

// One business category per client — used by the list filter and module scoping.
const CATS = () =>
  catalogSnapshot().map((c) => ({ id: c.key, label: c.label, hint: c.short || '' }));
const rowCategory = (r) =>
  String(r?.category || r?.business_category || r?.website?.category || 'school').toLowerCase();
const rowCategoryLabel = (r) =>
  CATS().find((c) => c.id === rowCategory(r))?.label || rowCategory(r);

// Networks available in the add/remove social editor (icon-free, label driven).
const SOCIAL_NETWORKS = [
  { id: 'facebook', label: 'Facebook', ph: 'https://facebook.com/yourpage' },
  { id: 'instagram', label: 'Instagram', ph: 'https://instagram.com/yourpage' },
  { id: 'linkedin', label: 'LinkedIn', ph: 'https://linkedin.com/company/yourfirm' },
  { id: 'twitter', label: 'Twitter / X', ph: 'https://x.com/yourhandle' },
  { id: 'youtube', label: 'YouTube', ph: 'https://youtube.com/@yourchannel' },
  { id: 'whatsapp', label: 'WhatsApp', ph: 'https://wa.me/919811004401' },
  { id: 'threads', label: 'Threads', ph: 'https://threads.net/@yourhandle' },
  { id: 'telegram', label: 'Telegram', ph: 'https://t.me/yourchannel' },
];

// Per-category wording for the New Client form (no role/branch hardcoding).
const NEW_CATEGORY_LABELS = {
  school: {
    title: 'New Client School',
    subtitle: 'School, owner login and live website — one step.',
    name: 'School Name *',
    namePh: 'Delhi Public School',
    owner: 'Owner / Principal *',
    ownerPh: 'Dr. Meera Sharma',
    emailPh: 'owner@school.edu.in',
    classes: 'Classes Offered',
    classesPh: 'Playway to Class 8',
    hours: 'School Hours',
    hoursPh: 'Monday–Saturday, 9:00 AM – 4:00 PM',
    address: 'Campus Address',
    edu: true,
  },
  coaching: {
    title: 'New Client Institute',
    subtitle: 'Institute, owner login and live website — one step.',
    name: 'Institute Name *',
    namePh: 'Aakash Prime Academy',
    owner: 'Owner / Director *',
    ownerPh: 'Prof. Rajeev Menon',
    emailPh: 'owner@institute.edu.in',
    classes: 'Courses / Batches',
    classesPh: 'JEE · NEET · Foundation',
    hours: 'Batch Hours',
    hoursPh: 'Monday–Saturday, 7:00 AM – 9:00 PM',
    address: 'Centre Address',
    edu: true,
  },
  university: {
    title: 'New Client University',
    subtitle: 'University, owner login and live website — one step.',
    name: 'University Name *',
    namePh: 'Northfield University',
    owner: 'Owner / Registrar *',
    ownerPh: 'Prof. Meera Krishnan',
    emailPh: 'registrar@university.edu',
    classes: 'Programmes',
    classesPh: 'B.Tech · MBA · B.Sc',
    hours: 'Office Hours',
    hoursPh: 'Monday–Friday, 9:00 AM – 5:00 PM',
    address: 'Campus Address',
    edu: true,
  },
  digital_marketing: {
    title: 'New Client Agency',
    subtitle: 'Agency, owner login and live website — one step.',
    name: 'Agency Name *',
    namePh: 'Pixel & Pulse Media',
    owner: 'Owner / Founder *',
    ownerPh: 'Ishaan Kapoor',
    emailPh: 'founder@agency.com',
    classes: 'Services',
    classesPh: 'SEO · Paid Ads · Branding',
    hours: 'Working Hours',
    hoursPh: 'Monday–Friday, 10:00 AM – 7:00 PM',
    address: 'Office Address',
    edu: false,
  },
  real_estate: {
    title: 'New Client Agency',
    subtitle: 'Property firm, owner login and live website — one step.',
    name: 'Firm Name *',
    namePh: 'Skyline Realty Partners',
    owner: 'Owner / Partner *',
    ownerPh: 'Vikram Sethi',
    emailPh: 'partner@realty.com',
    classes: 'Services',
    classesPh: 'Residential · Commercial · Advisory',
    hours: 'Working Hours',
    hoursPh: 'Monday–Saturday, 10:00 AM – 7:00 PM',
    address: 'Office Address',
    edu: false,
  },
  pharmacy: {
    title: 'New Client Pharmacy',
    subtitle: 'Store, owner login and live website — one step.',
    name: 'Store Name *',
    namePh: 'Carewell Pharmacy',
    owner: 'Owner / Pharmacist *',
    ownerPh: 'Dr. Nisha Verma',
    emailPh: 'owner@pharmacy.com',
    classes: 'Services',
    classesPh: 'Refills · Home delivery · OTC',
    hours: 'Store Hours',
    hoursPh: 'Monday–Sunday, 8:00 AM – 10:00 PM',
    address: 'Store Address',
    edu: false,
  },
  pathology: {
    title: 'New Client Lab',
    subtitle: 'Diagnostic lab, owner login and live website — one step.',
    name: 'Lab Name *',
    namePh: 'AccuLab Diagnostics',
    owner: 'Owner / Lab Director *',
    ownerPh: 'Dr. Arjun Nair',
    emailPh: 'director@lab.com',
    classes: 'Tests / Packages',
    classesPh: 'CBC · Lipid · Full body',
    hours: 'Lab Hours',
    hoursPh: 'Monday–Saturday, 7:00 AM – 8:00 PM',
    address: 'Lab Address',
    edu: false,
  },
  tax: {
    title: 'New Client Firm',
    subtitle: 'Tax firm, owner login and live website — one step.',
    name: 'Firm Name *',
    namePh: 'Ledger & Co. CPA',
    owner: 'Owner / Managing Partner *',
    ownerPh: 'Sarah Whitfield, CPA',
    emailPh: 'partner@taxfirm.com',
    classes: 'Services',
    classesPh: 'US tax · ITR · Bookkeeping',
    hours: 'Working Hours',
    hoursPh: 'Monday–Friday, 9:00 AM – 6:00 PM',
    address: 'Office Address',
    edu: false,
  },
  gym: {
    title: 'New Client Gym',
    subtitle: 'Gym, owner login and live website — one step.',
    name: 'Gym Name *',
    namePh: 'Iron House Fitness',
    owner: 'Owner / Head Coach *',
    ownerPh: 'Karan Malhotra',
    emailPh: 'owner@gym.com',
    classes: 'Programmes',
    classesPh: 'Strength · HIIT · Personal training',
    hours: 'Gym Hours',
    hoursPh: 'Monday–Sunday, 5:00 AM – 11:00 PM',
    address: 'Studio Address',
    edu: false,
  },
  hospital: {
    title: 'New Client Hospital',
    subtitle: 'Hospital / clinic, owner login and live website — one step.',
    name: 'Hospital / Clinic Name *',
    namePh: 'Carepoint Multispeciality',
    owner: 'Owner / Medical Director *',
    ownerPh: 'Dr. Ritu Sharma',
    emailPh: 'director@hospital.com',
    classes: 'Departments',
    classesPh: 'Cardiology · Ortho · Paediatrics',
    hours: 'OPD Hours',
    hoursPh: 'Monday–Saturday, 8:00 AM – 8:00 PM',
    address: 'Hospital Address',
    edu: false,
  },
  it_consultancy: {
    title: 'New Client Firm',
    subtitle: 'Consultancy, owner login and live website — one step.',
    name: 'Firm Name *',
    namePh: 'Northstar Technology Consulting',
    owner: 'Owner / Managing Partner *',
    ownerPh: 'Ayesha Kapoor',
    emailPh: 'partner@firm.com',
    classes: 'Services',
    classesPh: 'Cloud · Data · Product engineering',
    hours: 'Business Hours',
    hoursPh: 'Monday–Friday, 10:00 AM – 7:00 PM',
    address: 'Office Address',
    edu: false,
  },
  factory: {
    title: 'New Client Factory',
    subtitle: 'Works, owner login and live website — one step.',
    name: 'Factory / Works Name *',
    namePh: 'Shree Balaji Transformers',
    owner: 'Owner / Works Director *',
    ownerPh: 'Balaji Sharma',
    emailPh: 'sales@works.com',
    classes: 'Catalogue',
    classesPh: 'Transformers · Panels · Fabrication',
    hours: 'Works Hours',
    hoursPh: 'Monday–Saturday, 9:00 AM – 6:00 PM',
    address: 'Factory Address',
    edu: false,
  },
  local_service: {
    title: 'New Client Studio',
    subtitle: 'Studio, owner login and live website — one step.',
    name: 'Studio / Business Name *',
    namePh: 'Roopkala Beauty Salon',
    owner: 'Owner / Manager *',
    ownerPh: 'Roopkala Verma',
    emailPh: 'hello@studio.com',
    classes: 'Services',
    classesPh: 'Hair · Bridal · Boutique',
    hours: 'Studio Hours',
    hoursPh: 'Tuesday–Sunday, 10:00 AM – 8:00 PM',
    address: 'Studio Address',
    edu: false,
  },
  pg: {
    title: 'New Client PG',
    subtitle: 'PG, owner login and live website — one step.',
    name: 'PG / Hostel Name *',
    namePh: 'Saket Girls PG',
    owner: 'Owner / Warden *',
    ownerPh: 'Savita Srivastava',
    emailPh: 'warden@pg.com',
    classes: 'Rooms',
    classesPh: 'Single · Double · Triple sharing',
    hours: 'Visit Hours',
    hoursPh: 'Sunday, 11:00 AM – 5:00 PM',
    address: 'PG Address',
    edu: false,
  },
  food: {
    title: 'New Client Kitchen',
    subtitle: 'Kitchen, owner login and live website — one step.',
    name: 'Kitchen / Brand Name *',
    namePh: 'Annapurna Home Tiffin',
    owner: 'Owner / Head Cook *',
    ownerPh: 'Meena Joshi',
    emailPh: 'kitchen@tiffin.com',
    classes: 'Meal plans',
    classesPh: 'Lunch · Dinner · Catering',
    hours: 'Delivery Hours',
    hoursPh: 'Lunch 11:30 AM · Dinner 8:00 PM',
    address: 'Kitchen Address',
    edu: false,
  },
  professional: {
    title: 'New Client Practice',
    subtitle: 'Practice, owner login and live website — one step.',
    name: 'Practice / Works Name *',
    namePh: 'Prime Construction & Glass Works',
    owner: 'Owner / Principal *',
    ownerPh: 'Arvind Mehta',
    emailPh: 'hello@practice.com',
    classes: 'Packages',
    classesPh: 'Site work · Glass · CCTV',
    hours: 'Desk Hours',
    hoursPh: 'Monday–Saturday, 10:00 AM – 7:00 PM',
    address: 'Office Address',
    edu: false,
  },
  local: {
    title: 'New Client Business',
    subtitle: 'Local business, owner login and live website — one step.',
    name: 'Business Name *',
    namePh: 'Sharma Hair Studio',
    owner: 'Owner / Manager *',
    ownerPh: 'Rohit Sharma',
    emailPh: 'owner@business.com',
    classes: 'Services',
    classesPh: 'Walk-in · Home visit · Packages',
    hours: 'Business Hours',
    hoursPh: 'Tuesday–Sunday, 10:00 AM – 8:00 PM',
    address: 'Business Address',
    edu: false,
  },
};

// 'https://WWW.School.edu.in/about' -> 'school.edu.in' (same rule as the backend).
function normalizeDomainInput(raw) {
  let value = String(raw || '').trim().toLowerCase();
  if (!value) return '';
  value = value.replace(/^https?:\/\//, '').split('/')[0].split('?')[0].split('#')[0];
  value = value.split(':')[0].replace(/\.$/, '');
  if (value.startsWith('www.')) value = value.slice(4);
  return value;
}

function StatusPill({ active }) {  return active ? (
    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-50 text-emerald-700 border border-emerald-200">
      <CheckCircle2 className="w-3 h-3" /> Active
    </span>
  ) : (
    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-rose-50 text-rose-700 border border-rose-200">
      <AlertCircle className="w-3 h-3" /> Suspended
    </span>
  );
}

// Debounced live preview so typing does not reload the iframe on every keystroke.
function DebouncedThemePreview({ src, title, height }) {
  const [delayed, setDelayed] = useState(src);
  useEffect(() => {
    const t = setTimeout(() => setDelayed(src), 450);
    return () => clearTimeout(t);
  }, [src]);
  return <ThemeLivePreview src={delayed} title={title} height={height} />;
}

/**
 * Compact "this client asked for #37, #3, #10" strip for the Website pane.
 *
 * The full workflow lives in /admin/website-requests; here it is only the
 * context an operator needs while looking at one client's site, plus a shortcut
 * to apply an approved design without leaving the pane.
 */
function RequestBanner({ row, onApply }) {
  const [request, setRequest] = useState(null);

  useEffect(() => {
    let alive = true;
    setRequest(null);
    if (!row?.id) return undefined;
    apiFetch('/website/admin/requests?per_page=1&school_id=' + encodeURIComponent(row.id))
      .then((res) => {
        if (!alive) return;
        const first = (res?.items || [])[0] || null;
        setRequest(first && first.is_open ? first : null);
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [row?.id]);

  if (!request) return null;
  const chosen = request.admin_theme_key || request.designs?.[0]?.key || '';
  return (
    <div className="rounded-xl border border-indigo-200 bg-indigo-50/60 px-3 py-2">
      <div className="flex flex-wrap items-center gap-1.5">
        <span className="rounded-full bg-indigo-600 px-1.5 py-0.5 text-[9px] font-black uppercase text-white">
          Design request #{request.id}
        </span>
        <span className="text-[11px] font-bold text-indigo-900">
          {(request.designs || []).map((d) => `#${d.theme_no || '—'}`).join(' · ') || 'no design recorded'}
        </span>
        <a
          href="/admin/website-requests"
          className="ml-auto inline-flex items-center gap-1 rounded-lg bg-indigo-600 px-2 py-1 text-[10px] font-bold text-white hover:bg-indigo-700"
        >
          Open queue <ExternalLink className="w-3 h-3" />
        </a>
      </div>
      <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
        {(request.designs || []).map((d) => (
          <button
            key={`${d.rank}-${d.key}`}
            type="button"
            onClick={() => onApply?.(d.key)}
            disabled={!d.is_active}
            className={`inline-flex items-center gap-1 rounded-lg border px-2 py-1 text-[10px] font-bold disabled:opacity-40 ${
              d.key === chosen
                ? 'border-indigo-500 bg-white text-indigo-800'
                : 'border-indigo-200 bg-white/70 text-indigo-700 hover:bg-white'
            }`}
          >
            Apply #{d.theme_no || '—'}
            <span className="font-black uppercase text-indigo-400">{['1st', '2nd', '3rd'][d.rank - 1]}</span>
          </button>
        ))}
        {request.note && (
          <span className="truncate text-[10px] text-indigo-800/80">“{request.note}”</span>
        )}
      </div>
    </div>
  );
}

export default function AdminClientsPage() {
  const { school } = useAuth();
  useCatalog();
  const [params, setParams] = useSearchParams();
  const [tab, setTab] = useState(params.get('tab') === 'modules' ? 'modules' : 'clients');

  const [rows, setRows] = useState([]);
  const [modules, setModules] = useState([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState('');
  const [approvalBusy, setApprovalBusy] = useState(null);
  const [rejectFor, setRejectFor] = useState(null);
  const [rejectNote, setRejectNote] = useState('');
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const [categoryFilter, setCategoryFilter] = useState('all');
  const [selectedId, setSelectedId] = useState(null);
  // Bulk permanent delete: ticked client ids on the left list.
  const [pickedIds, setPickedIds] = useState(() => new Set());
  const [bulkConfirm, setBulkConfirm] = useState(null); // { ids: number[], names: string[] }
  const [bulkTyped, setBulkTyped] = useState('');
  const [bulkBusy, setBulkBusy] = useState(false);
  const [pane, setPane] = useState('profile');
  const [siteMode, setSiteMode] = useState('ai');

  const [profile, setProfile] = useState({});
  const [site, setSite] = useState({});
  const [dnsCheck, setDnsCheck] = useState(null);
  const [dnsInfo, setDnsInfo] = useState(null);
  const [featDraft, setFeatDraft] = useState([]);
  const [applyAllClients, setApplyAllClients] = useState(false);
  const [featAllKeys, setFeatAllKeys] = useState([]);

  const [newOpen, setNewOpen] = useState(false);
  const [newForm, setNewForm] = useState(EMPTY_NEW);
  const [newAllThemes, setNewAllThemes] = useState(false);
  const [credentials, setCredentials] = useState(null);

  const [userForm, setUserForm] = useState(null);
  const [editUser, setEditUser] = useState(null);
  // Category-driven role/permission catalog for the selected client.
  const [staffMeta, setStaffMeta] = useState(null);
  const [themes, setThemes] = useState([]);
  const [showInactiveThemes, setShowInactiveThemes] = useState(false);
  // '' = the client's own business category, 'all' = every portfolio design.
  const [themeScope, setThemeScope] = useState('');
  // Design Portfolio picker: category chosen in the dropdown (themes + preview
  // switch instantly, before saving).
  const [portfolioCat, setPortfolioCat] = useState('');
  // Short-lived token so draft (unpublished) clients can preview every design.
  const [previewToken, setPreviewToken] = useState('');
  const [creds, setCreds] = useState({ email: '', password: '', principal_name: '' });
  const [hosting, setHosting] = useState({ root_domain: 'selectionaim.com', scheme: 'https' });

  const isAdmin = school?.role === 'super_admin';

  useEffect(() => {
    if (!isAdmin) return;
    apiFetch('/public/hosting-settings').then(setHosting).catch(() => {});
    apiFetch('/website/admin/themes')
      .then((res) => {
        const list = Array.isArray(res?.themes) ? res.themes : [];
        setThemes(list.sort((a, b) => (a.sort_order || 0) - (b.sort_order || 0)));
      })
      .catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isAdmin]);

  function slugify(value) {
    return String(value || '')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 40);
  }

  async function load(keepSelection = true) {
    setLoading(true);
    try {
      const [sites, access, feats] = await Promise.all([
        apiFetch('/website/admin/all'),
        apiFetch('/website/admin/clients-access').catch(() => null),
        apiFetch('/features/admin/overview').catch(() => null),
      ]);
      const accessById = new Map((access?.clients || []).map((c) => [c.school.id, c]));
      const featById = new Map((feats?.schools || []).map((s) => [s.id, s]));
      const mods = (feats?.modules || []).filter((m) => m.is_active !== false);
      setModules(mods);

      const merged = (sites?.items || []).map(({ school: s, website }) => {
        const ac = accessById.get(s.id);
        const f = featById.get(s.id);
        return {
          ...s,
          is_active: ac?.school?.is_active ?? s.is_active ?? true,
          status: s.status || ac?.school?.status || 'active',
          review_note: s.review_note || ac?.school?.review_note || '',
          created_at: s.created_at || ac?.school?.created_at || null,
          affiliation_no: ac?.school?.affiliation_no ?? s.affiliation_no ?? '',
          school_code: ac?.school?.school_code ?? s.school_code ?? '',
          website: website || {},
          users: ac?.users || [],
          user_count: ac?.user_count ?? 0,
          enabled_keys:
            f?.enabled_keys || mods.filter((m) => m.default_enabled).map((m) => m.module_key),
        };
      });
      setRows(merged);
      setSelectedId((prev) => {
        if (keepSelection && prev && merged.some((r) => r.id === prev)) return prev;
        return merged[0]?.id ?? null;
      });
    } catch (err) {
      toast.error(err.message || 'Could not load clients');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    if (isAdmin) load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isAdmin]);

  const selected = useMemo(() => rows.find((r) => r.id === selectedId) || null, [rows, selectedId]);

  // Staff role/permission vocabulary follows the client's business category.
  useEffect(() => {
    if (!isAdmin) return;
    if (!selected?.id || pane !== 'users') return;
    let alive = true;
    apiFetch(`/admin/school-staff?school_id=${selected.id}`)
      .then((res) => {
        if (alive) setStaffMeta(res || null);
      })
      .catch(() => {
        if (alive) setStaffMeta(null);
      });
    return () => {
      alive = false;
    };
  }, [isAdmin, selected?.id, pane]);

  const staffRoleOptions = useMemo(() => {
    const defs = staffMeta?.role_defs || [];
    const presets = staffMeta?.presets || {};
    const tierByKey = Object.fromEntries(
      (staffMeta?.minimum_roles || []).map((r) => [r.key, 'essential']),
    );
    const presetRows = defs.map((d) => ({
      value: `preset:${d.key}`,
      label: d.label,
      codes: presets[d.key] || d.permissions || [],
      roleId: null,
      roleKey: d.key,
      tier: d.tier || tierByKey[d.key] || 'extra',
    }));
    // Minimum roles first: the four job cards a client sees by default.
    const order = (row) => (row.tier === 'essential' ? 0 : 1);
    presetRows.sort((a, b) => order(a) - order(b));
    const custom = (staffMeta?.roles || [])
      .filter((r) => !r.is_system)
      .map((r) => ({
        value: `role:${r.id}`,
        label: `${r.name} (custom)`,
        codes: r.permissions || [],
        roleId: r.id,
        roleKey: '',
        tier: 'custom',
      }));
    return [...presetRows, ...custom];
  }, [staffMeta]);

  const staffRoleGroups = useMemo(() => {
    const essential = staffRoleOptions.filter((o) => o.tier === 'essential');
    const rest = staffRoleOptions.filter((o) => o.tier !== 'essential');
    return [
      { label: 'Minimum roles', options: essential },
      { label: 'More roles', options: rest },
    ].filter((g) => g.options.length);
  }, [staffRoleOptions]);

  // Deep links from the Website Requests queue:
  // /admin/clients?client=12&pane=website opens that client on the right pane.
  useEffect(() => {
    const cid = Number(params.get('client'));
    const wantPane = params.get('pane');
    if (!cid || !rows.length || !rows.some((r) => r.id === cid)) return;
    setSelectedId(cid);
    if (wantPane) setPane(wantPane);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rows, params]);

  // Category chip = show only that category's clients (and select the first one).
  useEffect(() => {
    if (categoryFilter === 'all') return;
    const inFilter = rows.filter((r) => rowCategory(r) === categoryFilter);
    if (!inFilter.length) return;
    if (selected && rowCategory(selected) === categoryFilter) return;
    setSelectedId(inFilter[0].id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [categoryFilter, rows]);

  // Client's own business category → only that category's themes are offered in
  // Advanced, with the theme chosen at client creation already applied.
  const clientCategory = rowCategory(selected);
  // Sidebar modules are category-scoped: a gym never sees "Admissions / Notices".
  const clientModules = useMemo(
    () => categoryModules(clientCategory, modules),
    [clientCategory, modules]
  );
  const themeCategory = themeScope === 'all' ? 'all' : themeScope || clientCategory;
  const clientThemes = useMemo(() => {
    if (!themes.length) return themes;
    if (themeCategory === 'all') {
      return themes.filter((t) => isPortfolioDesign(t) || t.key === site.theme_color);
    }
    const scoped = themes.filter(
      (t) => String(t.category || 'school') === themeCategory && (isPortfolioDesign(t) || t.key === site.theme_color)
    );
    const list = scoped;
    // Keep the already-applied theme visible even if it lives in another category.
    const current = themes.find((t) => t.key === site.theme_color);
    return current && !list.some((t) => t.key === current.key) ? [...list, current] : list;
  }, [themes, themeCategory, site.theme_color]);
  const clientCategoryLabel =
    CATS().find((c) => c.id === clientCategory)?.label || clientCategory;
  const themeCategoryLabel =
    themeCategory === 'all'
      ? 'All categories'
      : CATS().find((c) => c.id === themeCategory)?.label || clientCategory;
  // Preview URL for any design: always the client's own data, never the landing page.
  const themePreviewBase = site.slug
    ? siteHref(selected?.category || selected?.business_category || clientCategory, site.slug)
    : '';
  const themePreviewUrl = (key) => {
    if (!themePreviewBase) return `/theme-preview/${encodeURIComponent(key)}`;
    const q = new URLSearchParams({ preview_theme: key, own: '1' });
    if (previewToken) q.set('preview_token', previewToken);
    return `${themePreviewBase}?${q.toString()}`;
  };
  // Design Portfolio picker: every shipped design, grouped by business category.
  const portfolioThemeGroups = useMemo(() => {
    const order = CATS().map((c) => c.id);
    const applied = site.portfolio_theme || site.theme_color;
    const groups = new Map();
    for (const t of themes) {
      if (!isPortfolioDesign(t) && t.key !== applied) continue;
      const cat = String(t.category || 'school');
      if (!groups.has(cat)) groups.set(cat, []);
      groups.get(cat).push(t);
    }
    return [...groups.entries()]
      .sort((a, b) => order.indexOf(a[0]) - order.indexOf(b[0]))
      .map(([key, list]) => ({
        key,
        label: CATS().find((c) => c.id === key)?.label || key,
        themes: list,
      }));
  }, [themes, site.portfolio_theme, site.theme_color]);

  // Category currently driving the Design Portfolio picker. Defaults to the
  // category of the design already chosen for this client.
  const portfolioActiveCat =
    portfolioCat ||
    String(
      themes.find((t) => t.key === (site.portfolio_theme || site.theme_color))?.category || clientCategory || 'school'
    );
  const portfolioThemes = useMemo(() => {
    const group = portfolioThemeGroups.find((g) => g.key === portfolioActiveCat);
    return group ? group.themes : [];
  }, [portfolioThemeGroups, portfolioActiveCat]);
  const portfolioPreviewKey = site.portfolio_theme || site.theme_color;
  const pickPortfolioCategory = (cat) => {
    setPortfolioCat(cat);
    const first = portfolioThemeGroups.find((g) => g.key === cat)?.themes?.[0];
    // Selecting a category switches the design + preview immediately — Save
    // only persists it to the landing page portfolio.
    if (first) setSite((s) => ({ ...s, portfolio_theme: first.key }));
  };
  const pickPortfolioTheme = (key) => {
    const row = themes.find((t) => t.key === key);
    if (row && row.category) setPortfolioCat(String(row.category));
    setSite((s) => ({ ...s, portfolio_theme: key }));
  };
  const profileCopy = siteCopy(profile.category || clientCategory);

  useEffect(() => {
    if (!selected) return;
    setProfile({
      school_name: selected.school_name || '',
      principal_name: selected.principal_name || '',
      email: selected.email || '',
      phone: selected.phone || '',
      city: selected.city || '',
      board:
        selected.board ||
        (['school', 'coaching', 'university'].includes(
          String(selected.category || selected.business_category || 'school').toLowerCase()
        )
          ? 'CBSE'
          : ''),
      affiliation_no: selected.affiliation_no || '',
      school_code: selected.school_code || '',
      category: selected.category || selected.business_category || 'school',
      social_links: Object.entries(selected.website?.social || {})
        .filter(([, url]) => String(url || '').trim())
        .map(([network, url]) => ({ network, url })),
    });
    const w = selected.website || {};
    setSite({
      is_published: !!w.is_published,
      slug: w.slug || '',
      custom_domain: w.custom_domain || w.requested_domain || '',
      domain_status: (w.custom_domain ? w.domain_status : 'none') || 'none',
      theme_color: w.theme_color || w.requested_theme || 'royal',
      dns_record_type: w.dns_record_type || 'CNAME',
      dns_host: w.dns_host || 'www',
      dns_target: w.dns_target || w.dns_instructions?.target || '',
      dns_verified_at: w.dns_verified_at || null,
      gallery_photo_limit: Number(w.gallery_photo_limit) || 50,
      gallery_video_limit: Number(w.gallery_video_limit) || 50,
      portfolio_visible: !!w.portfolio_visible,
      portfolio_theme: w.portfolio_theme || w.theme_color || 'royal',
    });
    setDnsCheck(w.dns_last_check && w.dns_last_check.checked_at ? w.dns_last_check : null);
    setDnsInfo(w.dns_instructions || null);
    // Only this category's modules are meaningful for the client's sidebar.
    setFeatDraft([...(selected.enabled_keys || [])]);
    setApplyAllClients(false);
    setFeatAllKeys([]);
    setCreds({ email: selected.email || '', password: '', principal_name: selected.principal_name || '' });
    setThemeScope('');
    setSiteMode(selected.website?.is_published ? 'pages' : 'ai');
    // Only reset the editor when a DIFFERENT client is selected — not on every
    // in-place patch (applying a theme must keep the Advanced pane open).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedId]);

  // Keep the Advanced theme strip in sync when the backend realigns the theme
  // (e.g. after a category change) without resetting the open pane.
  useEffect(() => {
    const w = selected?.website || {};
    if (!w.theme_color) return;
    setSite((s) => (s.theme_color === w.theme_color ? s : { ...s, theme_color: w.theme_color }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selected?.website?.theme_color]);

  // Draft clients are not public yet — a short-lived token lets every design
  // preview open inside Client Control without exposing the site.
  useEffect(() => {
    setPreviewToken('');
    if (!selected?.id) return undefined;
    let alive = true;
    apiFetch(`/website/admin/clients/${selected.id}/ai-builder/preview-token`)
      .then((res) => {
        if (alive) setPreviewToken(res?.token || '');
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [selected?.id]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return rows.filter((r) => {
      if (categoryFilter !== 'all' && rowCategory(r) !== categoryFilter) return false;
      if (statusFilter === 'active' && (r.status || 'active') !== 'active') return false;
      if (statusFilter === 'suspended' && (r.status || 'active') === 'active') return false;
      if (!q) return true;
      return (
        (r.school_name || '').toLowerCase().includes(q) ||
        (r.email || '').toLowerCase().includes(q) ||
        (r.city || '').toLowerCase().includes(q) ||
        (r.website?.slug || '').toLowerCase().includes(q)
      );
    });
  }, [rows, search, statusFilter, categoryFilter]);

  // "Select all" means the rows the operator can currently see. Deleting a
  // client hidden by a filter is exactly the accident this prevents.
  const visibleIds = useMemo(() => filtered.map((r) => r.id), [filtered]);
  const pickedVisible = useMemo(
    () => visibleIds.filter((id) => pickedIds.has(id)),
    [visibleIds, pickedIds],
  );
  const allVisiblePicked = visibleIds.length > 0 && pickedVisible.length === visibleIds.length;

  function togglePick(id) {
    setPickedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  function togglePickAll() {
    setPickedIds((prev) => {
      const next = new Set(prev);
      if (allVisiblePicked) visibleIds.forEach((id) => next.delete(id));
      else visibleIds.forEach((id) => next.add(id));
      return next;
    });
  }

  // Category chips: only categories that actually have clients, with counts.
  const categoryCounts = useMemo(() => {
    const counts = {};
    rows.forEach((r) => {
      const key = rowCategory(r);
      counts[key] = (counts[key] || 0) + 1;
    });
    return counts;
  }, [rows]);
  const categoryOptions = useMemo(
    () => CATS().filter((c) => categoryCounts[c.id]).concat(
      Object.keys(categoryCounts)
        .filter((id) => !CATS().some((c) => c.id === id))
        .map((id) => ({ id, label: id }))
    ),
    [categoryCounts]
  );

  const kpi = useMemo(
    () => ({
      clients: rows.length,
      active: rows.filter((r) => r.is_active && (r.status || 'active') === 'active').length,
      live: rows.filter((r) => r.website?.is_published).length,
      users: rows.reduce((acc, r) => acc + (r.user_count || 0), 0),
    }),
    [rows]
  );

  const pendingRows = useMemo(() => rows.filter((r) => (r.status || 'active') !== 'active'), [rows]);

  async function setApproval(row, action, note = '') {
    setApprovalBusy(row.id);
    try {
      const res = await apiFetch(`/features/admin/schools/${row.id}/approval`, {
        method: 'PUT',
        body: JSON.stringify({ action, note }),
      });
      toast.success(res?.message || 'Approval updated');
      setRejectFor(null);
      setRejectNote('');
      await load();
    } catch (err) {
      toast.error(err.message || 'Could not update approval');
    } finally {
      setApprovalBusy(null);
    }
  }

  function changeTab(id) {
    setTab(id);
    const next = new URLSearchParams(params);
    next.set('tab', id);
    setParams(next, { replace: true });
  }

  function patchSelected(patch) {
    setRows((prev) => prev.map((r) => (r.id === selectedId ? { ...r, ...patch } : r)));
  }

  async function saveProfile() {
    if (!selected) return;
    setBusy('profile');
    try {
      const res = await apiFetch(`/website/admin/clients/${selected.id}/profile`, {
        method: 'PUT',
        body: JSON.stringify(profile),
      });
      toast.success(res.message || 'Profile updated');
      await load();
    } catch (err) {
      toast.error(err.message || 'Update failed');
    } finally {
      setBusy('');
    }
  }

  async function toggleStatus() {
    if (!selected) return;
    setBusy('status');
    try {
      const res = await apiFetch(`/website/admin/clients/${selected.id}/status`, {
        method: 'PUT',
        body: JSON.stringify({ is_active: !selected.is_active }),
      });
      patchSelected({ is_active: !!res.is_active });
      toast.success(res.is_active ? 'Client activated' : 'Client suspended');
    } catch (err) {
      toast.error(err.message || 'Status update failed');
    } finally {
      setBusy('');
    }
  }

  async function deleteClient() {
    if (!selected) return;
    // One confirmation path for both single and bulk: the modal is the only way
    // a tenant is ever removed, so the copy and the guard cannot drift apart.
    askBulkDelete([selected.id]);
  }

  // Ask before a permanent wipe: show what will go and require the word DELETE.
  function askBulkDelete(ids) {
    const list = ids?.length ? ids : [...pickedIds];
    if (!list.length) return;
    const names = list
      .map((id) => rows.find((r) => r.id === id)?.school_name || `Client #${id}`)
      .slice(0, 12);
    setBulkTyped('');
    setBulkConfirm({ ids: list, names });
  }

  async function runBulkDelete() {
    if (!bulkConfirm) return;
    if (bulkTyped.trim().toUpperCase() !== 'DELETE') {
      toast.error('Type DELETE to confirm.');
      return;
    }
    setBulkBusy(true);
    try {
      const res = await apiFetch('/website/admin/clients/bulk-delete', {
        method: 'POST',
        body: JSON.stringify({ school_ids: bulkConfirm.ids }),
      });
      const done = res?.deleted?.length || 0;
      const skipped = res?.skipped || [];
      if (done) toast.success(`${done} client${done === 1 ? '' : 's'} permanently deleted.`);
      if (skipped.length) {
        toast.warning(
          `${skipped.length} skipped — ${skipped
            .map((s) => (String(s.reason).startsWith('protected') ? 'protected' : s.reason))
            .slice(0, 3)
            .join(', ')}`
        );
      }
      if (bulkConfirm.ids.includes(selectedId)) setSelectedId(null);
      setPickedIds(new Set());
      setBulkConfirm(null);
      setBulkTyped('');
      await load(false);
    } catch (err) {
      toast.error(err.message || 'Delete failed');
    } finally {
      setBulkBusy(false);
    }
  }

  async function resetOwnerPassword() {
    if (!selected) return;
    setBusy('password');
    try {
      const res = await apiFetch(`/website/admin/clients/${selected.id}/reset-password`, {
        method: 'POST',
        body: JSON.stringify({}),
      });
      setCredentials({ title: 'Owner password reset', ...res });
    } catch (err) {
      toast.error(err.message || 'Reset failed');
    } finally {
      setBusy('');
    }
  }

  async function saveSite() {
    if (!selected) return;
    setBusy('site');
    try {
      const res = await apiFetch(`/website/admin/clients/${selected.id}/website`, {
        method: 'PUT',
        body: JSON.stringify({
          is_published: site.is_published,
          slug: site.slug,
          custom_domain: site.custom_domain,
          domain_status: site.domain_status,
          theme_color: site.theme_color,
          gallery_photo_limit: Number(site.gallery_photo_limit) || 50,
          gallery_video_limit: Number(site.gallery_video_limit) || 50,
        }),
      });
      patchSelected({ website: { ...(selected.website || {}), ...res } });
      toast.success(res.message || 'Website updated');
    } catch (err) {
      toast.error(err.message || 'Website update failed');
    } finally {
      setBusy('');
    }
  }

  async function applyTheme(themeKey) {
    if (!selected) return;
    setBusy('theme');
    try {
      const res = await apiFetch(`/website/admin/clients/${selected.id}/website`, {
        method: 'PUT',
        body: JSON.stringify({ theme_color: themeKey }),
      });
      const appliedCategory = String(res.theme_category || '').toLowerCase();
      const crossedIndustry = Boolean(appliedCategory) && appliedCategory !== clientCategory;
      setSite((s) => ({
        ...s,
        theme_color: res.theme_color,
        theme_label: res.theme_label,
        theme_swatch: res.theme_swatch,
        theme_accent: res.theme_accent,
        portfolio_theme: res.portfolio_theme || s.portfolio_theme,
        // Cross-industry designs drop the old uploads so the new stock set shows.
        theme_images: crossedIndustry ? {} : s.theme_images,
      }));
      patchSelected({
        website: {
          ...(selected.website || {}),
          theme_color: res.theme_color,
          theme_key: res.theme_key,
          theme_label: res.theme_label,
          theme_layout: res.theme_layout,
          theme_swatch: res.theme_swatch,
          theme_accent: res.theme_accent,
          requested_theme: res.theme_color,
          portfolio_theme: res.portfolio_theme || (selected.website || {}).portfolio_theme,
          theme_images: crossedIndustry ? {} : (selected.website || {}).theme_images,
        },
      });
      toast.success(
        crossedIndustry
          ? `Theme applied live: ${res.theme_label || themeKey} (${appliedCategory} imagery loaded)`
          : `Theme applied live: ${res.theme_label || themeKey}`
      );
    } catch (err) {
      toast.error(err.message || 'Could not apply theme');
    } finally {
      setBusy('');
    }
  }

  async function savePortfolio() {
    if (!selected) return;
    setBusy('portfolio');
    try {
      const res = await apiFetch(`/website/admin/clients/${selected.id}/portfolio`, {
        method: 'PUT',
        body: JSON.stringify({
          visible: !!site.portfolio_visible,
          theme_key: site.portfolio_theme || site.theme_color || 'royal',
        }),
      });
      setSite((s) => ({
        ...s,
        portfolio_visible: res.portfolio_visible,
        portfolio_theme: res.portfolio_theme,
        slug: s.slug || res.slug,
      }));
      patchSelected({
        website: {
          ...(selected.website || {}),
          slug: (selected.website || {}).slug || res.slug,
          portfolio_visible: res.portfolio_visible,
          portfolio_theme: res.portfolio_theme,
        },
      });
      toast.success(
        res.portfolio_visible
          ? 'Client live in Design Portfolio'
          : 'Client hidden from Design Portfolio'
      );
    } catch (err) {
      toast.error(err.message || 'Could not update Design Portfolio');
    } finally {
      setBusy('');
    }
  }

  async function saveGalleryLimits() {
    if (!selected) return;
    setBusy('limits');
    try {
      const res = await apiFetch(`/website/admin/clients/${selected.id}/website`, {
        method: 'PUT',
        body: JSON.stringify({
          gallery_photo_limit: Number(site.gallery_photo_limit) || 50,
          gallery_video_limit: Number(site.gallery_video_limit) || 50,
        }),
      });
      setSite((s) => ({
        ...s,
        gallery_photo_limit: res.gallery_photo_limit,
        gallery_video_limit: res.gallery_video_limit,
      }));
      patchSelected({
        website: {
          ...(selected.website || {}),
          gallery_photo_limit: res.gallery_photo_limit,
          gallery_video_limit: res.gallery_video_limit,
        },
      });
      toast.success(`Gallery limits saved · ${res.gallery_photo_limit} photos / ${res.gallery_video_limit} videos`);
    } catch (err) {
      toast.error(err.message || 'Could not save gallery limits');
    } finally {
      setBusy('');
    }
  }

  async function saveCredentials() {
    if (!selected) return;
    setBusy('creds');
    try {
      const res = await apiFetch(`/website/admin/clients/${selected.id}/credentials`, {
        method: 'POST',
        body: JSON.stringify({
          email: creds.email || undefined,
          password: creds.password || undefined,
          principal_name: creds.principal_name || undefined,
        }),
      });
      setProfile((p) => ({ ...p, email: res.login_email }));
      patchSelected({ email: res.login_email });
      setCreds((c) => ({ ...c, password: '' }));
      setCredentials({ title: 'Login credentials updated', ...res });
    } catch (err) {
      toast.error(err.message || 'Could not update credentials');
    } finally {
      setBusy('');
    }
  }

  async function removeDomain() {
    if (!selected) return;
    setBusy('dns');
    try {
      const res = await apiFetch(`/website/admin/clients/${selected.id}/dns`, {
        method: 'PUT',
        body: JSON.stringify({ custom_domain: '' }),
      });
      setSite((s) => ({ ...s, custom_domain: '', domain_status: 'none' }));
      setDnsCheck(null);
      if (res.dns) setDnsInfo(res.dns);
      patchSelected({
        website: { ...(selected.website || {}), ...res, dns_last_check: {} },
      });
      toast.success('Custom domain removed');
    } catch (err) {
      toast.error(err.message || 'Could not remove domain');
    } finally {
      setBusy('');
    }
  }

  async function syncAllMappings() {
    setBusy('sync');
    try {
      const res = await apiFetch('/website/admin/domain-mappings/reconcile', {
        method: 'POST',
        body: JSON.stringify({}),
      });
      toast.success(`Hosting synced — ${res.active}/${res.checked} domains active`);
      await load(false);
      if (res.hosting?.enabled === false && res.hosting?.problem) toast.info(res.hosting.problem);
    } catch (err) {
      toast.error(err.message || 'Could not sync domain mappings');
    } finally {
      setBusy('');
    }
  }

  async function saveDns() {    if (!selected) return;
    setBusy('dns');
    try {
      const res = await apiFetch(`/website/admin/clients/${selected.id}/dns`, {
        method: 'PUT',
        body: JSON.stringify({
          custom_domain: normalizeDomainInput(site.custom_domain),
        }),
      });
      setSite((s) => ({ ...s, custom_domain: res.custom_domain, domain_status: res.domain_status }));
      if (res.dns) setDnsInfo(res.dns);
      patchSelected({
        website: {
          ...(selected.website || {}),
          ...res,
          dns_last_check: res.custom_domain ? selected.website?.dns_last_check || {} : {},
        },
      });
      toast.success(res.message || 'DNS configuration saved');
    } catch (err) {
      toast.error(err.message || 'Could not save DNS');
    } finally {
      setBusy('');
    }
  }

  async function verifyDns() {
    if (!selected) return;
    if (!site.custom_domain) {
      toast.error('Add a custom domain first');
      return;
    }
    setBusy('verify');
    try {
      // Re-check always verifies what is in the box — save the typed domain first
      // when it differs from what the server last stored.
      const typed = normalizeDomainInput(site.custom_domain);
      const stored = normalizeDomainInput(selected.website?.custom_domain || '');
      if (typed && typed !== stored) {
        const saved = await apiFetch(`/website/admin/clients/${selected.id}/dns`, {
          method: 'PUT',
          body: JSON.stringify({ custom_domain: typed }),
        });
        if (saved.dns) setDnsInfo(saved.dns);
        setSite((s) => ({ ...s, custom_domain: saved.custom_domain, domain_status: saved.domain_status }));
      }
      const res = await apiFetch(`/website/admin/clients/${selected.id}/dns/verify`, {
        method: 'POST',
        body: JSON.stringify({}),
      });
      setDnsCheck(res);
      if (res.dns) setDnsInfo(res.dns);
      setSite((s) => ({ ...s, domain_status: res.domain_status, dns_verified_at: res.ok ? res.checked_at : null }));
      patchSelected({
        website: {
          ...(selected.website || {}),
          domain_status: res.domain_status,
          dns_last_check: res,
          dns_verified_at: res.ok ? res.checked_at : null,
        },
      });
      if (res.ok) toast.success(res.message);
      else toast.error(res.message);
    } catch (err) {
      toast.error(err.message || 'DNS check failed');
    } finally {
      setBusy('');
    }
  }

  // Write the platform's records straight into the client's registrar (Hostinger).
  async function autoApplyDns() {
    if (!selected) return;
    if (!normalizeDomainInput(site.custom_domain)) {
      toast.error('Add a custom domain first');
      return;
    }
    setBusy('autoapply');
    try {
      const typed = normalizeDomainInput(site.custom_domain);
      const stored = normalizeDomainInput(selected.website?.custom_domain || '');
      if (typed && typed !== stored) {
        const saved = await apiFetch(`/website/admin/clients/${selected.id}/dns`, {
          method: 'PUT',
          body: JSON.stringify({ custom_domain: typed }),
        });
        if (saved.dns) setDnsInfo(saved.dns);
        setSite((s) => ({ ...s, custom_domain: saved.custom_domain, domain_status: saved.domain_status }));
      }
      const res = await apiFetch(`/website/admin/clients/${selected.id}/dns/auto-apply`, {
        method: 'POST',
        body: JSON.stringify({}),
      });
      if (res.dns) setDnsInfo(res.dns);
      if (res.mapping) setDnsCheck((c) => ({ ...(c || {}), mapping: res.mapping }));
      if (res.ok) {
        const replaced = res.removed?.length || 0;
        toast.success(
          `DNS configured at ${res.registrar || 'registrar'} — ${res.applied?.length || 0} record(s) written` +
            (replaced ? `, ${replaced} conflicting record(s) replaced` : ''),
        );
        await load(false);
        await verifyDns();
      } else {
        toast.info(res.message || 'Could not configure DNS automatically');
      }
    } catch (err) {
      toast.error(err.message || 'Could not configure DNS');
    } finally {
      setBusy('');
    }
  }

  async function saveFeatures() {    if (!selected) return;
    setBusy('features');
    // Never ship another category's modules (school Admissions on a gym, etc.).
    const scopedKeys = featDraft.filter((k) => clientModules.some((m) => m.module_key === k));
    try {
      const res = await apiFetch(`/features/admin/schools/${selected.id}`, {
        method: 'PUT',
        body: JSON.stringify({ enabled_keys: scopedKeys }),
      });
      patchSelected({ enabled_keys: [...scopedKeys] });

      if (applyAllClients) {
        const bulk = await apiFetch('/features/admin/schools-apply-all', {
          method: 'POST',
          body: JSON.stringify({
            enabled_keys: scopedKeys,
            category: clientCategory,
            scope_keys: clientModules.map((m) => m.module_key),
          }),
        });
        toast.success(bulk.message || 'Applied to all clients');
        setApplyAllClients(false);
        setFeatAllKeys([]);
        await load();
        return;
      }

      // Per-feature "All clients" ticks: push only those modules to every client.
      const bulkKeys = featAllKeys.filter((k) => clientModules.some((m) => m.module_key === k));
      if (bulkKeys.length) {
        const sameCategoryIds = rows.filter((r) => rowCategory(r) === clientCategory).map((r) => r.id);
        for (const key of bulkKeys) {
          const mod = clientModules.find((m) => m.module_key === key) || modules.find((m) => m.module_key === key);
          if (!mod) continue;
          await apiFetch(`/features/admin/modules/${mod.id}/assign`, {
            method: 'POST',
            body: JSON.stringify({
              scope: 'selected',
              school_ids: sameCategoryIds,
              enabled: scopedKeys.includes(key),
              set_default: false,
            }),
          });
        }
        toast.success(
          `${bulkKeys.length} feature(s) applied to all ${clientCategoryLabel} clients`
        );
        setFeatAllKeys([]);
        await load();
        return;
      }

      toast.success(res.message || 'Modules updated');
    } catch (err) {
      toast.error(err.message || 'Module update failed');
    } finally {
      setBusy('');
    }
  }

  async function toggleUser(user) {
    if (!user.user_id) return;
    try {
      await apiFetch(`/website/admin/clients-users/${user.user_id}`, {
        method: 'PUT',
        body: JSON.stringify({ is_active: !user.is_active }),
      });
      toast.success(user.is_active ? 'User disabled' : 'User enabled');
      await load();
    } catch (err) {
      toast.error(err.message || 'User update failed');
    }
  }

  async function changeUserRole(user, value) {
    if (!user.user_id) return;
    const opt = staffRoleOptions.find((o) => o.value === value);
    try {
      await apiFetch(`/website/admin/clients-users/${user.user_id}`, {
        method: 'PUT',
        body: JSON.stringify(
          opt?.roleId
            ? { role_id: opt.roleId, role_label: '', permission_codes: opt.codes }
            : { role_id: null, role_label: opt?.roleKey || value, permission_codes: opt?.codes || [] }
        ),
      });
      toast.success('Role updated');
      await load();
    } catch (err) {
      toast.error(err.message || 'Role update failed');
    }
  }

  async function resetUserPassword(user) {
    if (!user.user_id) return;
    const pwd = window.prompt(`New password for ${user.name} (min 6 characters)`);
    if (!pwd) return;
    try {
      await apiFetch(`/website/admin/clients-users/${user.user_id}`, {
        method: 'PUT',
        body: JSON.stringify({ password: pwd }),
      });
      toast.success('Password updated');
    } catch (err) {
      toast.error(err.message || 'Password update failed');
    }
  }

  async function saveUserEdit(e) {
    e.preventDefault();
    if (!editUser?.user_id) return;
    setBusy('edituser');
    try {
      const payload = {
        name: editUser.name,
        phone: editUser.phone || '',
        subject: editUser.subject || '',
        role_label: editUser.role_label || '',
        role_id: editUser.role_id ?? null,
        permission_codes: editUser.permission_codes || [],
      };
      if ((editUser.password || '').trim()) payload.password = editUser.password.trim();
      await apiFetch(`/website/admin/clients-users/${editUser.user_id}`, {
        method: 'PUT',
        body: JSON.stringify(payload),
      });
      toast.success('User updated');
      setEditUser(null);
      await load();
    } catch (err) {
      toast.error(err.message || 'Could not update user');
    } finally {
      setBusy('');
    }
  }

  async function deleteUser(user) {
    if (!user.user_id) return;
    if (!window.confirm(`Remove ${user.name} from ${selected?.school_name}?`)) return;
    try {
      await apiFetch(`/website/admin/clients-users/${user.user_id}`, { method: 'DELETE' });
      toast.success('User removed');
      await load();
    } catch (err) {
      toast.error(err.message || 'Delete failed');
    }
  }

  async function createUser(e) {
    e.preventDefault();
    if (!selected || !userForm) return;
    setBusy('user');
    try {
      await apiFetch('/admin/school-staff', {
        method: 'POST',
        body: JSON.stringify({ ...userForm, school_id: selected.id }),
      });
      toast.success('User added');
      setUserForm(null);
      await load();
    } catch (err) {
      toast.error(err.message || 'Could not add user');
    } finally {
      setBusy('');
    }
  }

  function openNewClient() {
    const first = themes.find(
      (t) => String(t.category || 'school') === 'school' && isPortfolioDesign(t) && t.is_active !== false
    );
    setNewAllThemes(false);
    setNewForm({ ...EMPTY_NEW, ...(first ? { theme_key: first.key } : {}) });
    setNewOpen(true);
  }

  async function createClient(e) {
    e.preventDefault();
    setBusy('create');
    try {
      const res = await apiFetch('/website/admin/clients', {
        method: 'POST',
        body: JSON.stringify(newForm),
      });
      setNewOpen(false);
      setNewForm(EMPTY_NEW);
      setCredentials({ title: `${res.school?.school_name} created`, ...res });
      await load(false);
      if (res.school?.id) setSelectedId(res.school.id);
    } catch (err) {
      toast.error(err.message || 'Could not create client');
    } finally {
      setBusy('');
    }
  }

  function copyText(text) {
    navigator.clipboard.writeText(text);
    toast.success('Copied');
  }

  if (!isAdmin) {
    return <div className="p-6 text-sm text-gray-500">Super Admin access required.</div>;
  }

  const siteSlug = (site.slug ?? selected?.website?.slug ?? '') || '';
  const customDomain = (site.custom_domain ?? selected?.website?.custom_domain ?? '') || '';
  const sitePublished = site.is_published ?? !!selected?.website?.is_published;
  const scheme = hosting.scheme || 'https';
  const rootDomain =
    site.root_domain || selected?.website?.root_domain || hosting.root_domain || 'selectionaim.com';
  const domainVerified =
    (site.domain_status ?? selected?.website?.domain_status ?? 'none') === 'verified_ssl';
  const DOMAIN_BADGES = {
    none: ['No domain', 'bg-gray-100 text-gray-500 border-gray-200'],
    pending_dns: ['Pending verification', 'bg-amber-50 text-amber-700 border-amber-200'],
    misconfigured: ['Misconfigured', 'bg-rose-50 text-rose-700 border-rose-200'],
    verified_ssl: ['Valid configuration', 'bg-emerald-50 text-emerald-700 border-emerald-200'],
  };
  // The hosting provider's own state is the truth for a custom domain: records
  // can be right while Google is still issuing the certificate, and a live
  // certificate means the domain works even before our TXT is added.
  const mappingState = dnsCheck?.mapping?.state || dnsInfo?.mapping_state || 'none';
  const mappingReady = Boolean(dnsCheck?.mapping?.ready) || mappingState === 'active';
  const customDomainLive = mappingReady || domainVerified;
  const customDomainChip = (() => {
    if (!customDomain) return DOMAIN_BADGES.none;
    if (mappingReady) return ['Live', 'bg-emerald-50 text-emerald-700 border-emerald-200'];
    if (mappingState === 'error') return ['Mapping error', 'bg-rose-50 text-rose-700 border-rose-200'];
    if (mappingState === 'provisioning') return ['Issuing certificate', 'bg-amber-50 text-amber-700 border-amber-200'];
    if (domainVerified) return ['Valid configuration', 'bg-emerald-50 text-emerald-700 border-emerald-200'];
    return ['Waiting for DNS', 'bg-amber-50 text-amber-700 border-amber-200'];
  })();
  const customDomainLiveUrl =
    (mappingReady && (dnsCheck?.mapping?.live_url || `https://${customDomain}`)) || '';
  const siteSavedDomain = Boolean(selected?.website?.custom_domain);
  // Records are derived from the domain currently in the box, so they appear the
  // moment a valid domain is typed — no "save first, records later" dead end.
  const dnsRecords = useMemo(() => {
    const raw = String(site.custom_domain || customDomain || '').trim().toLowerCase();
    let host = raw.replace(/^https?:\/\//, '').split('/')[0].split('?')[0].trim().replace(/\.$/, '');
    if (host.startsWith('www.')) host = host.slice(4);
    if (!host || !host.includes('.')) return [];
    // The server returns the exact rows the hosting provider issued (plus our
    // ownership TXT), so use them verbatim — type, name and value included.
    const serverRecords = Array.isArray(dnsInfo?.records) ? dnsInfo.records : [];
    if (siteSavedDomain && serverRecords.length) {
      return serverRecords
        .filter((r) => r.type && r.value)
        .map((r) => ({
          key: r.key || 'provider',
          type: String(r.type).toUpperCase(),
          host: r.host || '@',
          value: r.value,
        }));
    }
    const target = dnsInfo?.target || '';
    const apexes = (dnsInfo?.apex_ips || []).slice(0, 4);
    // Fresh clients have no token yet — the TXT row appears once the domain is added.
    const token = siteSavedDomain ? dnsInfo?.verification_txt_value || '' : '';
    // Only real records: an apex the provider has not published yet is simply
    // omitted instead of being faked as an ALIAS row.
    const rows = apexes.map((ip) => ({ key: 'apex', type: 'A', host: '@', value: ip }));
    if (target) rows.push({ key: 'www', type: 'CNAME', host: 'www', value: target });
    if (token) rows.push({ key: 'ownership', type: 'TXT', host: `_smartweb.${host}`, value: token });
    return rows;
  }, [site.custom_domain, customDomain, dnsInfo, siteSavedDomain]);
  const checkByKey = useMemo(() => {
    const map = {};
    for (const c of dnsCheck?.checks || []) map[c.key] = c;
    return map;
  }, [dnsCheck]);
  const recordCopyText = dnsRecords
    .map((r) => `${r.type}\t${r.host}\t${r.value}`)
    .join('\n');
  // Every address this site answers on, in one table (Vercel "Domains" pattern).
  const domainRows = useMemo(() => {
    const typed = normalizeDomainInput(site.custom_domain || '');
    const stored = normalizeDomainInput(selected?.website?.custom_domain || '');
    const custom = typed || stored;
    const root = rootDomain;
    return [
      {
        key: 'custom',
        domain: custom,
        type: 'Custom domain',
        status: custom ? customDomainChip[0] : 'Not connected',
        badge: custom ? customDomainChip[1] : DOMAIN_BADGES.none[1],
        url: custom && customDomainLive ? customDomainLiveUrl || `${scheme}://${custom}` : '',
        placeholder: 'Add the domain the client owns',
      },
      {
        key: 'subdomain',
        domain: siteSlug ? `${siteSlug}.${root}` : '',
        type: 'Free subdomain',
        status: sitePublished ? 'Live' : 'Draft',
        badge: sitePublished
          ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
          : 'bg-amber-50 text-amber-700 border-amber-200',
        url: siteSlug ? `${scheme}://${siteSlug}.${root}` : '',
        placeholder: 'Set a slug first',
      },
      {
        key: 'path',
        domain: siteSlug ? `/${sitePrefix(selected?.category)}/${siteSlug}` : '',
        type: 'Website path',
        status: 'Always on',
        badge: 'bg-gray-100 text-gray-600 border-gray-200',
        url: siteSlug ? siteHref(selected?.website?.category || selected?.category, siteSlug) : '',
        placeholder: 'Set a slug first',
      },
    ];
  }, [
    site.custom_domain, siteSlug, sitePublished, rootDomain, scheme,
    DOMAIN_BADGES, customDomainChip, customDomainLive, customDomainLiveUrl,
    selected?.website?.custom_domain, selected?.category,
  ]);
  const customUrl = customDomain ? `${scheme}://${customDomain}` : '';
  const subdomainUrl = siteSlug ? `${scheme}://${siteSlug}.${rootDomain}` : '';
  const slugUrl = siteSlug ? siteHref(selected?.website?.category || selected?.category, siteSlug) : '';
  // Open priority: custom domain → free subdomain → /school/slug path.
  // A custom domain that is still pending DNS falls back to the next working link.
  const baseOpenUrl =
    customDomainLive && customUrl ? customDomainLiveUrl || customUrl : subdomainUrl || slugUrl;
  // Draft sites are token-gated: append the short-lived preview token.
  const openSiteUrl =
    !sitePublished && previewToken && baseOpenUrl
      ? `${baseOpenUrl}${baseOpenUrl.includes('?') ? '&' : '?'}preview_token=${previewToken}`
      : baseOpenUrl;
  const liveUrl = openSiteUrl;
  const domainTargets = [
    {
      id: 'custom',
      label: 'Custom domain',
      url: customUrl,
      active: Boolean(customDomainLive && customUrl),
    },
    {
      id: 'subdomain',
      label: 'Free subdomain',
      url: subdomainUrl,
      active: !(customDomainLive && customUrl) && Boolean(subdomainUrl),
    },
    {
      id: 'slug',
      label: `Website path (/${sitePrefix(selected?.website?.category || selected?.category)}/slug)`,
      url: slugUrl,
      active: !(customDomainLive && customUrl) && !subdomainUrl && Boolean(slugUrl),
    },
  ];

  // Live draft preview for the New Client modal: renders the chosen theme with
  // the data typed in, against any existing school slug as a render host.
  const newCategory = newForm.category || 'school';
  const catMeta = NEW_CATEGORY_LABELS[newCategory] || NEW_CATEGORY_LABELS.school;
  // Category-wise theme list: every design shipped for the selected category,
  // exactly as it appears in the public Business Design Portfolio.
  const newThemeOptions = (() => {
    const usable = themes.filter((t) => isPortfolioDesign(t) || t.key === newForm.theme_key);
    const list = newAllThemes
      ? usable
      : usable.filter((t) => String(t.category || 'school') === newCategory);
    const scoped = list.length ? list : newAllThemes ? usable : [];
    return [...scoped].sort((a, b) => Number(b.is_active !== false) - Number(a.is_active !== false));
  })();

  function pickNewCategory(id) {
    const first =
      themes.find((t) => String(t.category || 'school') === id && t.is_active !== false) ||
      themes.find((t) => String(t.category || 'school') === id);
    setNewForm((f) => ({
      ...f,
      category: id,
      theme_key: first ? first.key : '',
      board: ['school', 'coaching', 'university'].includes(id) ? f.board || 'CBSE' : '',
    }));
  }

  const previewHostSlug = siteSlug || rows.find((r) => r.website?.slug)?.website?.slug || '';
  const buildNewPreviewUrl = (themeKey) => {
    if (!previewHostSlug) return `/theme-preview/${encodeURIComponent(themeKey || '')}`;
    const p = new URLSearchParams();
    if (themeKey) p.set('preview_theme', themeKey);
    p.set('pv_cat', newCategory);
    if ((newForm.school_name || '').trim()) p.set('pv_name', newForm.school_name.trim());
    if ((newForm.brand_name || '').trim()) p.set('pv_name', newForm.brand_name.trim());
    if ((newForm.city || '').trim()) p.set('pv_city', newForm.city.trim());
    if ((newForm.board || '').trim()) p.set('pv_board', newForm.board.trim());
    if ((newForm.phone || '').trim()) p.set('pv_phone', newForm.phone.trim());
    if ((newForm.email || '').trim()) p.set('pv_email', newForm.email.trim());
    if ((newForm.address || '').trim()) p.set('pv_address', newForm.address.trim());
    if ((newForm.classes_offered || '').trim()) p.set('pv_classes', newForm.classes_offered.trim());
    if ((newForm.school_hours || '').trim()) p.set('pv_hours', newForm.school_hours.trim());
    const firstFacebook = (newForm.social_links || []).find((l) => l.network === 'facebook' && (l.url || '').trim());
    if (firstFacebook) p.set('pv_fb', firstFacebook.url.trim());
    if ((newForm.tagline || '').trim()) p.set('pv_tagline', newForm.tagline.trim());
    return `${siteHref(newCategory, previewHostSlug)}?${p.toString()}`;
  };
  const newPreviewUrl = buildNewPreviewUrl(newForm.theme_key || '');

  return (
    <div className="px-4 py-3 max-w-[1440px] mx-auto space-y-3">
      {/* Header — one compact row */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-baseline gap-3">
          <h1 className="text-lg font-bold text-[#1D2B4F] flex items-center gap-1.5">
            <Building2 className="w-4 h-4 text-[#EE6330]" /> Client Control
          </h1>
          <div className="hidden sm:flex items-center gap-3 text-[11px] text-gray-500">
            <span><b className="text-[#1D2B4F]">{kpi.clients}</b> clients</span>
            <span><b className="text-[#1D2B4F]">{kpi.live}</b> live</span>
            <span><b className="text-[#1D2B4F]">{kpi.users}</b> users</span>
          </div>
        </div>
        <div className="flex items-center gap-1.5">
          <div className="flex rounded-lg bg-[#FFF7ED] p-0.5">
            {[
              { id: 'clients', label: 'Clients' },
              { id: 'modules', label: 'Modules' },
            ].map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => changeTab(t.id)}
                className={`px-3 py-1.5 rounded-md text-[11px] font-semibold transition ${
                  tab === t.id ? 'bg-white text-[#1D2B4F] shadow-sm' : 'text-gray-500 hover:text-[#1D2B4F]'
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>
          {tab === 'clients' && (
            <>
              <button
                type="button"
                onClick={() => load()}
                title="Refresh"
                className="p-2 rounded-lg border border-orange-200 bg-white text-[#1D2B4F] hover:bg-[#FFF7ED]"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
              </button>
              <button
                type="button"
                onClick={openNewClient}
                className="inline-flex items-center gap-1 px-3 py-2 rounded-lg bg-[#1D2B4F] hover:bg-[#2a3d6e] text-white text-[11px] font-semibold"
              >
                <Plus className="w-3.5 h-3.5" /> New Client
              </button>
            </>
          )}
        </div>
      </div>

      {tab === 'clients' && pendingRows.length > 0 && (
        <div className="rounded-xl border border-amber-200 bg-amber-50/60 p-3">
          <div className="mb-2 flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1.5 text-xs font-bold text-amber-900">
              <AlertCircle className="w-4 h-4" /> Pending Approvals
            </span>
            <span className="rounded-full bg-amber-200 px-2 py-0.5 text-[10px] font-bold text-amber-900">
              {pendingRows.length}
            </span>
            <span className="text-[11px] text-amber-800/80">
              Self-registered schools — no ERP, website or admissions access until you approve.
            </span>
          </div>
          <div className="space-y-2">
            {pendingRows.map((r) => (
              <div key={r.id} className="rounded-lg border border-amber-200 bg-white px-3 py-2.5">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-xs font-bold text-[#1D2B4F]">{r.school_name}</span>
                      <span
                        className={`rounded-full border px-2 py-0.5 text-[10px] font-bold ${
                          r.status === 'rejected'
                            ? 'border-rose-200 bg-rose-50 text-rose-700'
                            : r.status === 'suspended'
                            ? 'border-gray-200 bg-gray-50 text-gray-600'
                            : 'border-amber-300 bg-amber-100 text-amber-800'
                        }`}
                      >
                        {r.status === 'rejected' ? 'Rejected' : r.status === 'suspended' ? 'Suspended' : 'Pending review'}
                      </span>
                    </div>
                    <div className="mt-0.5 text-[11px] text-gray-600">
                      {r.principal_name} · {r.email}
                      {r.phone ? ` · ${r.phone}` : ''}
                      {r.city ? ` · ${r.city}` : ''}
                      {r.board ? ` · ${r.board}` : ''}
                    </div>
                    {r.review_note && (
                      <div className="mt-0.5 text-[10px] italic text-gray-500">Note: {r.review_note}</div>
                    )}
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5">
                    {r.status !== 'active' && (
                      <button
                        type="button"
                        disabled={approvalBusy === r.id}
                        onClick={() => setApproval(r, 'approve')}
                        className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-2.5 py-1.5 text-[11px] font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
                      >
                        {approvalBusy === r.id ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <CheckCircle2 className="w-3.5 h-3.5" />}
                        Approve
                      </button>
                    )}
                    {r.status !== 'rejected' && (
                      <button
                        type="button"
                        onClick={() => { setRejectFor(rejectFor === r.id ? null : r.id); setRejectNote(''); }}
                        className="inline-flex items-center gap-1 rounded-lg border border-rose-200 bg-white px-2.5 py-1.5 text-[11px] font-semibold text-rose-600 hover:bg-rose-50"
                      >
                        <X className="w-3.5 h-3.5" /> Reject
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => setSelectedId(r.id)}
                      className="rounded-lg border border-gray-200 bg-white px-2.5 py-1.5 text-[11px] font-semibold text-gray-600 hover:bg-gray-50"
                    >
                      Open
                    </button>
                  </div>
                </div>
                {rejectFor === r.id && (
                  <div className="mt-2 flex flex-wrap items-center gap-2 rounded-lg bg-rose-50 p-2">
                    <input
                      value={rejectNote}
                      onChange={(e) => setRejectNote(e.target.value)}
                      placeholder="Reason (shown to the school)"
                      className="min-w-[200px] flex-1 rounded-md border border-rose-200 px-2 py-1.5 text-[11px] focus:outline-none focus:border-rose-400"
                    />
                    <button
                      type="button"
                      disabled={approvalBusy === r.id}
                      onClick={() => setApproval(r, 'reject', rejectNote)}
                      className="rounded-md bg-rose-600 px-3 py-1.5 text-[11px] font-semibold text-white hover:bg-rose-700 disabled:opacity-50"
                    >
                      Confirm Reject
                    </button>
                  </div>
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      {tab === 'modules' ? (
        <AdminFeaturesPage embedded />
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-[280px_1fr] gap-3 items-start">
          {/* Client list */}
          <div className="bg-white rounded-xl border border-orange-100 shadow-sm overflow-hidden">
            <div className="p-2.5 space-y-2 border-b border-orange-100/70">
              <div className="relative">
                <Search className="w-3.5 h-3.5 text-gray-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Search school, email, city..."
                  className="w-full pl-8 pr-3 py-2 text-xs border border-orange-200/80 rounded-full focus:outline-none focus:border-[#F59E0B]"
                />
              </div>
              <div className="flex gap-1">
                {[
                  { id: 'all', label: 'All' },
                  { id: 'active', label: 'Active' },
                  { id: 'suspended', label: 'Suspended' },
                ].map((f) => (
                  <button
                    key={f.id}
                    type="button"
                    onClick={() => setStatusFilter(f.id)}
                    className={`flex-1 px-2 py-1.5 rounded-lg text-[10px] font-semibold ${
                      statusFilter === f.id
                        ? 'bg-[#FFF7ED] text-[#EE6330] border border-orange-200'
                        : 'text-gray-500 hover:bg-gray-50 border border-transparent'
                    }`}
                  >
                    {f.label}
                  </button>
                ))}
              </div>
              {/* Business-category filter — selecting a category narrows the
                  client list to that vertical and opens its first client. */}
              <select
                value={categoryFilter}
                onChange={(e) => setCategoryFilter(e.target.value)}
                className="w-full px-2.5 py-1.5 text-[10px] font-semibold rounded-lg border border-orange-200/80 bg-white text-[#1D2B4F] focus:outline-none focus:border-[#F59E0B]"
                title="Filter clients by business category"
              >
                <option value="all">All categories ({rows.length})</option>
                {categoryOptions.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.label} ({categoryCounts[c.id]})
                  </option>
                ))}
              </select>
              {/* Bulk delete: selects only what the filters currently show, so a
                  hidden demo/test client can never be swept up by accident. */}
              {filtered.length > 0 && (
                <div className="flex items-center justify-between gap-2 rounded-lg bg-[#FFFDF9] border border-orange-100 px-2 py-1.5">
                  <label className="flex items-center gap-1.5 text-[10px] font-semibold text-[#1D2B4F] cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={allVisiblePicked}
                      onChange={togglePickAll}
                      className="h-3 w-3 accent-[#EE6330] cursor-pointer"
                    />
                    {allVisiblePicked ? 'Clear all' : `Select all (${filtered.length})`}
                  </label>
                  {pickedIds.size > 0 && (
                    <button
                      type="button"
                      onClick={() => askBulkDelete([...pickedIds])}
                      className="inline-flex items-center gap-1 rounded-md bg-rose-600 px-2 py-1 text-[10px] font-bold text-white hover:bg-rose-700"
                    >
                      Delete selected ({pickedIds.size})
                    </button>
                  )}
                </div>
              )}
            </div>

            <div className="max-h-[calc(100vh-150px)] overflow-y-auto divide-y divide-orange-50">
              {loading ? (
                <SkeletonList rows={7} />
              ) : filtered.length === 0 ? (
                <div className="p-6 text-center text-xs text-gray-500">
                  No clients found.
                </div>
              ) : (
                filtered.map((r) => (
                  <div
                    key={r.id}
                    role="button"
                    tabIndex={0}
                    onClick={() => setSelectedId(r.id)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        setSelectedId(r.id);
                      }
                    }}
                    className={`w-full text-left px-3 py-2.5 border-l-2 transition cursor-pointer ${
                      r.id === selectedId
                        ? 'bg-[#FFF7ED] border-[#EE6330]'
                        : 'border-transparent hover:bg-[#FFFDF9]'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2 min-w-0">
                        {/* Ticking is a delete selection, not navigation. */}
                        <input
                          type="checkbox"
                          checked={pickedIds.has(r.id)}
                          onClick={(e) => e.stopPropagation()}
                          onChange={() => togglePick(r.id)}
                          aria-label={`Select ${r.school_name} for deletion`}
                          className="h-3 w-3 shrink-0 accent-rose-600 cursor-pointer"
                        />
                        <div className="min-w-0">
                          <div className="text-[11px] font-bold text-[#1D2B4F] truncate">{r.school_name}</div>
                          <div className="text-[10px] text-gray-500 truncate">
                            {rowCategoryLabel(r)} · {r.city || 'India'}
                          </div>
                        </div>
                      </div>
                      <span
                        className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                          (r.status || 'active') === 'active' && r.is_active
                            ? 'bg-emerald-500'
                            : (r.status || 'active') === 'pending'
                            ? 'bg-amber-500'
                            : 'bg-rose-500'
                        }`}
                      />
                    </div>
                    <div className="flex items-center gap-1 mt-1">
                      <span className="text-[9px] px-1 py-0.5 rounded bg-gray-100 text-gray-600 font-mono truncate max-w-[150px]">
                        {r.website?.custom_domain
                          || (r.website?.slug ? `${r.website.slug}.${r.website.root_domain || hosting.root_domain}` : '—')}
                      </span>
                      {r.website?.is_published && (
                        <span className="text-[8px] px-1 py-0.5 rounded bg-emerald-50 text-emerald-700 font-bold">
                          LIVE
                        </span>
                      )}
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>

          {/* Workspace */}
          {!selected ? (
            <div className="bg-white rounded-xl border border-orange-100 p-10 text-center text-xs text-gray-500">
              Select a client to manage.
            </div>
          ) : (
            <div className="bg-white rounded-xl border border-orange-100 shadow-sm overflow-hidden">
              <div className="px-4 py-3 border-b border-orange-100/70 space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <h2 className="text-sm font-bold text-[#1D2B4F] truncate">{selected.school_name}</h2>
                      <StatusPill active={selected.is_active} />
                    </div>
                    <div className="text-[10px] text-gray-500 mt-0.5 truncate">
                      {selected.principal_name} · {selected.email} · {selected.city || 'India'}
                    </div>
                  </div>
                  <div className="flex items-center gap-1">
                    {liveUrl && (
                      <a
                        href={liveUrl}
                        target="_blank"
                        rel="noreferrer"
                        title={sitePublished ? 'View site' : 'Preview site'}
                        className="p-2 rounded-lg border border-orange-200 text-[#1D2B4F] hover:bg-[#FFF7ED]"
                      >
                        <ExternalLink className="w-3.5 h-3.5" />
                      </a>
                    )}
                    <button
                      type="button"
                      onClick={resetOwnerPassword}
                      disabled={busy === 'password'}
                      title="Reset password"
                      className="p-2 rounded-lg border border-orange-200 text-[#1D2B4F] hover:bg-[#FFF7ED] disabled:opacity-50"
                    >
                      <KeyRound className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={deleteClient}
                      disabled={busy === 'delete'}
                      title="Delete this client permanently"
                      className="p-2 rounded-lg border border-rose-200 text-rose-600 hover:bg-rose-50 disabled:opacity-50"
                    >
                      {busy === 'delete' ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <Trash2 className="w-3.5 h-3.5" />
                      )}
                    </button>
                    <button
                      type="button"
                      onClick={toggleStatus}
                      disabled={busy === 'status'}
                      title={selected.is_active ? 'Suspend' : 'Activate'}
                      className={`p-2 rounded-lg disabled:opacity-50 ${
                        selected.is_active
                          ? 'border border-rose-200 text-rose-600 hover:bg-rose-50'
                          : 'bg-emerald-600 text-white hover:bg-emerald-700'
                      }`}
                    >
                      <Power className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>

                {/* Client Control: 10 grouped sections, vertical rail on desktop. */}
                <div className="flex flex-col lg:flex-row gap-3">
                  <nav className="flex lg:flex-col gap-0.5 overflow-x-auto lg:overflow-visible lg:w-44 shrink-0">
                    {[
                      { id: 'overview', label: 'Overview', icon: Activity },
                      { id: 'profile', label: 'Identity & Login', icon: Building2 },
                      { id: 'website', label: 'Website & Theme', icon: Palette },
                      { id: 'domain', label: 'Domain', icon: Globe },
                      { id: 'features', label: 'Modules', icon: Blocks },
                      { id: 'users', label: 'Users & Roles', icon: Users },
                      { id: 'billing', label: 'Billing & Plan', icon: CreditCard },
                      { id: 'documents', label: 'Documents', icon: FileText },
                      { id: 'activity', label: 'Activity', icon: Activity },
                      { id: 'access', label: 'Access & Permissions', icon: ShieldCheck },
                    ].map((p) => (
                      <button
                        key={p.id}
                        type="button"
                        onClick={() => setPane(p.id)}
                        className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md text-[11px] font-semibold whitespace-nowrap lg:w-full lg:text-left transition ${
                          pane === p.id
                            ? 'bg-[#1D2B4F] text-white'
                            : 'text-gray-500 hover:bg-[#FFF7ED] hover:text-[#1D2B4F]'
                        }`}
                      >
                        <p.icon className="w-3 h-3 shrink-0" /> {p.label}
                      </button>
                    ))}
                  </nav>

                  <div className="flex-1 min-w-0">
                    {pane === 'overview' && (
                      <ClientOverview schoolId={selected.id} onJump={setPane} />
                    )}
                    {pane === 'billing' && <ClientBillingPanel schoolId={selected.id} />}
                    {pane === 'documents' && <ClientDocumentsPanel schoolId={selected.id} />}
                    {pane === 'activity' && <ClientActivityPanel schoolId={selected.id} />}
                    {pane === 'access' && <ClientAccessPanel schoolId={selected.id} />}
                    {pane === 'features' && <ClientAccessPanel schoolId={selected.id} mode="modules" />}
                    {pane === 'profile' && (
                  <div className="space-y-3">
                    <div className="flex items-center justify-between rounded-lg border border-orange-200/70 bg-[#FFFDF9] px-3 py-2">
                      <span className="text-[11px] font-semibold text-gray-600">Owner login &amp; credentials</span>
                      <button
                        type="button"
                        onClick={() => setPane('login')}
                        className="text-[11px] font-semibold text-[#B45309] hover:underline"
                      >
                        Open login settings →
                      </button>
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                      {[
                        ['school_name', profileCopy.entityField],
                        ['principal_name', `Owner / ${profileCopy.leader}`],
                        ['phone', 'Phone'],
                        ['city', 'City'],
                        ['affiliation_no', profileCopy.edu ? 'Affiliation No.' : 'Certifications / licences'],
                        ...(profileCopy.edu ? [['school_code', 'School Code']] : []),
                      ].map(([key, label]) => (
                        <label key={key} className="block">
                          <span className="text-[10px] font-bold uppercase tracking-wide text-gray-500">{label}</span>
                          <input
                            value={profile[key] || ''}
                            onChange={(e) => setProfile((p) => ({ ...p, [key]: e.target.value }))}
                            className="mt-1 w-full px-3 py-2 text-xs border border-orange-200/80 rounded-lg focus:outline-none focus:border-[#F59E0B]"
                          />
                        </label>
                      ))}
                      <label className="block">
                        <span className="text-[10px] font-bold uppercase tracking-wide text-gray-500">Business Category</span>
                        <select
                          value={profile.category || 'school'}
                          onChange={(e) => setProfile((p) => ({ ...p, category: e.target.value }))}
                          className="mt-1 w-full px-3 py-2 text-xs border border-orange-200/80 rounded-lg bg-white"
                        >
                          {CATS().map((c) => (
                            <option key={c.id} value={c.id}>
                              {c.label}
                            </option>
                          ))}
                        </select>
                      </label>
                      {['school', 'coaching', 'university'].includes(profile.category || 'school') && (
                      <label className="block">
                        <span className="text-[10px] font-bold uppercase tracking-wide text-gray-500">Board</span>
                        <select
                          value={profile.board || 'CBSE'}
                          onChange={(e) => setProfile((p) => ({ ...p, board: e.target.value }))}
                          className="mt-1 w-full px-3 py-2 text-xs border border-orange-200/80 rounded-lg bg-white"
                        >
                          {BOARDS.map((b) => (
                            <option key={b} value={b}>
                              {b}
                            </option>
                          ))}
                          {profile.board && !BOARDS.includes(profile.board) && (
                            <option value={profile.board}>{profile.board}</option>
                          )}
                        </select>
                      </label>
                      )}
                    </div>

                    {/* Social links — add/remove any number of network links */}
                    <div className="rounded-xl border border-orange-200 bg-[#FFFDF9] p-2.5">
                      <div className="flex items-center justify-between">
                        <span className="text-[10px] font-bold uppercase tracking-wide text-[#c2461c]">Social media links</span>
                        <button
                          type="button"
                          onClick={() =>
                            setProfile((p) => {
                              const links = p.social_links || [];
                              const used = new Set(links.map((l) => l.network));
                              const next = SOCIAL_NETWORKS.find((n) => !used.has(n.id)) || SOCIAL_NETWORKS[0];
                              return { ...p, social_links: [...links, { network: next.id, url: '' }] };
                            })
                          }
                          className="inline-flex items-center gap-1 px-2 py-1 rounded-lg border border-orange-300 text-[10px] font-bold text-[#c2461c] hover:bg-[#FFF3EA]"
                        >
                          <Plus className="w-3 h-3" /> Add link
                        </button>
                      </div>
                      {(profile.social_links || []).length === 0 ? (
                        <p className="mt-1 text-[10px] text-gray-400">No social links yet.</p>
                      ) : (
                        <div className="mt-1.5 space-y-1.5">
                          {(profile.social_links || []).map((link, idx) => {
                            const meta = SOCIAL_NETWORKS.find((n) => n.id === link.network) || SOCIAL_NETWORKS[0];
                            return (
                              <div key={idx} className="flex items-center gap-1.5">
                                <select
                                  value={link.network}
                                  onChange={(e) =>
                                    setProfile((p) => ({
                                      ...p,
                                      social_links: p.social_links.map((l, i) =>
                                        i === idx ? { ...l, network: e.target.value } : l
                                      ),
                                    }))
                                  }
                                  className="w-28 shrink-0 px-2 py-2 text-[11px] border border-orange-200 rounded-lg bg-white"
                                >
                                  {SOCIAL_NETWORKS.map((n) => (
                                    <option key={n.id} value={n.id}>
                                      {n.label}
                                    </option>
                                  ))}
                                </select>
                                <input
                                  value={link.url || ''}
                                  onChange={(e) =>
                                    setProfile((p) => ({
                                      ...p,
                                      social_links: p.social_links.map((l, i) =>
                                        i === idx ? { ...l, url: e.target.value } : l
                                      ),
                                    }))
                                  }
                                  placeholder={meta.ph}
                                  className="flex-1 min-w-0 px-2 py-2 text-xs border border-orange-200 rounded-lg"
                                />
                                <button
                                  type="button"
                                  title="Remove link"
                                  onClick={() =>
                                    setProfile((p) => ({
                                      ...p,
                                      social_links: p.social_links.filter((_, i) => i !== idx),
                                    }))
                                  }
                                  className="p-1.5 rounded-lg text-gray-400 hover:text-rose-600 hover:bg-rose-50 shrink-0"
                                >
                                  <X className="w-3.5 h-3.5" />
                                </button>
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </div>
                    <div className="flex items-center justify-end pt-1">
                      <button
                        type="button"
                        onClick={saveProfile}
                        disabled={busy === 'profile'}
                        className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#1D2B4F] hover:bg-[#2a3d6e] text-white text-[11px] font-semibold disabled:opacity-50"
                      >
                        {busy === 'profile' ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : null}
                        Save Profile
                      </button>
                    </div>

                  </div>
                )}

                {pane === 'login' && (
                  <div className="space-y-3 max-w-2xl">
                    <div className="space-y-2">
                      <p className="text-[10px] text-gray-500">
                        Sign-in at{' '}
                        <span className="font-mono text-[#1D2B4F]">
                          {(hosting.base_url || `https://${hosting.root_domain}`)}/login
                        </span>
                      </p>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                        <label className="block">
                          <span className="text-[10px] font-bold uppercase tracking-wide text-gray-500">Login Email</span>
                          <input
                            value={creds.email}
                            onChange={(e) => setCreds((c) => ({ ...c, email: e.target.value.trim().toLowerCase() }))}
                            placeholder="owner@school.edu.in"
                            className="mt-1 w-full px-3 py-2 text-xs font-mono border border-orange-200/80 rounded-lg focus:outline-none focus:border-[#F59E0B]"
                          />
                        </label>
                        <label className="block">
                          <span className="text-[10px] font-bold uppercase tracking-wide text-gray-500">
                            New Password (blank = keep)
                          </span>
                          <input
                            type="text"
                            value={creds.password}
                            onChange={(e) => setCreds((c) => ({ ...c, password: e.target.value }))}
                            placeholder="Min 6 characters"
                            autoComplete="off"
                            className="mt-1 w-full px-3 py-2 text-xs font-mono border border-orange-200/80 rounded-lg focus:outline-none focus:border-[#F59E0B]"
                          />
                        </label>
                      </div>
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <button
                          type="button"
                          onClick={() => {
                            const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789';
                            const rand = Array.from({ length: 10 }, () => chars[Math.floor(Math.random() * chars.length)]).join('');
                            setCreds((c) => ({ ...c, password: `Edu@${rand}` }));
                          }}
                          className="text-[10px] font-semibold text-[#EE6330] hover:underline"
                        >
                          Generate strong password
                        </button>
                        <button
                          type="button"
                          onClick={saveCredentials}
                          disabled={busy === 'creds' || !creds.email}
                          className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#EE6330] hover:bg-[#d95526] text-white text-[11px] font-semibold disabled:opacity-50"
                        >
                          {busy === 'creds' ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <KeyRound className="w-3.5 h-3.5" />}
                          Save Credentials
                        </button>
                      </div>
                      <p className="text-[10px] text-gray-500">
                        Blank password keeps the current one · min 6 characters.
                      </p>
                    </div>
                  </div>
                )}

                {pane === 'website' && (
                  <div className="space-y-3">
                    <RequestBanner row={selected} onApply={(key) => applyTheme(key)} />
                    {/* Mode toggle: AI builder (same as client dashboard) or manual controls */}
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex rounded-lg bg-[#FFF7ED] p-0.5">
                        {[
                          { id: 'ai', label: 'AI Builder', icon: Sparkles },
                          { id: 'pages', label: 'Edit Theme', icon: PenSquare },
                          { id: 'manual', label: 'Advanced', icon: Settings2 },
                        ].map((m) => (
                          <button
                            key={m.id}
                            type="button"
                            onClick={() => setSiteMode(m.id)}
                            className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md text-[10px] font-bold transition ${
                              siteMode === m.id ? 'bg-white text-[#1D2B4F] shadow-sm' : 'text-gray-500 hover:text-[#1D2B4F]'
                            }`}
                          >
                            <m.icon className="w-3 h-3" /> {m.label}
                          </button>
                        ))}
                      </div>
                      <span className="text-[10px] text-gray-500">
                        {siteMode === 'ai'
                          ? 'Theme → Photos → AI content → Publish'
                          : siteMode === 'pages'
                            ? 'Preview only · Edit opens in a new tab'
                            : site.is_published
                              ? 'Live'
                              : 'Draft'}
                      </span>
                    </div>

                    {/* ---- DESIGN PORTFOLIO (landing page) ---- */}
                    <div className="rounded-xl border border-orange-100 bg-[#FFFDF9] px-3 py-2.5 space-y-2">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <label className="inline-flex items-center gap-2 text-[11px] font-bold text-[#1D2B4F]">
                          <input
                            type="checkbox"
                            checked={!!site.portfolio_visible}
                            onChange={(e) => setSite((s) => ({ ...s, portfolio_visible: e.target.checked }))}
                            className="w-3.5 h-3.5 accent-[#EE6330]"
                          />
                          Show in Design Portfolio
                        </label>
                        <div className="flex flex-wrap items-center gap-1.5">
                          {/* Category first: the theme list + preview follow it instantly. */}
                          <select
                            value={portfolioActiveCat}
                            onChange={(e) => pickPortfolioCategory(e.target.value)}
                            title="Portfolio category"
                            className="px-2 py-1 text-[11px] font-bold border border-[#1D2B4F]/30 rounded-md bg-[#1D2B4F] text-white max-w-[190px]"
                          >
                            {portfolioThemeGroups.map((g) => (
                              <option key={g.key} value={g.key}>{g.label}</option>
                            ))}
                          </select>
                          <select
                            value={portfolioPreviewKey || ''}
                            onChange={(e) => pickPortfolioTheme(e.target.value)}
                            title="Portfolio theme"
                            className="px-2 py-1 text-[11px] font-semibold border border-orange-200/80 rounded-md bg-white max-w-[190px]"
                          >
                            {portfolioThemes.map((t) => (
                              <option key={t.key} value={t.key}>{t.label}</option>
                            ))}
                            {portfolioPreviewKey && !portfolioThemes.some((t) => t.key === portfolioPreviewKey) && (
                              <option value={portfolioPreviewKey}>
                                {themes.find((t) => t.key === portfolioPreviewKey)?.label || portfolioPreviewKey}
                              </option>
                            )}
                          </select>
                          <button
                            type="button"
                            onClick={savePortfolio}
                            disabled={busy === 'portfolio'}
                            className="px-2.5 py-1 rounded-md bg-[#EE6330] text-white text-[10px] font-bold disabled:opacity-50"
                          >
                            {busy === 'portfolio' ? 'Saving…' : 'Save'}
                          </button>
                        </div>
                      </div>
                      {/* Instant preview of the picked category design, using this client's own data. */}
                      <div className="rounded-lg border border-orange-100 bg-white overflow-hidden">
                        <div className="flex items-center justify-between px-2 py-1 bg-white border-b border-orange-100">
                          <span className="text-[10px] font-bold text-[#1D2B4F] truncate">
                            {portfolioThemes.find((t) => t.key === portfolioPreviewKey)?.label ||
                              themes.find((t) => t.key === portfolioPreviewKey)?.label ||
                              portfolioPreviewKey || 'Preview'}
                            <span className="ml-1 font-medium text-gray-400">
                              · {portfolioThemeGroups.find((g) => g.key === portfolioActiveCat)?.label || portfolioActiveCat}
                            </span>
                          </span>
                          <a
                            href={themePreviewUrl(portfolioPreviewKey)}
                            target="_blank"
                            rel="noreferrer"
                            className="shrink-0 inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-[#1D2B4F] text-white text-[9px] font-bold"
                          >
                            <ExternalLink className="w-2.5 h-2.5" /> Open
                          </a>
                        </div>
                        {portfolioPreviewKey ? (
                          <ThemeLivePreview
                            key={portfolioPreviewKey}
                            src={themePreviewUrl(portfolioPreviewKey)}
                            title="Design portfolio preview"
                            height={340}
                          />
                        ) : null}
                      </div>
                      <p className="text-[10px] text-gray-500">
                        Selected clients appear live on the landing page portfolio with this theme preview.
                      </p>
                    </div>

                    {siteMode === 'ai' ? (
                      <AdminAiWebsiteBuilder
                        schoolId={selected.id}
                        website={selected.website}
                        themes={themes}
                        onWebsite={(next) => next && patchSelected({ website: { ...(selected.website || {}), ...next } })}
                        onPublished={() => load()}
                      />
                    ) : siteMode === 'pages' ? (
                      // Edit Theme — exactly the Website Themes → View flow:
                      // View opens the client's real website in its own tab with a
                      // floating Edit pill; Edit jumps straight into the panels.
                      <div className="rounded-xl border border-orange-200 bg-white overflow-hidden">
                        <div className="flex items-center justify-between gap-2 px-2.5 py-1.5 bg-[#FFFDF9] border-b border-orange-100">
                          <div className="min-w-0">
                            <div className="text-[10px] font-bold text-[#1D2B4F] truncate">
                              Theme preview ·{' '}
                              {clientThemes.find((t) => t.key === site.theme_color)?.label ||
                                site.theme_label || site.theme_color}
                            </div>
                            <div className="text-[9px] text-gray-400 truncate">
                              View opens the live site in a tab — Edit edits every panel.
                            </div>
                          </div>
                          <div className="flex shrink-0 items-center gap-1">
                            <button
                              type="button"
                              onClick={() =>
                                window.open(`/admin/client-site/${selected.id}`, '_blank', 'noopener')
                              }
                              className="inline-flex items-center gap-1 px-2 py-1 rounded-md border border-orange-200 text-[9px] font-bold text-gray-600"
                            >
                              <ExternalLink className="w-3 h-3" /> View
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                window.open(`/admin/client-site/${selected.id}?edit=1`, '_blank', 'noopener')
                              }
                              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-[#EE6330] text-white text-[9px] font-bold"
                            >
                              <PenSquare className="w-3 h-3" /> Edit
                            </button>
                          </div>
                        </div>
                        <ThemeLivePreview
                          src={themePreviewUrl(site.theme_color)}
                          title="Client theme preview"
                          height={620}
                        />
                      </div>
                    ) : (
                    <div className="space-y-3">
                    {/* Status + brand colour strip */}
                    <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-orange-100 bg-[#FFFDF9] px-3 py-2">
                      <button
                        type="button"
                        onClick={() => setSite((s) => ({ ...s, is_published: !s.is_published }))}
                        className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-[11px] font-semibold ${
                          site.is_published
                            ? 'bg-emerald-600 text-white'
                            : 'border border-gray-300 text-gray-600 bg-white'
                        }`}
                      >
                        <Power className="w-3 h-3" /> {site.is_published ? 'Published' : 'Draft'}
                      </button>
                      <div className="flex items-center gap-1.5">
                        <span className="text-[10px] font-bold uppercase tracking-wide text-gray-400">Accent</span>
                        {clientThemes.slice(0, 6).map((t) => (
                          <button
                            key={t.key}
                            type="button"
                            onClick={() => setSite((s) => ({ ...s, theme_color: t.key }))}
                            title={t.label}
                            className={`w-5 h-5 rounded-full border-2 ${
                              site.theme_color === t.key ? 'border-[#1D2B4F]' : 'border-transparent'
                            }`}
                            style={{ backgroundColor: t.swatch || '#888' }}
                          />
                        ))}
                        <input
                          type="color"
                          value={
                            clientThemes.find((t) => t.key === site.theme_color)?.swatch ||
                            resolveThemeHex(site.theme_color)
                          }
                          onChange={(e) => setSite((s) => ({ ...s, theme_color: e.target.value }))}
                          className="w-6 h-6 rounded cursor-pointer border border-orange-200 bg-transparent"
                        />
                      </div>
                    </div>

                    {/* ---- THEME SELECTOR ---- */}
                    <div>
                      <div className="flex items-center justify-between gap-2 mb-2">
                        <div className="text-[10px] font-bold uppercase tracking-wide text-gray-400">
                          Theme · serving {clientThemes.find((t) => t.key === site.theme_color)?.label || site.theme_label || site.theme_color || '—'}
                        </div>
                        <div className="flex items-center gap-3">
                          <select
                            value={themeScope}
                            onChange={(e) => setThemeScope(e.target.value)}
                            className="px-2 py-1 text-[10px] font-semibold border border-orange-200 rounded-md bg-white max-w-[190px]"
                            title="Show portfolio designs from"
                          >
                            <option value="">{clientCategoryLabel} designs</option>
                            <option value="all">All categories</option>
                            {CATS().filter((c) => c.id !== clientCategory).map((c) => (
                              <option key={c.id} value={c.id}>
                                {c.label}
                              </option>
                            ))}
                          </select>
                          <label className="inline-flex items-center gap-1.5 text-[10px] font-semibold text-gray-500">
                            <input
                              type="checkbox"
                              checked={showInactiveThemes}
                              onChange={(e) => setShowInactiveThemes(e.target.checked)}
                              className="accent-[#EE6330]"
                            />
                            Inactive
                          </label>
                        </div>
                      </div>
                      <div className="mb-1.5 text-[10px] text-gray-500">
                        {themeCategoryLabel} · {clientThemes.filter((t) => showInactiveThemes || t.is_active || t.key === site.theme_color).length} designs
                      </div>

                      {/* Applied-theme live site: applying any design repaints this
                          frame instantly — no save/reload needed. */}
                      <div className="mb-2 rounded-xl border border-orange-200 bg-white overflow-hidden">
                        <div className="flex items-center justify-between gap-2 px-2.5 py-1.5 bg-[#FFFDF9] border-b border-orange-100">
                          <div className="min-w-0">
                            <div className="text-[10px] font-bold text-[#1D2B4F] truncate">
                              Live client website ·{' '}
                              {clientThemes.find((t) => t.key === site.theme_color)?.label || site.theme_color}
                            </div>
                            <div className="text-[9px] text-gray-400 truncate">
                              Applying a design updates this frame + the published site immediately.
                            </div>
                          </div>
                          <a
                            href={themePreviewUrl(site.theme_color)}
                            target="_blank"
                            rel="noreferrer"
                            className="shrink-0 inline-flex items-center gap-1 px-2 py-1 rounded-md bg-[#1D2B4F] text-white text-[9px] font-bold"
                          >
                            <ExternalLink className="w-3 h-3" /> Open
                          </a>
                        </div>
                        <ThemeLivePreview
                          src={themePreviewUrl(site.theme_color)}
                          title="Live client website — applied theme"
                          height={520}
                        />
                      </div>

                      <div className="grid grid-cols-2 xl:grid-cols-3 gap-2.5">
                        {clientThemes
                          .filter((t) => showInactiveThemes || t.is_active || t.key === site.theme_color)
                          .map((t) => {
                            const active = (site.theme_color || '') === t.key;
                            const prevSrc = themePreviewUrl(t.key);
                            return (
                              <div
                                key={t.key}
                                className={`rounded-lg border overflow-hidden ${
                                  active ? 'border-[#EE6330] ring-1 ring-[#EE6330]' : 'border-gray-200'
                                }`}
                              >
                                <div className="relative bg-gray-100">
                                  <ThemeLivePreview src={prevSrc} title={t.label} height={460} />
                                  <span
                                    className="absolute top-1.5 left-1.5 w-2.5 h-2.5 rounded-full border border-white shadow"
                                    style={{ backgroundColor: t.swatch || '#888' }}
                                  />
                                  {active && (
                                    <span className="absolute top-1.5 right-1.5 px-1.5 py-0.5 rounded bg-[#EE6330] text-white text-[8px] font-bold">
                                      LIVE
                                    </span>
                                  )}
                                </div>
                                <div className="flex items-center gap-1 px-2 py-1.5">
                                  <div className="min-w-0 flex-1">
                                    <div className="text-[10px] font-bold text-[#1D2B4F] truncate">{t.label}</div>
                                    <div className="text-[8px] text-gray-400 uppercase">{t.source === 'ai' ? 'AI' : 'Classic'}</div>
                                  </div>
                                  <button
                                    type="button"
                                    onClick={() => applyTheme(t.key)}
                                    disabled={busy === 'theme' || active}
                                    className="px-2 py-1 rounded text-[9px] font-bold bg-[#1D2B4F] text-white disabled:opacity-40"
                                  >
                                    {active ? 'Applied' : 'Apply'}
                                  </button>
                                  <a
                                    href={prevSrc}
                                    target="_blank"
                                    rel="noreferrer"
                                    title="Preview"
                                    className="p-1 rounded border border-orange-200 text-gray-500"
                                  >
                                    <ExternalLink className="w-3 h-3" />
                                  </a>
                                </div>
                              </div>
                            );
                          })}
                      </div>
                    </div>

                    {/* ---- GALLERY LIMITS ---- */}
                    <div className="flex flex-wrap items-center gap-3 rounded-xl border border-orange-100 bg-[#FFFDF9] px-3 py-2">
                      <div className="text-[10px] font-bold uppercase tracking-wide text-gray-400">
                        Gallery limits
                      </div>
                      <label className="flex items-center gap-1.5 text-[10px] font-semibold text-gray-600">
                        Photos
                        <input
                          type="number"
                          min={1}
                          max={50}
                          value={site.gallery_photo_limit ?? 50}
                          onChange={(e) => setSite((s) => ({ ...s, gallery_photo_limit: e.target.value }))}
                          className="w-14 px-2 py-1 text-[11px] border border-orange-200/80 rounded-md"
                        />
                      </label>
                      <label className="flex items-center gap-1.5 text-[10px] font-semibold text-gray-600">
                        Videos
                        <input
                          type="number"
                          min={1}
                          max={50}
                          value={site.gallery_video_limit ?? 50}
                          onChange={(e) => setSite((s) => ({ ...s, gallery_video_limit: e.target.value }))}
                          className="w-14 px-2 py-1 text-[11px] border border-orange-200/80 rounded-md"
                        />
                      </label>
                      <button
                        type="button"
                        onClick={saveGalleryLimits}
                        disabled={busy === 'limits'}
                        className="ml-auto px-2.5 py-1 rounded-md bg-[#1D2B4F] text-white text-[10px] font-bold disabled:opacity-50"
                      >
                        {busy === 'limits' ? 'Saving…' : 'Save'}
                      </button>
                    </div>

                    {/* ---- GALLERY & VIDEOS ---- */}
                    <div className="rounded-xl border border-orange-200 bg-white p-2.5 space-y-2">
                      <div className="flex items-center justify-between gap-2">
                        <div className="text-[10px] font-bold uppercase tracking-wide text-gray-400 flex items-center gap-1.5">
                          <Video className="w-3 h-3 text-[#EE6330]" /> Videos
                        </div>
                      </div>
                      <WebsiteVideoManager
                        website={selected?.website}
                        adminSchoolId={selected.id}
                        onChange={(_videos, saved) => {
                          if (saved) patchSelected({ website: { ...(selected.website || {}), ...saved } });
                        }}
                        compact
                      />
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                      <button
                        type="button"
                        onClick={saveSite}
                        disabled={busy === 'site'}
                        className="ml-auto inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#1D2B4F] hover:bg-[#2a3d6e] text-white text-[11px] font-semibold disabled:opacity-50"
                      >
                        {busy === 'site' ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : null}
                        Apply Theme &amp; Publish
                      </button>
                    </div>
                    </div>
                    )}
                  </div>
                )}

                {pane === 'domain' && (
                  <ClientDomainPanel
                    schoolId={selected.id}
                    category={selected.category || selected.business_category || 'school'}
                    website={selected.website}
                    onWebsiteChange={(patch) =>
                      patchSelected({ website: { ...(selected.website || {}), ...patch } })
                    }
                  />
                )}

                {/* Legacy inline pane, kept for one release as a rollback path.
                    Unreachable: no nav entry sets 'domain-legacy'. */}
                {pane === 'domain-legacy' && (
                  <div className="space-y-3">
                    {/* ---- WHERE THIS WEBSITE OPENS ---- */}
                    <div className="rounded-xl border border-orange-100 bg-white p-3 space-y-2">
                      <div className="flex items-center justify-between gap-2">
                        <div className="text-[10px] font-bold uppercase tracking-wide text-gray-400 flex items-center gap-1.5">
                          <Globe className="w-3 h-3 text-[#EE6330]" /> Where this opens
                        </div>
                        {openSiteUrl && (
                          <a
                            href={openSiteUrl}
                            target="_blank"
                            rel="noreferrer"
                            className="inline-flex items-center gap-1 px-2 py-1 rounded-md bg-[#1D2B4F] text-white text-[10px] font-semibold"
                          >
                            <ExternalLink className="w-3 h-3" /> View site
                          </a>
                        )}
                      </div>
                      <div className="space-y-1.5">
                        {domainTargets.map((t) => (
                          <div
                            key={t.id}
                            className={`flex items-center justify-between gap-2 rounded-lg border px-2.5 py-1.5 ${
                              t.active ? 'border-emerald-300 bg-emerald-50' : 'border-gray-200 bg-white'
                            }`}
                          >
                            <div className="min-w-0">
                              <div className="text-[9px] font-bold uppercase tracking-wide text-gray-400">{t.label}</div>
                              <div className="font-mono text-[10px] text-[#1D2B4F] truncate">
                                {t.url || '— not configured'}
                              </div>
                            </div>
                            <div className="flex items-center gap-1 shrink-0">
                              {t.active && (
                                <span className="text-[8px] font-bold px-1.5 py-0.5 rounded bg-emerald-600 text-white">
                                  USING
                                </span>
                              )}
                              {t.url ? (
                                <>
                                  <button
                                    type="button"
                                    onClick={() => copyText(t.url)}
                                    className="p-1 rounded border border-orange-200 text-gray-500 hover:text-[#EE6330]"
                                  >
                                    <Copy className="w-3 h-3" />
                                  </button>
                                  <a
                                    href={t.url}
                                    target="_blank"
                                    rel="noreferrer"
                                    className="p-1 rounded border border-orange-200 text-gray-500 hover:text-[#EE6330]"
                                  >
                                    <ExternalLink className="w-3 h-3" />
                                  </a>
                                </>
                              ) : (
                                <span className="text-[9px] text-gray-400">pending</span>
                              )}
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>

                    {/* ---- SUBDOMAIN + SLUG ---- */}
                    <div className="rounded-xl border border-orange-100 bg-white p-3 space-y-2">
                      <div className="flex items-center justify-between gap-2">
                        <div className="text-[10px] font-bold uppercase tracking-wide text-gray-400 flex items-center gap-1.5">
                          <Globe className="w-3 h-3 text-[#EE6330]" /> Subdomain &amp; slug
                        </div>
                        <div className="flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => copyText(`https://${site.slug || 'school'}.${site.root_domain || hosting.root_domain}`)}
                            title="Copy subdomain"
                            className="p-1 rounded border border-orange-200 text-gray-500 hover:text-[#EE6330]"
                          >
                            <Copy className="w-3 h-3" />
                          </button>
                          <a
                            href={`${hosting.scheme || 'https'}://${site.slug || 'school'}.${site.root_domain || hosting.root_domain}`}
                            target="_blank"
                            rel="noreferrer"
                            title="Open subdomain"
                            className="p-1 rounded bg-[#1D2B4F] text-white"
                          >
                            <ExternalLink className="w-3 h-3" />
                          </a>
                        </div>
                      </div>
                      <div className="flex items-center rounded-lg border border-orange-200 overflow-hidden">
                        <input
                          value={site.slug || ''}
                          onChange={(e) =>
                            setSite((s) => ({
                              ...s,
                              slug: String(e.target.value).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, ''),
                            }))
                          }
                          placeholder="gd-school"
                          className="flex-1 px-2 py-1.5 text-xs font-mono focus:outline-none"
                        />
                        <span className="px-2 py-1.5 bg-gray-50 text-[11px] text-gray-500 font-mono border-l border-orange-100">
                          .{site.root_domain || hosting.root_domain}
                        </span>
                      </div>
                      <div className="flex items-center justify-between gap-2 text-[10px] text-gray-500">
                        <span className="font-mono truncate">
                          /{sitePrefix(site.category)}/{site.slug || 'slug'}
                        </span>
                        <span className={`font-semibold ${site.is_published ? 'text-emerald-600' : 'text-amber-600'}`}>
                          {site.is_published ? 'Live' : 'Draft'}
                        </span>
                      </div>
                    </div>

                    {/* ================= DOMAINS TABLE ================= */}
                    <div className="rounded-xl border border-orange-100 bg-white overflow-hidden">
                      <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 border-b border-orange-100/70">
                        <div className="text-[10px] font-bold uppercase tracking-wide text-gray-400 flex items-center gap-1.5">
                          <Globe className="w-3 h-3 text-[#EE6330]" /> Domains
                        </div>
                        <button
                          type="button"
                          onClick={verifyDns}
                          disabled={busy === 'verify' || !normalizeDomainInput(site.custom_domain)}
                          className="inline-flex items-center gap-1 px-2 py-1 rounded-md border border-orange-200 text-[10px] font-semibold text-[#1D2B4F] hover:bg-[#FFF7ED] disabled:opacity-40"
                        >
                          <RefreshCw className={`w-3 h-3 ${busy === 'verify' ? 'animate-spin' : ''}`} /> Re-check DNS
                        </button>
                        <button
                          type="button"
                          onClick={autoApplyDns}
                          disabled={busy === 'autoapply' || !normalizeDomainInput(site.custom_domain)}
                          title="Write these records straight into the client's Hostinger zone"
                          className="inline-flex items-center gap-1 px-2 py-1 rounded-md bg-[#EE6330] text-white text-[10px] font-semibold hover:bg-[#d95526] disabled:opacity-40"
                        >
                          <Wand2 className={`w-3 h-3 ${busy === 'autoapply' ? 'animate-pulse' : ''}`} />
                          {busy === 'autoapply' ? 'Configuring…' : 'Auto-configure DNS'}
                        </button>
                        <button
                          type="button"
                          onClick={syncAllMappings}
                          disabled={busy === 'sync'}
                          title="Register every client domain with the hosting provider (managed SSL)"
                          className="inline-flex items-center gap-1 px-2 py-1 rounded-md border border-orange-200 text-[10px] font-semibold text-[#1D2B4F] hover:bg-[#FFF7ED] disabled:opacity-40"
                        >
                          <ShieldCheck className={`w-3 h-3 ${busy === 'sync' ? 'animate-pulse' : ''}`} /> Sync hosting
                        </button>
                      </div>
                      <table className="w-full text-left">
                        <thead>
                          <tr className="bg-gray-50 text-[9px] font-bold uppercase tracking-wide text-gray-400">
                            <th className="px-3 py-1.5 font-bold">Domain</th>
                            <th className="px-2 py-1.5 font-bold w-[104px]">Type</th>
                            <th className="px-2 py-1.5 font-bold w-[136px]">Status</th>
                            <th className="px-2 py-1.5 font-bold w-[78px] text-right">Actions</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-orange-50">
                          {domainRows.map((r) => (
                            <tr key={r.key}>
                              <td className="px-3 py-2">
                                {r.domain ? (
                                  <span className="font-mono text-[11px] text-[#1D2B4F] break-all">{r.domain}</span>
                                ) : (
                                  <span className="text-[10px] text-gray-400 italic">{r.placeholder}</span>
                                )}
                              </td>
                              <td className="px-2 py-2 text-[10px] text-gray-500 whitespace-nowrap">{r.type}</td>
                              <td className="px-2 py-2">
                                <span className={`inline-block px-1.5 py-0.5 rounded border text-[9px] font-bold whitespace-nowrap ${r.badge}`}>
                                  {r.status}
                                </span>
                              </td>
                              <td className="px-2 py-2">
                                <div className="flex items-center justify-end gap-1">
                                  {r.domain && (
                                    <button
                                      type="button"
                                      onClick={() => copyText(r.url || r.domain)}
                                      title="Copy"
                                      className="p-1 rounded border border-orange-100 text-gray-400 hover:text-[#EE6330]"
                                    >
                                      <Copy className="w-3 h-3" />
                                    </button>
                                  )}
                                  {r.url && (
                                    <a
                                      href={r.url}
                                      target="_blank"
                                      rel="noreferrer"
                                      title="Open"
                                      className="p-1 rounded border border-orange-100 text-gray-400 hover:text-[#EE6330]"
                                    >
                                      <ExternalLink className="w-3 h-3" />
                                    </a>
                                  )}
                                  {r.key === 'custom' && r.domain && (
                                    <button
                                      type="button"
                                      onClick={removeDomain}
                                      disabled={busy === 'dns'}
                                      title="Remove"
                                      className="p-1 rounded border border-orange-100 text-gray-400 hover:text-rose-600 disabled:opacity-40"
                                    >
                                      <Trash2 className="w-3 h-3" />
                                    </button>
                                  )}
                                </div>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                      <div className="flex flex-col sm:flex-row gap-2 px-3 py-2 border-t border-orange-100/70 bg-[#FFFDF9]">
                        <input
                          value={site.custom_domain || ''}
                          onChange={(e) =>
                            setSite((s) => ({
                              ...s,
                              custom_domain: e.target.value.trim().toLowerCase(),
                              domain_status: e.target.value.trim() ? s.domain_status || 'pending_dns' : 'none',
                            }))
                          }
                          placeholder="school.edu.in"
                          className="flex-1 px-2.5 py-1.5 text-[11px] font-mono bg-white border border-orange-200/80 rounded-md focus:outline-none focus:border-[#F59E0B]"
                        />
                        <button
                          type="button"
                          onClick={saveDns}
                          disabled={busy === 'dns' || !normalizeDomainInput(site.custom_domain)}
                          className="px-3 py-1.5 rounded-md bg-[#EE6330] hover:bg-[#d95526] text-white text-[10px] font-semibold disabled:opacity-40 inline-flex items-center justify-center gap-1"
                        >
                          {busy === 'dns' ? <Loader2 className="w-3 h-3 animate-spin" /> : null} Add domain
                        </button>
                      </div>
                    </div>

                    {/* ================= DNS RECORDS TABLE ================= */}
                    <div className="rounded-xl border border-orange-100 bg-white overflow-hidden">
                      <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 border-b border-orange-100/70">
                        <div className="text-[10px] font-bold uppercase tracking-wide text-gray-400 flex items-center gap-1.5">
                          <Globe className="w-3 h-3 text-[#EE6330]" /> DNS records
                        </div>
                        <button
                          type="button"
                          onClick={() => copyText(recordCopyText)}
                          disabled={!dnsRecords.length}
                          className="text-[10px] font-semibold text-[#EE6330] hover:underline disabled:opacity-40"
                        >
                          Copy all
                        </button>
                      </div>

                      {dnsRecords.length === 0 ? (
                        <p className="px-3 py-3 text-[10px] text-gray-500">
                          Type the client&apos;s domain above (e.g. kumartax.com) — the exact records appear here instantly.
                        </p>
                      ) : (
                        <table className="w-full text-left">
                          <thead>
                            <tr className="bg-gray-50 text-[9px] font-bold uppercase tracking-wide text-gray-400">
                              <th className="px-3 py-1.5 font-bold w-[62px]">Type</th>
                              <th className="px-2 py-1.5 font-bold w-[32%]">Name</th>
                              <th className="px-2 py-1.5 font-bold">Value</th>
                              <th className="px-2 py-1.5 font-bold w-[84px] text-right">Check</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-orange-50">
                            {dnsRecords.map((r) => {
                              const res = checkByKey[r.key];
                              // Multiple apex A rows share one check: mark each row
                              // by whether *that* IP answered, not the set result.
                              const rowOk = res
                                ? r.type === 'A'
                                  ? (res.found || []).includes(r.value)
                                  : res.ok
                                : null;
                              return (
                                <tr key={`${r.key}-${r.value}`}>
                                  <td className="px-3 py-2 font-mono text-[10px] font-bold text-[#1D2B4F]">{r.type}</td>
                                  <td className="px-2 py-2 font-mono text-[10px] text-gray-600 break-all">{r.host}</td>
                                  <td className="px-2 py-2 font-mono text-[10px] text-gray-600 break-all">{r.value}</td>
                                  <td className="px-2 py-2">
                                    <div className="flex items-center justify-end gap-1">
                                      {rowOk === null ? (
                                        <span className="text-[9px] text-gray-300">—</span>
                                      ) : (
                                        <span
                                          className={`text-[10px] font-bold ${rowOk ? 'text-emerald-600' : 'text-rose-500'}`}
                                          title={rowOk ? 'Correct' : 'Not matching yet'}
                                        >
                                          {rowOk ? 'Valid' : 'Invalid'}
                                        </span>
                                      )}
                                      <button
                                        type="button"
                                        onClick={() => copyText(r.value)}
                                        title="Copy value"
                                        className="p-0.5 text-gray-400 hover:text-[#EE6330]"
                                      >
                                        <Copy className="w-3 h-3" />
                                      </button>
                                    </div>
                                  </td>
                                </tr>
                              );
                            })}
                          </tbody>
                        </table>
                      )}

                      {site.custom_domain && dnsCheck?.checked_at && (
                        <div
                          className={`px-3 py-2 border-t text-[10px] flex flex-wrap items-center justify-between gap-1 ${
                            dnsCheck.ok
                              ? 'border-emerald-100 bg-emerald-50 text-emerald-800'
                              : 'border-amber-100 bg-amber-50 text-amber-800'
                          }`}
                        >
                          <span className="font-semibold">
                            {dnsCheck.ok
                              ? 'Domain valid — SSL active'
                              : dnsCheck.status === 'misconfigured'
                                ? 'Records found but values do not match'
                                : 'Waiting for DNS propagation'}
                          </span>
                          <span className="flex items-center gap-2 text-gray-500">
                            <span
                              title={dnsCheck.mapping?.message || dnsCheck.hosting?.problem || ''}
                              className={`px-1.5 py-0.5 rounded border font-bold ${
                                dnsCheck.mapping?.state === 'active'
                                  ? 'border-emerald-200 bg-white text-emerald-700'
                                  : dnsCheck.mapping?.state === 'provisioning'
                                    ? 'border-amber-200 bg-white text-amber-700'
                                    : dnsCheck.mapping?.state === 'error'
                                      ? 'border-rose-200 bg-white text-rose-600'
                                      : 'border-gray-200 bg-white text-gray-500'
                              }`}
                            >
                              {dnsCheck.mapping?.state === 'active'
                                ? 'SSL live'
                                : dnsCheck.mapping?.state === 'provisioning'
                                  ? 'SSL provisioning'
                                  : dnsCheck.mapping?.state === 'error'
                                    ? 'Mapping error'
                                    : dnsCheck.mapping?.state === 'manual'
                                      ? 'Mapping manual'
                                      : 'Not mapped'}
                            </span>
                            checked {new Date(dnsCheck.checked_at).toLocaleTimeString()} · {dnsCheck.elapsed_ms} ms
                          </span>
                        </div>
                      )}
                    </div>

                    {/* ================= PLATFORM SUBDOMAIN TABLE ================= */}
                    <div className="rounded-xl border border-orange-100 bg-white overflow-hidden">
                      <div className="px-3 py-2 border-b border-orange-100/70 text-[10px] font-bold uppercase tracking-wide text-gray-400 flex items-center gap-1.5">
                        <Globe className="w-3 h-3 text-[#EE6330]" /> Subdomain on {site.root_domain || hosting.root_domain}
                      </div>
                      <table className="w-full text-left">
                        <thead>
                          <tr className="bg-gray-50 text-[9px] font-bold uppercase tracking-wide text-gray-400">
                            <th className="px-3 py-1.5 font-bold w-[62px]">Type</th>
                            <th className="px-2 py-1.5 font-bold w-[32%]">Name</th>
                            <th className="px-2 py-1.5 font-bold">Value</th>
                            <th className="px-2 py-1.5 font-bold w-[44px] text-right" />
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-orange-50">
                          {[
                            { host: site.slug || 'kumar-tax', note: 'this client' },
                            { host: '*', note: 'all future clients' },
                          ].map((r) => {
                            const value = dnsInfo?.target || '';
                            return (
                              <tr key={r.host}>
                                <td className="px-3 py-2 font-mono text-[10px] font-bold text-[#1D2B4F]">CNAME</td>
                                <td className="px-2 py-2 font-mono text-[10px] text-gray-600 break-all">
                                  {r.host}
                                  <span className="ml-1.5 font-sans text-[9px] text-gray-400">{r.note}</span>
                                </td>
                                <td className="px-2 py-2 font-mono text-[10px] text-gray-600 break-all">{value}</td>
                                <td className="px-2 py-2 text-right">
                                  <button
                                    type="button"
                                    onClick={() => copyText(`CNAME\t${r.host}\t${value}`)}
                                    title="Copy"
                                    className="p-0.5 text-gray-400 hover:text-[#EE6330]"
                                  >
                                    <Copy className="w-3 h-3" />
                                  </button>
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                      <ul className="px-3 py-2 border-t border-orange-100/70 text-[10px] text-gray-500 space-y-0.5">
                        <li>• Subdomains point at the same Google target as mapped custom domains.</li>
                        <li>• Wildcard <span className="font-mono">*</span> covers every future client in one record; the apex still needs its own <span className="font-mono">@</span> + <span className="font-mono">www</span>.</li>
                        <li>• Each client subdomain must be registered as a mapping before it serves traffic — custom domains already are (automatic on save).</li>
                        <li>• No TXT ownership record is needed for subdomains of your own root domain.</li>
                      </ul>
                    </div>

                    <div className="flex items-center justify-end gap-2 pt-1">
                      <button
                        type="button"
                        onClick={saveSite}
                        disabled={busy === 'site'}
                        className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#1D2B4F] hover:bg-[#2a3d6e] text-white text-[11px] font-semibold disabled:opacity-50"
                      >
                        {busy === 'site' ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : null}
                        Save Domain Settings
                      </button>
                    </div>
                  </div>
                )}


                {pane === 'users' && (
                  <div className="space-y-2.5">
                    <div className="flex items-center justify-between">
                      <div className="text-[10px] font-bold uppercase tracking-wide text-gray-400">
                        {selected.users.length} accounts
                      </div>
                      <button
                        type="button"
                        onClick={() =>
                          setUserForm({
                            name: '',
                            email: '',
                            password: '',
                            phone: '',
                            subject: '',
                            role_label: staffMeta?.default_role || '',
                            role_id: null,
                            permission_codes:
                              (staffMeta?.presets || {})[staffMeta?.default_role] || [],
                          })
                        }
                        className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-[#1D2B4F] text-white text-[11px] font-semibold"
                      >
                        <UserPlus className="w-3 h-3" /> Add User
                      </button>
                    </div>

                    <div className="rounded-xl border border-orange-100 overflow-hidden divide-y divide-orange-50">
                      {selected.users.map((u) => (
                        <div key={u.user_key} className="px-3 py-2 flex flex-wrap items-center gap-2">
                          <div className="min-w-0 flex-1">
                            <div className="text-xs font-semibold text-[#1D2B4F] truncate">
                              {u.name}
                              {u.is_owner && (
                                <span className="ml-1 text-[9px] px-1 py-0.5 rounded bg-amber-50 text-amber-700 font-bold">
                                  OWNER
                                </span>
                              )}
                            </div>
                            <div className="text-[10px] text-gray-500 truncate">
                              {u.email}
                              {u.phone ? ` · ${u.phone}` : ''} · {u.department || 'General'}
                            </div>
                          </div>
                          {u.is_owner ? (
                            <span className="text-[10px] font-semibold text-gray-500">Owner</span>
                          ) : (
                            <>
                              <select
                                value={
                                  u.role_id
                                    ? `role:${u.role_id}`
                                    : `preset:${u.designation || staffMeta?.default_role || ''}`
                                }
                                onChange={(e) => changeUserRole(u, e.target.value)}
                                className="px-2 py-1 text-[10px] border border-orange-200/80 rounded-lg bg-white"
                              >
                                {staffRoleOptions.length === 0 && (
                                  <option value="">{u.designation_label || 'Role'}</option>
                                )}
                                {staffRoleGroups.map((group) => (
                                  <optgroup key={group.label} label={group.label}>
                                    {group.options.map((r) => (
                                      <option key={r.value} value={r.value}>
                                        {r.label}
                                      </option>
                                    ))}
                                  </optgroup>
                                ))}
                              </select>
                              <button
                                type="button"
                                onClick={() => toggleUser(u)}
                                className={`px-2 py-1 rounded-lg text-[10px] font-semibold ${
                                  u.is_active
                                    ? 'bg-emerald-50 text-emerald-700'
                                    : 'bg-rose-50 text-rose-700'
                                }`}
                              >
                                {u.is_active ? 'Active' : 'Disabled'}
                              </button>
                              <button
                                type="button"
                                onClick={() => setEditUser({ ...u, subject: u.subject ?? u.department ?? '', password: '' })}
                                title="Edit name, phone, designation"
                                className="p-1 rounded-lg text-gray-400 hover:text-[#1D2B4F] hover:bg-[#FFF7ED]"
                              >
                                <Pencil className="w-3 h-3" />
                              </button>
                              <button
                                type="button"
                                onClick={() => resetUserPassword(u)}
                                title="Reset password"
                                className="p-1 rounded-lg text-gray-400 hover:text-[#EE6330] hover:bg-[#FFF7ED]"
                              >
                                <KeyRound className="w-3 h-3" />
                              </button>
                              <button
                                type="button"
                                onClick={() => deleteUser(u)}
                                className="p-1 rounded-lg text-gray-400 hover:text-rose-600 hover:bg-rose-50"
                              >
                                <Trash2 className="w-3 h-3" />
                              </button>
                            </>
                          )}
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            </div>
              </div>
            </div>
          )}
        </div>
      )}

      {/* New Client modal */}
      {newOpen && (
        <div className="fixed inset-0 z-[70] bg-black/40 flex items-center justify-center p-4">
          <form
            onSubmit={createClient}
            className="bg-white rounded-2xl shadow-xl w-full max-w-5xl p-5 space-y-3 max-h-[92vh] overflow-y-auto"
          >
            <div className="flex items-center justify-between">
              <div>
                <div className="text-sm font-bold text-[#1D2B4F]">{catMeta.title}</div>
                <div className="text-[10px] text-gray-500">{catMeta.subtitle}</div>
              </div>
              <button type="button" onClick={() => setNewOpen(false)} className="text-gray-400 hover:text-gray-700">
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Business category — decides starter content, leader block and review wording */}
            <div className="rounded-xl border border-orange-200 bg-[#FFFDF9] p-2.5">
              <div className="text-[10px] font-bold uppercase tracking-wide text-[#c2461c]">
                Business Category · drives content, leader &amp; reviews
              </div>
              <div className="mt-1.5 flex flex-wrap gap-1.5">
                {CATS().map((c) => {
                  const active = newCategory === c.id;
                  return (
                    <button
                      key={c.id}
                      type="button"
                      onClick={() => pickNewCategory(c.id)}
                      title={c.hint}
                      className={`px-2.5 py-1 rounded-lg border text-[11px] font-semibold transition ${
                        active
                          ? 'border-[#EE6330] bg-[#FFF3EA] text-[#c2461c] ring-1 ring-[#EE6330]'
                          : 'border-orange-200 bg-white text-gray-600 hover:border-[#F59E0B]'
                      }`}
                    >
                      {c.label}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              {/* LEFT: data */}
              <div className="space-y-3">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              {[
                ['school_name', catMeta.name, catMeta.namePh],
                ['owner_name', catMeta.owner, catMeta.ownerPh],
                ['email', 'Owner Login Email *', catMeta.emailPh],
                ['phone', 'Phone', '9811004401'],
                ['city', 'City', 'New Delhi'],
                ['password', 'Password (optional)', 'auto-generated'],
              ].map(([key, label, ph]) => (
                <label key={key} className="block">
                  <span className="text-[10px] font-bold uppercase tracking-wide text-gray-500">{label}</span>
                  <input
                    value={newForm[key] || ''}
                    onChange={(e) => setNewForm((f) => ({ ...f, [key]: e.target.value }))}
                    placeholder={ph}
                    className="mt-1 w-full px-3 py-2 text-xs border border-orange-200/80 rounded-lg focus:outline-none focus:border-[#F59E0B]"
                  />
                </label>
              ))}
              {catMeta.edu && (
                <label className="block">
                  <span className="text-[10px] font-bold uppercase tracking-wide text-gray-500">Board</span>
                  <select
                    value={newForm.board}
                    onChange={(e) => setNewForm((f) => ({ ...f, board: e.target.value }))}
                    className="mt-1 w-full px-3 py-2 text-xs border border-orange-200/80 rounded-lg bg-white"
                  >
                    {BOARDS.map((b) => (
                      <option key={b} value={b}>
                        {b}
                      </option>
                    ))}
                  </select>
                </label>
              )}
            </div>

            {/* Website & hosting */}
            <div className="rounded-xl border border-orange-200 bg-[#FFFDF9] p-3 space-y-2">
              <div className="flex items-center justify-between">
                <div className="text-[10px] font-bold uppercase tracking-wide text-[#c2461c]">Website &amp; hosting</div>
                <label className="inline-flex items-center gap-1.5 text-[10px] font-bold text-gray-600">
                  <input
                    type="checkbox"
                    checked={!!newForm.publish}
                    onChange={(e) => setNewForm((f) => ({ ...f, publish: e.target.checked }))}
                    className="accent-[#EE6330]"
                  />
                  Publish instantly
                </label>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <label className="block">
                  <span className="text-[10px] font-bold uppercase tracking-wide text-gray-500">Subdomain</span>
                  <div className="mt-1 flex items-center rounded-lg border border-orange-200 bg-white overflow-hidden">
                    <input
                      value={newForm.slug}
                      onChange={(e) => setNewForm((f) => ({ ...f, slug: slugify(e.target.value) }))}
                      placeholder={slugify(newForm.school_name) || 'gd-school'}
                      className="flex-1 min-w-0 px-2 py-2 text-xs focus:outline-none"
                    />
                    <span className="px-2 text-[10px] font-mono text-gray-500 border-l border-orange-100">.{hosting.root_domain}</span>
                  </div>
                </label>
                <label className="block">
                  <span className="text-[10px] font-bold uppercase tracking-wide text-gray-500">Brand name</span>
                  <input
                    value={newForm.brand_name}
                    onChange={(e) => setNewForm((f) => ({ ...f, brand_name: e.target.value }))}
                    placeholder={newForm.school_name || 'Same as business name'}
                    className="mt-1 w-full px-3 py-2 text-xs border border-orange-200 rounded-lg"
                  />
                </label>
                <label className="block">
                  <span className="text-[10px] font-bold uppercase tracking-wide text-gray-500">Tagline</span>
                  <input
                    value={newForm.tagline}
                    onChange={(e) => setNewForm((f) => ({ ...f, tagline: e.target.value }))}
                    placeholder="Inspiring excellence since 1998"
                    className="mt-1 w-full px-3 py-2 text-xs border border-orange-200 rounded-lg"
                  />
                </label>
                <label className="block sm:col-span-2">
                  <span className="text-[10px] font-bold uppercase tracking-wide text-gray-500">{catMeta.address}</span>
                  <input
                    value={newForm.address}
                    onChange={(e) => setNewForm((f) => ({ ...f, address: e.target.value }))}
                    placeholder="Road, Village, Tehsil, District, State, PIN"
                    className="mt-1 w-full px-3 py-2 text-xs border border-orange-200 rounded-lg"
                  />
                </label>
                <label className="block">
                  <span className="text-[10px] font-bold uppercase tracking-wide text-gray-500">{catMeta.classes}</span>
                  <input
                    value={newForm.classes_offered}
                    onChange={(e) => setNewForm((f) => ({ ...f, classes_offered: e.target.value }))}
                    placeholder={catMeta.classesPh}
                    className="mt-1 w-full px-3 py-2 text-xs border border-orange-200 rounded-lg"
                  />
                </label>
                <label className="block">
                  <span className="text-[10px] font-bold uppercase tracking-wide text-gray-500">{catMeta.hours}</span>
                  <input
                    value={newForm.school_hours}
                    onChange={(e) => setNewForm((f) => ({ ...f, school_hours: e.target.value }))}
                    placeholder={catMeta.hoursPh}
                    className="mt-1 w-full px-3 py-2 text-xs border border-orange-200 rounded-lg"
                  />
                </label>
                <div className="block sm:col-span-2">
                  <div className="flex items-center justify-between">
                    <span className="text-[10px] font-bold uppercase tracking-wide text-gray-500">
                      Social media links
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        setNewForm((f) => {
                          const links = f.social_links || [];
                          const used = new Set(links.map((l) => l.network));
                          const next = SOCIAL_NETWORKS.find((n) => !used.has(n.id)) || SOCIAL_NETWORKS[0];
                          return { ...f, social_links: [...links, { network: next.id, url: '' }] };
                        })
                      }
                      className="inline-flex items-center gap-1 px-2 py-1 rounded-lg border border-orange-300 text-[10px] font-bold text-[#c2461c] hover:bg-[#FFF3EA]"
                    >
                      <Plus className="w-3 h-3" /> Add link
                    </button>
                  </div>
                  {(newForm.social_links || []).length === 0 ? (
                    <p className="mt-1 text-[10px] text-gray-400">
                      No social links yet — use “Add link” for Facebook, Instagram, LinkedIn, Twitter/X, YouTube and more.
                    </p>
                  ) : (
                    <div className="mt-1 space-y-1.5">
                      {(newForm.social_links || []).map((link, idx) => {
                        const meta = SOCIAL_NETWORKS.find((n) => n.id === link.network) || SOCIAL_NETWORKS[0];
                        return (
                          <div key={idx} className="flex items-center gap-1.5">
                            <select
                              value={link.network}
                              onChange={(e) =>
                                setNewForm((f) => ({
                                  ...f,
                                  social_links: f.social_links.map((l, i) =>
                                    i === idx ? { ...l, network: e.target.value } : l
                                  ),
                                }))
                              }
                              className="w-28 shrink-0 px-2 py-2 text-[11px] border border-orange-200 rounded-lg bg-white"
                            >
                              {SOCIAL_NETWORKS.map((n) => (
                                <option key={n.id} value={n.id}>
                                  {n.label}
                                </option>
                              ))}
                            </select>
                            <input
                              value={link.url || ''}
                              onChange={(e) =>
                                setNewForm((f) => ({
                                  ...f,
                                  social_links: f.social_links.map((l, i) =>
                                    i === idx ? { ...l, url: e.target.value } : l
                                  ),
                                }))
                              }
                              placeholder={meta.ph}
                              className="flex-1 min-w-0 px-2 py-2 text-xs border border-orange-200 rounded-lg"
                            />
                            <button
                              type="button"
                              title="Remove link"
                              onClick={() =>
                                setNewForm((f) => ({
                                  ...f,
                                  social_links: f.social_links.filter((_, i) => i !== idx),
                                }))
                              }
                              className="p-1.5 rounded-lg text-gray-400 hover:text-rose-600 hover:bg-rose-50 shrink-0"
                            >
                              <X className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              </div>

              <div className="text-[10px] font-mono text-gray-500 break-all">
                {newForm.publish ? 'https://' : 'draft · '}
                <span className="text-[#c2461c]">
                  {newForm.slug || slugify(newForm.school_name) || 'gd-school'}.{hosting.root_domain}
                </span>
                {' · /'}{sitePrefix(newCategory)}/{newForm.slug || slugify(newForm.school_name) || 'gd-school'}
              </div>
            </div>
              </div>

              {/* RIGHT: theme picker + live preview of the real theme */}
              <div className="space-y-2">
                <div>
                  <div className="flex items-center justify-between gap-2">
                    <div className="text-[10px] font-bold uppercase tracking-wide text-[#c2461c]">
                      {CATS().find((c) => c.id === newCategory)?.label || 'Category'} themes
                    </div>
                    <label className="inline-flex items-center gap-1 text-[10px] font-bold text-gray-600">
                      <input
                        type="checkbox"
                        checked={newAllThemes}
                        onChange={(e) => setNewAllThemes(e.target.checked)}
                        className="accent-[#EE6330]"
                      />
                      All themes
                    </label>
                  </div>
                  {newThemeOptions.length === 0 ? (
                    <SkeletonLine w="w-40" h="h-3" className="mt-2" />
                  ) : (
                    <div className="mt-1.5 grid grid-cols-2 gap-2 max-h-[300px] overflow-y-auto pr-1">
                      {newThemeOptions.map((t) => {
                        const active = (newForm.theme_key || '') === t.key;
                        return (
                          <button
                            key={t.key}
                            type="button"
                            onClick={() => setNewForm((f) => ({ ...f, theme_key: t.key }))}
                            title={`${t.label} · ${CATS().find((c) => c.id === (t.category || 'school'))?.label || t.category}`}
                            className={`text-left rounded-lg border overflow-hidden transition ${
                              active
                                ? 'border-[#EE6330] ring-1 ring-[#EE6330] bg-[#FFF3EA]'
                                : 'border-orange-200 bg-white hover:border-[#F59E0B]'
                            }`}
                          >
                            <div className="relative bg-gray-100">
                              <ThemeLivePreview src={buildNewPreviewUrl(t.key)} title={t.label} height={620} />
                              <span
                                className="absolute top-1.5 left-1.5 w-2.5 h-2.5 rounded-full border border-white shadow"
                                style={{ backgroundColor: t.swatch || '#888' }}
                              />
                              {active && (
                                <span className="absolute top-1.5 right-1.5 px-1.5 py-0.5 rounded bg-[#EE6330] text-white text-[8px] font-bold">
                                  SELECTED
                                </span>
                              )}
                            </div>
                            <div className="px-2 py-1.5">
                              <div className="text-[10px] font-bold text-[#1D2B4F] truncate">{t.label}</div>
                              <div className="text-[8px] text-gray-400 uppercase">
                                {t.source === 'ai' ? 'AI design' : 'Portfolio design'}
                              </div>
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>

                <div className="rounded-xl border border-orange-200 overflow-hidden bg-white">
                  <div className="flex items-center justify-between px-2.5 py-1.5 bg-[#FFFDF9] border-b border-orange-100">
                    <span className="text-[10px] font-bold uppercase tracking-wide text-[#c2461c]">Live Theme Preview</span>
                    <a
                      href={newPreviewUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="text-[10px] font-bold text-[#EE6330] hover:underline"
                    >
                      Open full
                    </a>
                  </div>
                  <DebouncedThemePreview src={newPreviewUrl} title="New client website preview" height={1180} />
                </div>
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setNewOpen(false)}
                className="px-3 py-2 rounded-lg border border-gray-200 text-xs font-semibold text-gray-600"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={busy === 'create'}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#EE6330] hover:bg-[#d95526] text-white text-xs font-semibold disabled:opacity-50"
              >
                {busy === 'create' ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Plus className="w-3.5 h-3.5" />}
                Create Client
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Add user modal */}
      {userForm && (
        <div className="fixed inset-0 z-[70] bg-black/40 flex items-center justify-center p-4">
          <form
            onSubmit={createUser}
            className="bg-white rounded-2xl shadow-xl w-full max-w-md p-5 space-y-3"
          >
            <div className="flex items-center justify-between">
              <div className="text-sm font-bold text-[#1D2B4F]">Add User — {selected?.school_name}</div>
              <button type="button" onClick={() => setUserForm(null)} className="text-gray-400 hover:text-gray-700">
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              {[
                ['name', 'Full Name *', 'Neha Gupta'],
                ['email', 'Login Email *', 'neha@school.in'],
                ['password', 'Password *', 'min 6 chars'],
                ['phone', 'Phone', '9811004402'],
                ['subject', staffMeta?.role_field_label || 'Subject / Dept', 'Mathematics'],
              ].map(([key, label, ph]) => (
                <label key={key} className="block">
                  <span className="text-[10px] font-bold uppercase tracking-wide text-gray-500">{label}</span>
                  <input
                    value={userForm[key] || ''}
                    onChange={(e) => setUserForm((f) => ({ ...f, [key]: e.target.value }))}
                    placeholder={ph}
                    className="mt-1 w-full px-3 py-2 text-xs border border-orange-200/80 rounded-lg focus:outline-none focus:border-[#F59E0B]"
                  />
                </label>
              ))}
              <label className="block sm:col-span-2">
                <span className="text-[10px] font-bold uppercase tracking-wide text-gray-500">Role</span>
                <select
                  value={
                    userForm.role_id
                      ? `role:${userForm.role_id}`
                      : `preset:${userForm.role_label || staffMeta?.default_role || ''}`
                  }
                  onChange={(e) => {
                    const opt = staffRoleOptions.find((o) => o.value === e.target.value);
                    setUserForm((f) => ({
                      ...f,
                      role_id: opt?.roleId ?? null,
                      role_label: opt?.roleKey || '',
                      permission_codes: [...(opt?.codes || [])],
                    }));
                  }}
                  className="mt-1 w-full px-3 py-2 text-xs border border-orange-200/80 rounded-lg bg-white"
                >
                  {staffRoleGroups.map((group) => (
                    <optgroup key={group.label} label={group.label}>
                      {group.options.map((r) => (
                        <option key={r.value} value={r.value}>
                          {r.label}
                        </option>
                      ))}
                    </optgroup>
                  ))}
                </select>
              </label>
            </div>
            <StaffPermissionPicker
              rows={staffMeta?.permissions || []}
              value={userForm.permission_codes || []}
              onChange={(codes) => setUserForm((f) => ({ ...f, permission_codes: codes }))}
            />
            <div className="flex justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setUserForm(null)}
                className="px-3 py-2 rounded-lg border border-gray-200 text-xs font-semibold text-gray-600"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={busy === 'user'}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#1D2B4F] text-white text-xs font-semibold disabled:opacity-50"
              >
                {busy === 'user' ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <UserPlus className="w-3.5 h-3.5" />}
                Add User
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Edit user modal */}
      {editUser && (
        <div className="fixed inset-0 z-[70] bg-black/40 flex items-center justify-center p-4">
          <form
            onSubmit={saveUserEdit}
            className="bg-white rounded-2xl shadow-xl w-full max-w-md p-5 space-y-3"
          >
            <div className="flex items-center justify-between">
              <div>
                <div className="text-sm font-bold text-[#1D2B4F]">Edit User — {editUser.name}</div>
                <div className="text-[10px] text-gray-500">{editUser.email}</div>
              </div>
              <button type="button" onClick={() => setEditUser(null)} className="text-gray-400 hover:text-gray-700">
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              {[
                ['name', 'Full Name *', 'Neha Gupta'],
                ['phone', 'Phone', '9811004402'],
                ['subject', staffMeta?.role_field_label || 'Subject / Dept', 'Mathematics'],
                ['password', 'New Password (optional)', 'leave blank to keep'],
              ].map(([key, label, ph]) => (
                <label key={key} className="block">
                  <span className="text-[10px] font-bold uppercase tracking-wide text-gray-500">{label}</span>
                  <input
                    value={editUser[key] || ''}
                    onChange={(e) => setEditUser((f) => ({ ...f, [key]: e.target.value }))}
                    placeholder={ph}
                    className="mt-1 w-full px-3 py-2 text-xs border border-orange-200/80 rounded-lg focus:outline-none focus:border-[#F59E0B]"
                  />
                </label>
              ))}
              <label className="block sm:col-span-2">
                <span className="text-[10px] font-bold uppercase tracking-wide text-gray-500">Role</span>
                <select
                  value={
                    editUser.role_id
                      ? `role:${editUser.role_id}`
                      : `preset:${editUser.role_label || editUser.designation || staffMeta?.default_role || ''}`
                  }
                  onChange={(e) => {
                    const opt = staffRoleOptions.find((o) => o.value === e.target.value);
                    setEditUser((f) => ({
                      ...f,
                      role_id: opt?.roleId ?? null,
                      role_label: opt?.roleKey || '',
                      permission_codes: [...(opt?.codes || [])],
                    }));
                  }}
                  className="mt-1 w-full px-3 py-2 text-xs border border-orange-200/80 rounded-lg bg-white"
                >
                  {staffRoleGroups.map((group) => (
                    <optgroup key={group.label} label={group.label}>
                      {group.options.map((r) => (
                        <option key={r.value} value={r.value}>
                          {r.label}
                        </option>
                      ))}
                    </optgroup>
                  ))}
                </select>
              </label>
            </div>
            <StaffPermissionPicker
              rows={staffMeta?.permissions || []}
              value={editUser.permission_codes || []}
              onChange={(codes) => setEditUser((f) => ({ ...f, permission_codes: codes }))}
            />
            <div className="flex justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setEditUser(null)}
                className="px-3 py-2 rounded-lg border border-gray-200 text-xs font-semibold text-gray-600"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={busy === 'edituser'}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#1D2B4F] text-white text-xs font-semibold disabled:opacity-50"
              >
                {busy === 'edituser' ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Pencil className="w-3.5 h-3.5" />}
                Save Changes
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Credentials modal */}
      {credentials && (
        <div className="fixed inset-0 z-[80] bg-black/40 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl shadow-xl w-full max-w-md p-5 space-y-3">
            <div className="flex items-center justify-between">
              <div className="text-sm font-bold text-[#1D2B4F] flex items-center gap-1.5">
                <Mail className="w-4 h-4 text-[#EE6330]" /> {credentials.title}
              </div>
              <button type="button" onClick={() => setCredentials(null)} className="text-gray-400 hover:text-gray-700">
                <X className="w-4 h-4" />
              </button>
            </div>
            <p className="text-[11px] text-gray-600">{credentials.message}</p>
            <div className="rounded-xl border border-orange-100 bg-[#FFFDF9] p-3 space-y-2 text-xs">
              {[
                ['Login Email', credentials.login_email],
                ['Password', credentials.temp_password],
                ['Website', credentials.is_published ? credentials.subdomain_url : 'Draft (not published)'],
              ].filter(([, v]) => v).map(([label, value]) => (
                <div key={label} className="flex items-center justify-between gap-2">
                  <span className="text-[10px] font-bold uppercase tracking-wide text-gray-500">{label}</span>
                  <div className="flex items-center gap-1">
                    <code className="font-mono text-[11px] text-[#1D2B4F]">{value || '—'}</code>
                    {value && (
                      <button
                        type="button"
                        onClick={() => copyText(value)}
                        className="text-gray-400 hover:text-[#EE6330]"
                      >
                        <Copy className="w-3 h-3" />
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
            <div className="flex justify-end">
              <button
                type="button"
                onClick={() => setCredentials(null)}
                className="px-4 py-2 rounded-lg bg-[#1D2B4F] text-white text-xs font-semibold"
              >
                Done
              </button>
            </div>
          </div>
        </div>
      )}

      {bulkConfirm && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
          <div className="w-full max-w-md rounded-2xl bg-white p-5 shadow-2xl">
            <div className="flex items-start gap-2">
              <span className="mt-0.5 rounded-full bg-rose-100 p-1.5 text-rose-600">
                <Trash2 className="h-4 w-4" />
              </span>
              <div className="min-w-0">
                <h3 className="text-sm font-bold text-[#1D2B4F]">
                  Permanently delete {bulkConfirm.ids.length} client
                  {bulkConfirm.ids.length === 1 ? '' : 's'}?
                </h3>
                <p className="mt-1 text-[11px] leading-relaxed text-gray-500">
                  This cannot be undone. It removes the website, staff logins, students, fees,
                  billing, orders and the login itself — so the same email can register again.
                </p>
              </div>
            </div>

            <ul className="mt-3 max-h-32 space-y-1 overflow-y-auto rounded-lg bg-slate-50 p-2">
              {bulkConfirm.names.map((name, index) => (
                <li key={`${name}-${index}`} className="truncate text-[11px] font-medium text-slate-700">
                  · {name}
                </li>
              ))}
              {bulkConfirm.ids.length > bulkConfirm.names.length && (
                <li className="text-[11px] text-slate-500">
                  and {bulkConfirm.ids.length - bulkConfirm.names.length} more
                </li>
              )}
            </ul>

            <label className="mt-3 block">
              <span className="mb-1 block text-[11px] font-bold text-slate-600">
                Type <code className="font-mono text-rose-600">DELETE</code> to confirm
              </span>
              <input
                autoFocus
                value={bulkTyped}
                onChange={(e) => setBulkTyped(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && bulkTyped.trim().toUpperCase() === 'DELETE') runBulkDelete();
                }}
                placeholder="DELETE"
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs focus:border-rose-400 focus:outline-none"
              />
            </label>

            <div className="mt-4 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => {
                  setBulkConfirm(null);
                  setBulkTyped('');
                }}
                disabled={bulkBusy}
                className="rounded-lg border border-slate-200 px-4 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-50 disabled:opacity-60"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={runBulkDelete}
                disabled={bulkBusy || bulkTyped.trim().toUpperCase() !== 'DELETE'}
                className="inline-flex items-center gap-1.5 rounded-lg bg-rose-600 px-4 py-2 text-xs font-bold text-white hover:bg-rose-700 disabled:opacity-50"
              >
                <Trash2 className="h-3.5 w-3.5" />
                {bulkBusy ? 'Deleting…' : `Delete permanently`}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
