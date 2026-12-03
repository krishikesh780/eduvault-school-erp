import React, { useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  AlertCircle,
  Blocks,
  Building2,
  CheckCircle2,
  Copy,
  ExternalLink,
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
  Trash2,
  UserPlus,
  Users,
  Video,
  X,
  Sparkles,
  Settings2,
} from 'lucide-react';
import { toast } from 'sonner';
import { apiFetch } from '../api/client';
import { SITE_CATEGORIES } from '../lib/siteCategories';
import { useAuth } from '../context/AuthContext';
import WebsiteVideoManager from '../components/WebsiteVideoManager';
import AdminAiWebsiteBuilder from '../components/AdminAiWebsiteBuilder';
import AdminSitePagesEditor from '../components/AdminSitePagesEditor';
import { PRESET_THEME_HEX, resolveThemeHex } from '../lib/brandTheme';
import ThemeLivePreview from '../components/ThemeLivePreview';
import AdminFeaturesPage from './AdminFeaturesPage';

const BOARDS = ['CBSE', 'ICSE', 'IB', 'IB / Cambridge', 'Cambridge', 'State Board'];
const DOMAIN_STATUS = [
  { id: 'none', label: 'No custom domain' },
  { id: 'pending_dns', label: 'Pending DNS' },
  { id: 'verified_ssl', label: 'Verified & SSL' },
];
const ROLE_OPTIONS = [
  { id: 'school_admin', label: 'School Admin' },
  { id: 'coordinator', label: 'Coordinator' },
  { id: 'teacher', label: 'Teacher' },
  { id: 'accountant', label: 'Accountant' },
  { id: 'viewer', label: 'Viewer' },
];
const EMPTY_NEW = {
  school_name: '',
  owner_name: '',
  email: '',
  password: '',
  phone: '',
  city: '',
  board: 'CBSE',
  slug: '',
  theme_key: 'emerald',
  publish: true,
  brand_name: '',
  tagline: '',
  address: '',
  classes_offered: '',
  school_hours: '',
  facebook_url: '',
};

function StatusPill({ active }) {
  return active ? (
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

export default function AdminClientsPage() {
  const { school } = useAuth();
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
  const [selectedId, setSelectedId] = useState(null);
  const [pane, setPane] = useState('profile');
  const [siteMode, setSiteMode] = useState('ai');

  const [profile, setProfile] = useState({});
  const [site, setSite] = useState({});
  const [dnsCheck, setDnsCheck] = useState(null);
  const [featDraft, setFeatDraft] = useState([]);
  const [applyAllClients, setApplyAllClients] = useState(false);
  const [featAllKeys, setFeatAllKeys] = useState([]);

  const [newOpen, setNewOpen] = useState(false);
  const [newForm, setNewForm] = useState(EMPTY_NEW);
  const [credentials, setCredentials] = useState(null);

  const [userForm, setUserForm] = useState(null);
  const [editUser, setEditUser] = useState(null);
  const [themes, setThemes] = useState([]);
  const [showInactiveThemes, setShowInactiveThemes] = useState(false);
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

  useEffect(() => {
    if (!selected) return;
    setProfile({
      school_name: selected.school_name || '',
      principal_name: selected.principal_name || '',
      email: selected.email || '',
      phone: selected.phone || '',
      city: selected.city || '',
      board: selected.board || 'CBSE',
      affiliation_no: selected.affiliation_no || '',
      school_code: selected.school_code || '',
      category: selected.category || selected.business_category || 'school',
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
      dns_target: w.dns_target || 'schools.eduvault.in',
      dns_verified_at: w.dns_verified_at || null,
      gallery_photo_limit: Number(w.gallery_photo_limit) || 50,
      gallery_video_limit: Number(w.gallery_video_limit) || 50,
      portfolio_visible: !!w.portfolio_visible,
      portfolio_theme: w.portfolio_theme || w.theme_color || 'royal',
    });
    setDnsCheck(w.dns_last_check && w.dns_last_check.checked_at ? w.dns_last_check : null);
    setFeatDraft([...(selected.enabled_keys || [])]);
    setApplyAllClients(false);
    setFeatAllKeys([]);
    setCreds({ email: selected.email || '', password: '', principal_name: selected.principal_name || '' });
    setSiteMode(selected.website?.is_published ? 'pages' : 'ai');
  }, [selectedId, selected]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return rows.filter((r) => {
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
  }, [rows, search, statusFilter]);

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
    const typed = window.prompt(
      `Type the client name to permanently delete "${selected.school_name}". This removes its website, students, fees and staff.`,
      ''
    );
    if (typed === null) return;
    if (typed.trim() !== selected.school_name.trim()) {
      toast.error('Name did not match — nothing deleted.');
      return;
    }
    setBusy('delete');
    try {
      const res = await apiFetch(`/website/admin/clients/${selected.id}`, { method: 'DELETE' });
      toast.success(`${res.school_name || selected.school_name} deleted`);
      setSelectedId(null);
      await load();
    } catch (err) {
      toast.error(err.message || 'Delete failed');
    } finally {
      setBusy('');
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
      setSite((s) => ({
        ...s,
        theme_color: res.theme_color,
        theme_label: res.theme_label,
        theme_swatch: res.theme_swatch,
        theme_accent: res.theme_accent,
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
        },
      });
      toast.success(`Theme applied: ${res.theme_label || themeKey}`);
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

  async function saveDns() {
    if (!selected) return;
    setBusy('dns');
    try {
      const res = await apiFetch(`/website/admin/clients/${selected.id}/dns`, {
        method: 'PUT',
        body: JSON.stringify({
          custom_domain: site.custom_domain,
          dns_record_type: site.dns_record_type,
          dns_host: site.dns_host,
          dns_target: site.dns_target,
        }),
      });
      setSite((s) => ({ ...s, domain_status: res.domain_status }));
      patchSelected({
        website: {
          ...(selected.website || {}),
          ...res,
          dns_last_check: res.custom_domain ? selected.website?.dns_last_check || {} : {},
        },
      });
      if (!res.custom_domain) setDnsCheck(null);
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
      const res = await apiFetch(`/website/admin/clients/${selected.id}/dns/verify`, {
        method: 'POST',
        body: JSON.stringify({}),
      });
      setDnsCheck(res);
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

  async function saveFeatures() {
    if (!selected) return;
    setBusy('features');
    try {
      const res = await apiFetch(`/features/admin/schools/${selected.id}`, {
        method: 'PUT',
        body: JSON.stringify({ enabled_keys: featDraft }),
      });
      patchSelected({ enabled_keys: [...featDraft] });

      if (applyAllClients) {
        const bulk = await apiFetch('/features/admin/schools-apply-all', {
          method: 'POST',
          body: JSON.stringify({ enabled_keys: featDraft }),
        });
        toast.success(bulk.message || 'Applied to all clients');
        setApplyAllClients(false);
        setFeatAllKeys([]);
        await load();
        return;
      }

      // Per-feature "All clients" ticks: push only those modules to every client.
      const bulkKeys = featAllKeys.filter((k) => modules.some((m) => m.module_key === k));
      if (bulkKeys.length) {
        for (const key of bulkKeys) {
          const mod = modules.find((m) => m.module_key === key);
          if (!mod) continue;
          await apiFetch(`/features/admin/modules/${mod.id}/assign`, {
            method: 'POST',
            body: JSON.stringify({
              scope: 'all',
              school_ids: [],
              enabled: featDraft.includes(key),
              set_default: false,
            }),
          });
        }
        toast.success(
          `${bulkKeys.length} feature(s) ${bulkKeys.length > 1 ? 'applied' : 'applied'} to all clients`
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

  async function changeUserRole(user, role) {
    if (!user.user_id) return;
    try {
      await apiFetch(`/website/admin/clients-users/${user.user_id}`, {
        method: 'PUT',
        body: JSON.stringify({ role_label: role }),
      });
      toast.success('Designation updated');
      await load();
    } catch (err) {
      toast.error(err.message || 'Designation update failed');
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
        role_label: editUser.designation,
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
  const customUrl = customDomain ? `${scheme}://${customDomain}` : '';
  const subdomainUrl = siteSlug ? `${scheme}://${siteSlug}.${rootDomain}` : '';
  const slugUrl = siteSlug ? `/school/${siteSlug}` : '';
  // Open priority: custom domain → free subdomain → /school/slug path.
  // A custom domain that is still pending DNS falls back to the next working link.
  const openSiteUrl =
    domainVerified && customUrl ? customUrl : subdomainUrl || slugUrl;
  const liveUrl = openSiteUrl;
  const domainTargets = [
    {
      id: 'custom',
      label: 'Custom domain',
      url: customUrl,
      active: Boolean(domainVerified && customUrl),
    },
    {
      id: 'subdomain',
      label: 'Free subdomain',
      url: subdomainUrl,
      active: !(domainVerified && customUrl) && Boolean(subdomainUrl),
    },
    {
      id: 'slug',
      label: 'Website path (/school/slug)',
      url: slugUrl,
      active: !(domainVerified && customUrl) && !subdomainUrl && Boolean(slugUrl),
    },
  ];

  // Live draft preview for the New Client modal: renders the chosen theme with
  // the data typed in, against any existing school slug as a render host.
  const previewHostSlug =
    siteSlug || rows.find((r) => r.website?.slug)?.website?.slug || 'delhi-public-international-academy';
  const newPreviewUrl = (() => {
    const p = new URLSearchParams();
    p.set('preview_theme', newForm.theme_key || 'emerald');
    if ((newForm.school_name || '').trim()) p.set('pv_name', newForm.school_name.trim());
    if ((newForm.brand_name || '').trim()) p.set('pv_name', newForm.brand_name.trim());
    if ((newForm.city || '').trim()) p.set('pv_city', newForm.city.trim());
    if ((newForm.board || '').trim()) p.set('pv_board', newForm.board.trim());
    if ((newForm.phone || '').trim()) p.set('pv_phone', newForm.phone.trim());
    if ((newForm.email || '').trim()) p.set('pv_email', newForm.email.trim());
    if ((newForm.address || '').trim()) p.set('pv_address', newForm.address.trim());
    if ((newForm.classes_offered || '').trim()) p.set('pv_classes', newForm.classes_offered.trim());
    if ((newForm.school_hours || '').trim()) p.set('pv_hours', newForm.school_hours.trim());
    if ((newForm.facebook_url || '').trim()) p.set('pv_fb', newForm.facebook_url.trim());
    if ((newForm.tagline || '').trim()) p.set('pv_tagline', newForm.tagline.trim());
    return `/school/${previewHostSlug}?${p.toString()}`;
  })();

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
                onClick={() => {
                  setNewForm(EMPTY_NEW);
                  setNewOpen(true);
                }}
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
            </div>

            <div className="max-h-[calc(100vh-150px)] overflow-y-auto divide-y divide-orange-50">
              {loading ? (
                <div className="p-6 text-center text-xs text-gray-500 flex items-center justify-center gap-2">
                  <Loader2 className="w-4 h-4 animate-spin" /> Loading…
                </div>
              ) : filtered.length === 0 ? (
                <div className="p-6 text-center text-xs text-gray-500">
                  No clients found.
                </div>
              ) : (
                filtered.map((r) => (
                  <button
                    key={r.id}
                    type="button"
                    onClick={() => setSelectedId(r.id)}
                    className={`w-full text-left px-3 py-2.5 border-l-2 transition ${
                      r.id === selectedId
                        ? 'bg-[#FFF7ED] border-[#EE6330]'
                        : 'border-transparent hover:bg-[#FFFDF9]'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="min-w-0">
                        <div className="text-[11px] font-bold text-[#1D2B4F] truncate">{r.school_name}</div>
                        <div className="text-[10px] text-gray-500 truncate">
                          {r.board} · {r.city || 'India'}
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
                  </button>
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

                <div className="flex gap-0.5 overflow-x-auto">
                  {[
                    { id: 'profile', label: 'Profile', icon: Building2 },
                    { id: 'login', label: 'Login', icon: KeyRound },
                    { id: 'website', label: 'Website', icon: Palette },
                    { id: 'domain', label: 'Domain', icon: Globe },
                    { id: 'features', label: 'Features', icon: Blocks },
                    { id: 'users', label: 'Users', icon: Users },
                  ].map((p) => (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() => setPane(p.id)}
                      className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md text-[11px] font-semibold whitespace-nowrap transition ${
                        pane === p.id
                          ? 'bg-[#1D2B4F] text-white'
                          : 'text-gray-500 hover:bg-[#FFF7ED] hover:text-[#1D2B4F]'
                      }`}
                    >
                      <p.icon className="w-3 h-3" /> {p.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="p-3.5">
                {pane === 'profile' && (
                  <div className="space-y-3">
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                      {[
                        ['school_name', 'School Name'],
                        ['principal_name', 'Owner / Principal'],
                        ['phone', 'Phone'],
                        ['city', 'City'],
                        ['affiliation_no', 'Affiliation No.'],
                        ['school_code', 'School Code'],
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
                          {SITE_CATEGORIES.map((c) => (
                            <option key={c.id} value={c.id}>
                              {c.label}
                            </option>
                          ))}
                        </select>
                      </label>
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
                            ? 'Every page of the theme · add / edit / delete'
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
                        <select
                          value={site.portfolio_theme || site.theme_color || 'royal'}
                          onChange={(e) => setSite((s) => ({ ...s, portfolio_theme: e.target.value }))}
                          className="px-2 py-1 text-[11px] font-semibold border border-orange-200/80 rounded-md bg-white"
                        >
                          {themes.map((t) => (
                            <option key={t.key} value={t.key}>{t.label}</option>
                          ))}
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
                      <p className="text-[10px] text-gray-500">
                        Selected clients appear live on the landing page portfolio with this theme preview.
                      </p>
                    </div>

                    {siteMode === 'ai' ? (
                      <AdminAiWebsiteBuilder
                        schoolId={selected.id}
                        website={selected.website}
                        onWebsite={(next) => next && patchSelected({ website: { ...(selected.website || {}), ...next } })}
                        onPublished={() => load()}
                      />
                    ) : siteMode === 'pages' ? (
                      <AdminSitePagesEditor
                        schoolId={selected.id}
                        website={selected.website}
                        onSaved={(next) => next && patchSelected({ website: { ...(selected.website || {}), ...next } })}
                      />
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
                        {Object.entries(PRESET_THEME_HEX).map(([id, hex]) => (
                          <button
                            key={id}
                            type="button"
                            onClick={() => setSite((s) => ({ ...s, theme_color: id }))}
                            title={id}
                            className={`w-5 h-5 rounded-full border-2 ${
                              site.theme_color === id ? 'border-[#1D2B4F]' : 'border-transparent'
                            }`}
                            style={{ backgroundColor: hex }}
                          />
                        ))}
                        <input
                          type="color"
                          value={resolveThemeHex(site.theme_color)}
                          onChange={(e) => setSite((s) => ({ ...s, theme_color: e.target.value }))}
                          className="w-6 h-6 rounded cursor-pointer border border-orange-200 bg-transparent"
                        />
                      </div>
                    </div>

                    {/* ---- THEME SELECTOR ---- */}
                    <div>
                      <div className="flex items-center justify-between gap-2 mb-2">
                        <div className="text-[10px] font-bold uppercase tracking-wide text-gray-400">
                          Theme · serving {themes.find((t) => t.key === site.theme_color)?.label || site.theme_label || site.theme_color || '—'}
                        </div>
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

                      <div className="grid grid-cols-2 xl:grid-cols-3 gap-2.5">
                        {themes
                          .filter((t) => showInactiveThemes || t.is_active || t.key === site.theme_color)
                          .map((t) => {
                            const active = (site.theme_color || '') === t.key;
                            const prevSrc = `/school/${site.slug || ''}?preview_theme=${encodeURIComponent(t.key)}&own=1`;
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
                        <a
                          href={`/admin/websites?school=${selected.id}`}
                          className="text-[10px] font-semibold text-[#EE6330] hover:underline"
                        >
                          Edit photos →
                        </a>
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
                        <span className="font-mono truncate">/school/{site.slug || 'slug'}</span>
                        <span className={`font-semibold ${site.is_published ? 'text-emerald-600' : 'text-amber-600'}`}>
                          {site.is_published ? 'Live' : 'Draft'}
                        </span>
                      </div>
                    </div>

                    {/* ---- CUSTOM DOMAIN ---- */}
                    <div className="rounded-xl border border-orange-100 bg-white p-3 space-y-2">
                      <div className="text-[10px] font-bold uppercase tracking-wide text-gray-400 flex items-center gap-1.5">
                        <Globe className="w-3 h-3 text-[#EE6330]" /> Custom domain
                      </div>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                        <label className="block">
                          <span className="text-[10px] font-bold uppercase tracking-wide text-gray-500">Custom Domain</span>
                          <input
                            value={site.custom_domain || ''}
                            onChange={(e) =>
                              setSite((s) => {
                                const val = e.target.value;
                                const clean = val.trim().toLowerCase().replace(/^https?:\/\//, '').split('/')[0];
                                const labels = clean.split('.').filter(Boolean);
                                const host = clean ? (labels.length > 2 ? labels[0] : '@') : s.dns_host;
                                return {
                                  ...s,
                                  custom_domain: val,
                                  dns_host: clean ? host : s.dns_host,
                                  dns_target:
                                    s.dns_record_type === 'CNAME' && !s.dns_target
                                      ? 'schools.eduvault.in'
                                      : s.dns_target,
                                  domain_status: val ? (s.domain_status === 'none' ? 'pending_dns' : s.domain_status) : 'none',
                                };
                              })
                            }
                            placeholder="www.school.edu.in"
                            className="mt-1 w-full px-3 py-2 text-xs font-mono border border-orange-200/80 rounded-lg focus:outline-none focus:border-[#F59E0B]"
                          />
                        </label>
                        <label className="block">
                          <span className="text-[10px] font-bold uppercase tracking-wide text-gray-500">Domain / SSL Status</span>
                          <select
                            value={site.domain_status || 'none'}
                            onChange={(e) => setSite((s) => ({ ...s, domain_status: e.target.value }))}
                            disabled={!site.custom_domain}
                            className="mt-1 w-full px-3 py-2 text-xs border border-orange-200/80 rounded-lg bg-white disabled:opacity-50"
                          >
                            {DOMAIN_STATUS.map((d) => (
                              <option key={d.id} value={d.id}>
                                {d.label}
                              </option>
                            ))}
                          </select>
                        </label>
                      </div>
                    </div>

                    {/* ---- DNS / CNAME CONFIGURATION ---- */}
                    <div className="rounded-xl border border-orange-100 bg-[#FFFDF9] p-3 space-y-2">
                      <div className="flex items-center justify-between gap-2">
                        <div className="text-[10px] font-bold uppercase tracking-wide text-gray-400 flex items-center gap-1.5">
                          <Globe className="w-3 h-3 text-[#EE6330]" /> DNS records
                        </div>
                        <span
                          className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold border ${
                            site.domain_status === 'verified_ssl'
                              ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                              : site.custom_domain
                                ? 'bg-amber-50 text-amber-700 border-amber-200'
                                : 'bg-gray-100 text-gray-500 border-gray-200'
                          }`}
                        >
                          {site.domain_status === 'verified_ssl'
                            ? 'DNS Verified'
                            : site.custom_domain
                              ? 'Pending DNS'
                              : 'No Domain'}
                        </span>
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                        <label className="block">
                          <span className="text-[10px] font-bold uppercase tracking-wide text-gray-500">Record Type</span>
                          <select
                            value={site.dns_record_type || 'CNAME'}
                            onChange={(e) => setSite((s) => ({ ...s, dns_record_type: e.target.value }))}
                            className="mt-1 w-full px-2 py-2 text-xs font-mono border border-orange-200/80 rounded-lg bg-white"
                          >
                            <option value="CNAME">CNAME</option>
                            <option value="A">A</option>
                          </select>
                        </label>
                        <label className="block">
                          <span className="text-[10px] font-bold uppercase tracking-wide text-gray-500">Host / Name</span>
                          <input
                            value={site.dns_host || ''}
                            onChange={(e) => setSite((s) => ({ ...s, dns_host: e.target.value }))}
                            placeholder="www"
                            className="mt-1 w-full px-2 py-2 text-xs font-mono border border-orange-200/80 rounded-lg focus:outline-none focus:border-[#F59E0B]"
                          />
                        </label>
                        <label className="block">
                          <span className="text-[10px] font-bold uppercase tracking-wide text-gray-500">
                            {site.dns_record_type === 'A' ? 'Target IP' : 'Target (Value)'}
                          </span>
                          <input
                            value={site.dns_target || ''}
                            onChange={(e) => setSite((s) => ({ ...s, dns_target: e.target.value }))}
                            placeholder={site.dns_record_type === 'A' ? '203.0.113.10' : 'schools.eduvault.in'}
                            className="mt-1 w-full px-2 py-2 text-xs font-mono border border-orange-200/80 rounded-lg focus:outline-none focus:border-[#F59E0B]"
                          />
                        </label>
                      </div>

                      {site.custom_domain && (
                        <div className="rounded-lg border border-orange-100 bg-white p-2.5 space-y-1.5">
                          <div className="flex items-center justify-between gap-2">
                            <div className="text-[9px] font-bold uppercase tracking-wide text-gray-400">
                              Add these records at the client&apos;s domain provider
                            </div>
                            <button
                              type="button"
                              onClick={() =>
                                copyText(
                                  [
                                    `Type: ${site.dns_record_type || 'CNAME'}`,
                                    `Host: ${site.dns_host || 'www'}`,
                                    `Value: ${site.dns_target || 'schools.eduvault.in'}`,
                                    '',
                                    'TXT',
                                    `Host: _eduvault.${site.custom_domain}`,
                                    `Value: eduvault-site-${selected?.website?.id || ''}`,
                                  ].join('\n')
                                )
                              }
                              className="text-[9px] font-semibold text-[#EE6330] hover:underline shrink-0"
                            >
                              Copy all
                            </button>
                          </div>
                          <div className="grid grid-cols-3 gap-1.5 text-[10px] font-mono">
                            {[
                              ['Type', site.dns_record_type || 'CNAME'],
                              ['Host', site.dns_host || 'www'],
                              ['Target', site.dns_target || 'schools.eduvault.in'],
                            ].map(([label, val]) => (
                              <div key={label} className="bg-gray-50 rounded px-1.5 py-1 min-w-0">
                                <div className="text-[8px] uppercase text-gray-400 font-sans font-bold">{label}</div>
                                <div className="flex items-center justify-between gap-1">
                                  <span className="truncate text-[#1D2B4F]">{val}</span>
                                  <button
                                    type="button"
                                    onClick={() => copyText(val)}
                                    className="text-gray-400 hover:text-[#EE6330] shrink-0"
                                  >
                                    <Copy className="w-2.5 h-2.5" />
                                  </button>
                                </div>
                              </div>
                            ))}
                          </div>
                          <div className="flex items-center justify-between gap-2 rounded bg-amber-50/70 px-1.5 py-1">
                            <div className="min-w-0">
                              <div className="text-[8px] uppercase text-amber-700 font-bold">TXT · ownership check</div>
                              <div className="font-mono text-[9px] text-amber-800 truncate">
                                _eduvault.{site.custom_domain}
                              </div>
                            </div>
                            <button
                              type="button"
                              onClick={() => copyText(`_eduvault.${site.custom_domain}`)}
                              className="text-amber-600 hover:text-amber-800 shrink-0"
                            >
                              <Copy className="w-2.5 h-2.5" />
                            </button>
                          </div>
                        </div>
                      )}

                      {dnsCheck?.checked_at && (
                        <div
                          className={`rounded-lg border p-2.5 text-[10px] space-y-1 ${
                            dnsCheck.ok
                              ? 'border-emerald-200 bg-emerald-50'
                              : 'border-rose-200 bg-rose-50'
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className={`font-bold ${dnsCheck.ok ? 'text-emerald-700' : 'text-rose-700'}`}>
                              {dnsCheck.ok ? 'DNS correctly mapped' : 'DNS not resolved yet'}
                            </span>
                            <span className="text-gray-500">
                              {dnsCheck.elapsed_ms} ms
                              {dnsCheck.checked_at
                                ? ` · ${new Date(dnsCheck.checked_at).toLocaleString()}`
                                : ''}
                            </span>
                          </div>
                          <div className="font-mono text-gray-600 break-all">
                            {dnsCheck.domain_ips?.length
                              ? `school domain → ${dnsCheck.domain_ips.join(', ')}`
                              : 'school domain → no A record found'}
                          </div>
                          <div className="font-mono text-gray-600 break-all">
                            {dnsCheck.target_ips?.length
                              ? `${dnsCheck.target} → ${dnsCheck.target_ips.join(', ')}`
                              : `${dnsCheck.target} → not resolvable`}
                          </div>
                          {!dnsCheck.ok && (
                            <div className="text-gray-500">
                              DNS propagation can take up to 24 hours. Save the record, wait, then verify again.
                            </div>
                          )}
                        </div>
                      )}

                      <div className="flex flex-wrap items-center justify-end gap-1.5">
                        <button
                          type="button"
                          onClick={saveDns}
                          disabled={busy === 'dns'}
                          className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-orange-200 bg-white text-[10px] font-semibold text-[#1D2B4F] hover:bg-[#FFF7ED] disabled:opacity-50"
                        >
                          {busy === 'dns' ? <Loader2 className="w-3 h-3 animate-spin" /> : null}
                          Save DNS
                        </button>
                        <button
                          type="button"
                          onClick={verifyDns}
                          disabled={busy === 'verify' || !site.custom_domain}
                          className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-[#EE6330] hover:bg-[#d95526] text-white text-[10px] font-semibold disabled:opacity-50"
                        >
                          {busy === 'verify' ? (
                            <Loader2 className="w-3 h-3 animate-spin" />
                          ) : (
                            <RefreshCw className="w-3 h-3" />
                          )}
                          Verify DNS
                        </button>
                      </div>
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

                {pane === 'features' && (
                  <div className="space-y-2.5">
                    <div className="flex items-center justify-between gap-2">
                      <div className="text-[10px] font-bold uppercase tracking-wide text-gray-400">
                        Sidebar modules
                      </div>
                      <a
                        href="/admin/clients?tab=modules"
                        className="text-[10px] font-semibold text-[#EE6330] hover:underline"
                      >
                        Module catalog →
                      </a>
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      {modules.map((m) => {
                        const on = featDraft.includes(m.module_key);
                        const allOn = featAllKeys.includes(m.module_key);
                        return (
                          <div
                            key={m.module_key}
                            className={`px-3 py-2 rounded-lg border ${
                              on ? 'border-emerald-300 bg-emerald-50' : 'border-orange-100 bg-white'
                            }`}
                          >
                            <button
                              type="button"
                              onClick={() =>
                                setFeatDraft((prev) =>
                                  prev.includes(m.module_key)
                                    ? prev.filter((k) => k !== m.module_key)
                                    : [...prev, m.module_key]
                                )
                              }
                              className="w-full flex items-center justify-between gap-2 text-left"
                            >
                              <div className="min-w-0">
                                <div className="text-xs font-semibold text-[#1D2B4F] truncate">{m.label}</div>
                                <div className="text-[9px] text-gray-500 truncate">
                                  {m.group_label} · {m.path}
                                </div>
                              </div>
                              <span
                                className={`w-8 h-4 rounded-full relative shrink-0 transition ${
                                  on ? 'bg-emerald-500' : 'bg-gray-300'
                                }`}
                              >
                                <span
                                  className={`absolute top-0.5 w-3 h-3 rounded-full bg-white transition ${
                                    on ? 'left-4' : 'left-0.5'
                                  }`}
                                />
                              </span>
                            </button>
                            <label
                              className="mt-1.5 flex items-center gap-1.5 cursor-pointer border-t border-black/5 pt-1.5"
                              title="Tick = apply this feature (on/off as shown above) to every client school"
                            >
                              <input
                                type="checkbox"
                                checked={allOn}
                                onChange={(e) =>
                                  setFeatAllKeys((prev) =>
                                    e.target.checked
                                      ? [...prev, m.module_key]
                                      : prev.filter((k) => k !== m.module_key)
                                  )
                                }
                                className="h-3 w-3 rounded border-gray-300 text-[#EE6330] focus:ring-[#F59E0B]"
                              />
                              <span className="text-[9px] font-semibold text-gray-500">
                                All clients — {on ? 'enable' : 'disable'} this feature for everyone
                              </span>
                            </label>
                          </div>
                        );
                      })}
                    </div>
                    {featAllKeys.length > 0 && (
                      <div className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-[10px] font-semibold text-amber-800">
                        {featAllKeys.length} feature(s) will be applied to ALL clients on save:{' '}
                        {featAllKeys
                          .map((k) => `${modules.find((m) => m.module_key === k)?.label || k} (${featDraft.includes(k) ? 'on' : 'off'})`)
                          .join(', ')}
                      </div>
                    )}
                    <div className="rounded-lg border border-orange-100 bg-[#FFFDF9] px-3 py-2">
                      <label className="flex items-start gap-2 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={applyAllClients}
                          onChange={(e) => setApplyAllClients(e.target.checked)}
                          className="mt-0.5 h-3.5 w-3.5 rounded border-gray-300 text-[#EE6330] focus:ring-[#F59E0B]"
                        />
                        <span className="min-w-0">
                          <span className="block text-[11px] font-semibold text-[#1D2B4F]">
                            Apply this feature set to ALL clients
                          </span>
                          <span className="block text-[9px] text-gray-500">
                            {applyAllClients
                              ? `These ${featDraft.length} modules will be enabled/disabled for every client school.`
                              : `Off = only ${selected?.school_name || 'this client'} is changed.`}
                          </span>
                        </span>
                      </label>
                    </div>
                    <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                      <div className="flex gap-1.5">
                        <button
                          type="button"
                          onClick={() => setFeatDraft(modules.map((m) => m.module_key))}
                          className="px-2.5 py-1.5 rounded-lg border border-orange-200 text-[10px] font-semibold text-[#1D2B4F] hover:bg-[#FFF7ED]"
                        >
                          Enable all
                        </button>
                        <button
                          type="button"
                          onClick={() => setFeatDraft(modules.filter((m) => m.default_enabled).map((m) => m.module_key))}
                          className="px-2.5 py-1.5 rounded-lg border border-orange-200 text-[10px] font-semibold text-[#1D2B4F] hover:bg-[#FFF7ED]"
                        >
                          Recommended
                        </button>
                      </div>
                      <button
                        type="button"
                        onClick={saveFeatures}
                        disabled={busy === 'features'}
                        className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#1D2B4F] hover:bg-[#2a3d6e] text-white text-[11px] font-semibold disabled:opacity-50"
                      >
                        {busy === 'features' ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : null}
                        {applyAllClients
                          ? 'Apply to All Clients'
                          : featAllKeys.length
                          ? `Save (${featAllKeys.length} for all clients)`
                          : `Save Features (${featDraft.length})`}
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
                            role_label: 'teacher',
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
                                value={u.designation}
                                onChange={(e) => changeUserRole(u, e.target.value)}
                                className="px-2 py-1 text-[10px] border border-orange-200/80 rounded-lg bg-white"
                              >
                                {ROLE_OPTIONS.map((r) => (
                                  <option key={r.id} value={r.id}>
                                    {r.label}
                                  </option>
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
                <div className="text-sm font-bold text-[#1D2B4F]">New Client School</div>
                <div className="text-[10px] text-gray-500">School, owner login and live website — one step.</div>
              </div>
              <button type="button" onClick={() => setNewOpen(false)} className="text-gray-400 hover:text-gray-700">
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              {/* LEFT: data */}
              <div className="space-y-3">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              {[
                ['school_name', 'School Name *', 'Delhi Public School'],
                ['owner_name', 'Owner / Principal *', 'Dr. Meera Sharma'],
                ['email', 'Owner Login Email *', 'owner@school.edu.in'],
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
                    placeholder={newForm.school_name || 'Same as school name'}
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
                  <span className="text-[10px] font-bold uppercase tracking-wide text-gray-500">Campus Address</span>
                  <input
                    value={newForm.address}
                    onChange={(e) => setNewForm((f) => ({ ...f, address: e.target.value }))}
                    placeholder="Road, Village, Tehsil, District, State, PIN"
                    className="mt-1 w-full px-3 py-2 text-xs border border-orange-200 rounded-lg"
                  />
                </label>
                <label className="block">
                  <span className="text-[10px] font-bold uppercase tracking-wide text-gray-500">Classes Offered</span>
                  <input
                    value={newForm.classes_offered}
                    onChange={(e) => setNewForm((f) => ({ ...f, classes_offered: e.target.value }))}
                    placeholder="Playway to Class 8"
                    className="mt-1 w-full px-3 py-2 text-xs border border-orange-200 rounded-lg"
                  />
                </label>
                <label className="block">
                  <span className="text-[10px] font-bold uppercase tracking-wide text-gray-500">School Hours</span>
                  <input
                    value={newForm.school_hours}
                    onChange={(e) => setNewForm((f) => ({ ...f, school_hours: e.target.value }))}
                    placeholder="Monday–Saturday, 9:00 AM – 4:00 PM"
                    className="mt-1 w-full px-3 py-2 text-xs border border-orange-200 rounded-lg"
                  />
                </label>
                <label className="block sm:col-span-2">
                  <span className="text-[10px] font-bold uppercase tracking-wide text-gray-500">Facebook Page / Group URL</span>
                  <input
                    value={newForm.facebook_url}
                    onChange={(e) => setNewForm((f) => ({ ...f, facebook_url: e.target.value }))}
                    placeholder="https://www.facebook.com/groups/..."
                    className="mt-1 w-full px-3 py-2 text-xs border border-orange-200 rounded-lg"
                  />
                </label>
              </div>

              <div className="text-[10px] font-mono text-gray-500 break-all">
                {newForm.publish ? 'https://' : 'draft · '}
                <span className="text-[#c2461c]">
                  {newForm.slug || slugify(newForm.school_name) || 'gd-school'}.{hosting.root_domain}
                </span>
                {' · /school/'}{(newForm.slug || slugify(newForm.school_name) || 'gd-school')}
              </div>
            </div>
              </div>

              {/* RIGHT: theme picker + live preview of the real theme */}
              <div className="space-y-2">
                <div>
                  <div className="text-[10px] font-bold uppercase tracking-wide text-[#c2461c]">
                    Choose Theme · one theme can serve many schools
                  </div>
                  <div className="mt-1.5 flex flex-wrap gap-1.5">
                    {(themes.length
                      ? themes
                      : [
                          { key: 'emerald', label: 'Emerald' },
                          { key: 'crimson', label: 'Crimson' },
                          { key: 'royal', label: 'Royal' },
                          { key: 'indigo', label: 'Indigo' },
                        ]
                    ).map((t) => {
                      const active = (newForm.theme_key || 'emerald') === t.key;
                      return (
                        <button
                          key={t.key}
                          type="button"
                          onClick={() => setNewForm((f) => ({ ...f, theme_key: t.key }))}
                          className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border text-[11px] font-semibold transition ${
                            active
                              ? 'border-[#EE6330] bg-[#FFF3EA] text-[#c2461c] ring-1 ring-[#EE6330]'
                              : 'border-orange-200 bg-white text-gray-600 hover:border-[#F59E0B]'
                          }`}
                          title={t.label}
                        >
                          <span
                            className="w-3 h-3 rounded-full border border-black/10"
                            style={{ backgroundColor: t.swatch || '#888' }}
                          />
                          {t.label}
                          {t.source === 'ai' ? <span className="text-[9px] opacity-70">AI</span> : null}
                        </button>
                      );
                    })}
                  </div>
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
                ['subject', 'Subject / Dept', 'Mathematics'],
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
              <label className="block">
                <span className="text-[10px] font-bold uppercase tracking-wide text-gray-500">Designation</span>
                <select
                  value={userForm.role_label}
                  onChange={(e) => setUserForm((f) => ({ ...f, role_label: e.target.value }))}
                  className="mt-1 w-full px-3 py-2 text-xs border border-orange-200/80 rounded-lg bg-white"
                >
                  {ROLE_OPTIONS.map((r) => (
                    <option key={r.id} value={r.id}>
                      {r.label}
                    </option>
                  ))}
                </select>
              </label>
            </div>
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
                ['subject', 'Subject / Dept', 'Mathematics'],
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
                <span className="text-[10px] font-bold uppercase tracking-wide text-gray-500">Designation</span>
                <select
                  value={editUser.designation}
                  onChange={(e) => setEditUser((f) => ({ ...f, designation: e.target.value }))}
                  className="mt-1 w-full px-3 py-2 text-xs border border-orange-200/80 rounded-lg bg-white"
                >
                  {ROLE_OPTIONS.filter((r) => r.id !== 'owner').map((r) => (
                    <option key={r.id} value={r.id}>
                      {r.label}
                    </option>
                  ))}
                </select>
              </label>
            </div>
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
    </div>
  );
}
