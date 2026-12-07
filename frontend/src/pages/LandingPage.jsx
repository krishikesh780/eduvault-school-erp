import { CURRENT_YEAR } from '../lib/session';
import React, { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  ArrowRight,
  Building2,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  ExternalLink,
  Mail,
  MapPin,
  Menu,
  Monitor,
  Phone,
  Plus,
  Play,
  Star,
  Users,
  Wand2,
  Sparkles,
  X,
} from 'lucide-react';
import { toast } from 'sonner';
import { apiFetch } from '../api/client';
import { useAuth } from '../context/AuthContext';
import { applyPlatformTheme, SCHOOL_THEME_PRESETS } from '../lib/brandTheme';
import { DEFAULT_SAAS_SITE_CONTENT, mergeSaasSiteContent, replaceBrandDeep } from '../lib/saasSiteDefaults';
import { useBrandName } from '../lib/brandName';
import { homePathFor } from '../lib/homePath';
import ThemeLivePreview from '../components/ThemeLivePreview';
import { BrandMark } from '../components/BrandLogo';
import { catalogSnapshot, useCatalog } from '../lib/catalog';
import { siteHref } from '../lib/siteRoutes';
import {
  buildHeroCategories,
  chipLabel,
  designCatalogCount,
  recentMonthLabels,
  sparkValues,
  weekdayLabels,
} from '../lib/heroShowcase';

const categoryWordKeys = () =>
  new Set(catalogSnapshot().flatMap((c) => String(c.key).split('_')));

// Raw theme keys ("school-heritage", "coaching-result-edge") → human labels.
function prettyThemeName(raw) {
  const text = String(raw || '').trim();
  if (!text) return '';
  const stripped = text.replace(/^theme\s*\d+\s*[·:\-–]*\s*/i, '').trim();
  if (!/^[a-z0-9]+(?:[-_][a-z0-9]+)+$/i.test(stripped)) return stripped;
  const words = stripped.toLowerCase().split(/[-_]/);
  if (words.length > 1 && categoryWordKeys().has(words[0])) words.shift();
  return words.map((w) => w.charAt(0).toUpperCase() + w.slice(1)).join(' ');
}



const KPI_CARD_STYLES = [
  { box: 'bg-[#FFF7ED]', val: 'text-[#EE6330]' },
  { box: 'bg-[#ECFDF5]', val: 'text-[#16A34A]' },
  { box: 'bg-[#EFF6FF]', val: 'text-[#1D2B4F]' },
  { box: 'bg-[#FEF9C3]', val: 'text-[#CA8A04]' },
];

const STEP_BADGE_STYLES = [
  'bg-[#FFF7ED] text-[#EE6330]',
  'bg-[#FEF3C7] text-[#B45309]',
  'bg-emerald-50 text-emerald-700',
  'bg-[#EE6330] text-white',
];

const HERO_ERP_VIEWS = [
  { id: 'overview', label: 'Overview' },
  { id: 'revenue', label: 'Revenue' },
  { id: 'leads', label: 'Leads' },
];

const NAV_LINKS = [
  { id: 'top', label: 'Home' },
  { id: 'features', label: 'Platform' },
  { id: 'ai-builder', label: 'AI Website Builder' },
  { id: 'websites', label: 'Design Portfolio' },
  { id: 'pricing', label: 'Pricing' },
  { id: 'faq', label: 'FAQ' },
  { id: 'contact', label: 'Contact' },
];

const CATEGORY_SHORT_LABEL = {
  school: 'School',
  coaching: 'Coaching',
  university: 'University',
  digital_marketing: 'Agency',
  real_estate: 'Real Estate',
  pharmacy: 'Pharmacy',
  pathology: 'Lab',
  tax: 'Tax & CPA',
  gym: 'Gym',
  hospital: 'Clinic',
};

// Nation-wise demo capture: dial codes + country names (add a row to support a market).
const DIAL_OPTIONS = [
  { code: '+91', country: 'India' },
  { code: '+1', country: 'United States' },
  { code: '+1', country: 'Canada' },
  { code: '+44', country: 'United Kingdom' },
  { code: '+61', country: 'Australia' },
  { code: '+971', country: 'UAE' },
  { code: '+65', country: 'Singapore' },
  { code: '+27', country: 'South Africa' },
  { code: '+234', country: 'Nigeria' },
  { code: '+92', country: 'Pakistan' },
  { code: '+880', country: 'Bangladesh' },
  { code: '+94', country: 'Sri Lanka' },
  { code: '+977', country: 'Nepal' },
];

// No live client schools yet — keep social-proof sections hidden until real data exists.
const SHOW_LIVE_DEMO = false;
const SHOW_TESTIMONIALS = false;

const AI_SHOWCASE_SCHOOLS = [
  {
    schoolName: 'Meridian Dental & Skin Clinic',
    tagline: 'Care · Clarity · Confidence',
    hero: 'Specialist Care, Booked in Seconds',
    subtitle: 'Multispeciality clinic with online appointments, doctor profiles and digital reports.',
    hex: '#0b3a6b',
    footer: 'Appointments open all week',
  },
  {
    schoolName: 'IronCore Strength Club',
    tagline: 'Train · Track · Transform',
    hero: 'Train With a Plan, Not a Guess',
    subtitle: 'Strength coaching, bodybuilding splits and a free trial booking flow on the site.',
    hex: '#14532d',
    footer: 'Free trial session available',
  },
  {
    schoolName: 'LedgerLine Tax & Accounting',
    tagline: 'Accurate · On time · Reviewed',
    hero: 'Tax Season Handled by Real People',
    subtitle: 'CPA-led tax filing, bookkeeping and secure document intake for US and India clients.',
    hex: '#10233f',
    footer: 'Book a free tax review',
  },
];

const AI_SHOWCASE_ROWS = [
  { label: 'Header & Footer', value: 'Brand, nav & footer note' },
  { label: 'Hero Section', value: 'Title, subtitle & CTAs' },
  { label: 'About Us', value: 'Story, mission & owner note' },
  { label: 'Services', value: '6 offerings generated' },
  { label: 'Enquiry & Pricing', value: 'Form, notice & package note' },
  { label: 'Gallery, FAQs & Contact', value: 'Cards · FAQs · phone · email' },
];

export default function LandingPage() {
  const { login, school } = useAuth();
  const navigate = useNavigate();
  const { items: catalogItems } = useCatalog();

  const [site, setSite] = useState(() => mergeSaasSiteContent(DEFAULT_SAAS_SITE_CONTENT));
  const [portfolioCat, setPortfolioCat] = useState('school');
  const [expandedCat, setExpandedCat] = useState('');
  const [activeSection, setActiveSection] = useState('top');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [heroViewIdx, setHeroViewIdx] = useState(0);
  const [heroCatIdx, setHeroCatIdx] = useState(0);
  const [heroPinned, setHeroPinned] = useState(false);
  const [heroPaused, setHeroPaused] = useState(false);
  const [busyEmail, setBusyEmail] = useState('');
  const [showDemoModal, setShowDemoModal] = useState(false);
  const [submittingDemo, setSubmittingDemo] = useState(false);
  const [enquiry, setEnquiry] = useState({
    name: '',
    school: '',
    phone: '',
    email: '',
    category: '',
    dial: '+91',
    country: 'India',
  });
  const [liveSamples, setLiveSamples] = useState({ samples: [], portals: [], preview_slug: '' });
  const [plans, setPlans] = useState([]);
  const [openFaq, setOpenFaq] = useState(0);
  const [aiRow, setAiRow] = useState(0);
  const [aiSchoolIdx, setAiSchoolIdx] = useState(0);

  useEffect(() => {
    const timer = setInterval(() => {
      setAiRow((prev) => {
        if (prev + 1 < AI_SHOWCASE_ROWS.length) return prev + 1;
        setAiSchoolIdx((i) => (i + 1) % AI_SHOWCASE_SCHOOLS.length);
        return 0;
      });
    }, 1500);
    return () => clearInterval(timer);
  }, []);

  const aiSchool = AI_SHOWCASE_SCHOOLS[aiSchoolIdx % AI_SHOWCASE_SCHOOLS.length];
  const aiShowcase = {
    ...aiSchool,
    rows: AI_SHOWCASE_ROWS,
    activeRow: aiRow,
    stepLabel: aiRow >= AI_SHOWCASE_ROWS.length - 1 ? 'Website ready ✓' : `Generating ${aiRow + 1}/${AI_SHOWCASE_ROWS.length}`,
  };

  useEffect(() => {
    function onScroll() {
      const y = window.scrollY + 120;
      let current = 'top';
      for (const item of NAV_LINKS) {
        if (item.id === 'top') continue;
        const el = document.getElementById(item.id);
        if (el && el.offsetTop <= y) current = item.id;
      }
      setActiveSection(current);
    }
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  function navigateSection(e, id) {
    e.preventDefault();
    setActiveSection(id);
    setMobileMenuOpen(false);
    if (id === 'top') {
      window.scrollTo({ top: 0, behavior: 'smooth' });
      return;
    }
    const el = document.getElementById(id);
    if (el) {
      const top = el.getBoundingClientRect().top + window.scrollY - 76;
      window.scrollTo({ top: Math.max(0, top), behavior: 'smooth' });
    }
  }

  useEffect(() => {
    let alive = true;
    apiFetch('/public/saas-site')
      .then((res) => {
        if (alive && res?.content) {
          const merged = mergeSaasSiteContent(res.content);
          setSite(merged);
          applyPlatformTheme(merged?.brand?.theme);
        }
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, []);

  useEffect(() => {
    let alive = true;
    apiFetch('/public/website-samples')
      .then((res) => {
        if (alive && res) setLiveSamples(res);
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, []);

  useEffect(() => {
    let alive = true;
    apiFetch('/public/plans')
      .then((res) => {
        if (alive && Array.isArray(res?.plans)) setPlans(res.plans);
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, []);

  // Hero: the category switcher rotates on its own until the visitor takes over.
  useEffect(() => {
    if (heroPaused || heroPinned) return undefined;
    const timer = setInterval(() => {
      setHeroCatIdx((prev) => prev + 1);
    }, 4200);
    return () => clearInterval(timer);
  }, [heroPaused, heroPinned]);

  useEffect(() => {
    if (heroPaused) return undefined;
    const timer = setInterval(() => {
      setHeroViewIdx((prev) => (prev + 1) % HERO_ERP_VIEWS.length);
    }, 3800);
    return () => clearInterval(timer);
  }, [heroPaused]);

  // Live brand name — Super Admin renames it once in My Website and every string updates.
  const liveBrand = useBrandName();
  const brandName = (site?.brand?.name || '').trim() || liveBrand;
  const { brand, home, features, websites, pricing, portfolio, live_demo: liveDemo, testimonials, faqs, contact } = useMemo(
    () => replaceBrandDeep(site, brandName),
    [site, brandName]
  );
  const t = (text) =>
    typeof text === 'string' ? text.split('EduVault').join(brandName).split('SmartWeb').join(brandName) : text;
  const telHref = `tel:${(contact.phone || '').replace(/[^+\d]/g, '')}`;
  const primaryEmail = (contact.emails && contact.emails[1]) || (contact.emails && contact.emails[0]) || 'enquiry@selectionaim.com';

  // Single source of truth: /public/website-samples (same API as client dashboard)
  const themeSamples = (
    liveSamples.samples?.length ? liveSamples.samples : SCHOOL_THEME_PRESETS
  ).map((t, i) => ({
    id: t.id,
    name: t.label || t.name || `Sample ${i + 1}`,
    short: t.label || t.name || `Sample ${i + 1}`,
    tag: t.tag || t.board || `Sample ${i + 1}`,
    swatch: t.swatch,
    image: t.image,
  }));
  const livePortals = liveSamples.portals?.length ? liveSamples.portals : liveDemo.portals || [];
  const relatedSchools = liveSamples.schools?.length ? liveSamples.schools : [];
  const previewSlug =
    liveSamples.preview_slug || relatedSchools[0]?.slug || themeSamples[0]?.id || '';
  const previewSchool = relatedSchools.find((s) => s.slug === previewSlug);
  const previewSrc = `/school/${previewSlug}`;
  // ── Hero showcase: one card per live business category ────────────────────
  // Counts, theme names, swatches and photos all come from /public/website-samples,
  // so the hero can never show a hardcoded number that the portfolio contradicts.
  const heroCategories = useMemo(
    () =>
      buildHeroCategories({
        categories: liveSamples.categories || [],
        samples: liveSamples.samples || [],
        portfolio: liveSamples.portfolio || [],
      }),
    [liveSamples]
  );
  const heroCat = heroCategories.length
    ? heroCategories[heroCatIdx % heroCategories.length]
    : null;
  const heroThemeTotal = designCatalogCount(liveSamples.samples || []) || themeSamples.length;
  const heroStatsReady = (liveSamples.categories?.length || 0) > 0;
  const activeHeroView = useMemo(() => {
    const viewId = HERO_ERP_VIEWS[heroViewIdx]?.id || 'overview';
    const labels = viewId === 'leads' ? weekdayLabels() : recentMonthLabels(6);
    const pcts = sparkValues(`${heroCat?.key || 'all'}-${viewId}`, labels.length);
    const badge =
      viewId === 'overview'
        ? `${heroCat?.clients || 0} live sites`
        : viewId === 'revenue'
          ? `${heroCat?.payments?.amount || '—'} this month`
          : `${heroCat?.themes || 0} designs`;
    return {
      id: viewId,
      subtitle: heroCat?.views?.[viewId] || '',
      badge,
      accent: heroCat?.swatch || '#F59E0B',
      bars: labels.map((label, i) => ({ label, pct: pcts[i] })),
    };
  }, [heroCat, heroViewIdx]);
  const heroKpis = useMemo(
    () => [
      { value: heroStatsReady ? String(heroCat?.themes || 0) : '—', label: 'Designs' },
      { value: heroStatsReady ? String(heroCat?.clients || 0) : '—', label: 'Live sites' },
      { value: heroStatsReady ? String(heroCategories.length) : '—', label: 'Categories' },
      { value: heroStatsReady ? String(heroThemeTotal) : '—', label: 'Designs total' },
    ],
    [heroCat, heroCategories.length, heroThemeTotal, heroStatsReady]
  );
  // Trust strip = clients the Super Admin featured (Website Setup → Portfolio).
  // Fallback keeps a curated set when nothing is starred yet.
  const featuredRows = liveSamples.featured?.length ? liveSamples.featured : liveSamples.portfolio || [];
  const trustStripItems = featuredRows.slice(0, 4).map((s) => ({
    badge: CATEGORY_SHORT_LABEL[s.category] || 'Live',
    name: s.name,
    place: s.city && s.city !== 'India' ? s.city : '',
  }));
  // Design Portfolio: category tabs → that category's themes + live client websites.
  const portfolioCategories = (liveSamples.categories || []).filter(
    (c) => (c.themes?.length || 0) > 0 || (c.clients?.length || 0) > 0
  );
  const activeCategory =
    portfolioCategories.find((c) => c.key === portfolioCat) || portfolioCategories[0] || null;
  const categoryThemes = activeCategory?.themes || [];
  const categoryClients = activeCategory?.clients || [];
  // Progressive disclosure: only the first row loads (each card is a live
  // iframe), and "View all" reveals the rest of that category on demand.
  const moreThemes = activeCategory?.more_themes || [];
  const moreClients = activeCategory?.more_clients || [];
  const hiddenCount = moreThemes.length + moreClients.length;
  const showAll = expandedCat === activeCategory?.key;
  const visibleThemes = showAll ? [...categoryThemes, ...moreThemes] : categoryThemes;
  const visibleClients = showAll ? [...categoryClients, ...moreClients] : categoryClients;
  const overflowClients = activeCategory?.overflow_clients || 0;

  async function openPortal(portal) {
    setBusyEmail(portal.email);
    try {
      const sch = await login(portal.email, portal.pass);
      toast.success(`Signed in to ${sch.school_name}`);
      navigate(sch.role === 'super_admin' ? '/admin/clients' : '/dashboard');
    } catch (err) {
      toast.error(err.message || 'Sign in failed');
    } finally {
      setBusyEmail('');
    }
  }

  useEffect(() => {
    if (!showDemoModal) return undefined;
    const onKey = (ev) => {
      if (ev.key === 'Escape') setShowDemoModal(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [showDemoModal]);

  async function handleDemoSubmit(e) {
    e.preventDefault();
    const phone = enquiry.phone.replace(/[^\d]/g, '');
    if (!enquiry.name.trim() || !enquiry.school.trim()) {
      toast.error('Please enter your name and business name.');
      return;
    }
    if (phone.length < 7) {
      toast.error('Please enter a valid contact number.');
      return;
    }
    setSubmittingDemo(true);
    try {
      await apiFetch('/public/saas-demo-request', {
        method: 'POST',
        body: JSON.stringify({
          name: enquiry.name.trim(),
          school_name: enquiry.school.trim(),
          phone: `${enquiry.dial} ${phone}`.trim(),
          email: enquiry.email.trim(),
          category: enquiry.category,
          country: enquiry.country,
        }),
      });
      toast.success('Demo request submitted! Our SELECTION AIM team will contact you shortly.');
      setEnquiry({
        name: '',
        school: '',
        phone: '',
        email: '',
        category: '',
        dial: '+91',
        country: 'India',
      });
      setShowDemoModal(false);
    } catch (err) {
      toast.error(err.message || 'Could not submit request. Please try again.');
    } finally {
      setSubmittingDemo(false);
    }
  }

  return (
    <div className="min-h-screen bg-white text-[#1D2B4F] flex flex-col overflow-x-clip">
      {/* Floating Side Quick-Contact Dock (Vidyalaya Style) */}
      <div className="hidden lg:flex flex-col gap-2 fixed right-0 top-1/2 -translate-y-1/2 z-40">
        <a
          href={telHref}
          title={`Call ${contact.phone}`}
          className="w-11 h-11 rounded-l-lg bg-[#22C55E] hover:bg-[#16A34A] text-white flex items-center justify-center shadow-md transition"
        >
          <Phone className="w-5 h-5" />
        </a>
        <a
          href={`mailto:${primaryEmail}`}
          title={`Email ${primaryEmail}`}
          className="w-11 h-11 rounded-l-lg bg-[#F59E0B] hover:bg-[#D97706] text-white flex items-center justify-center shadow-md transition"
        >
          <Mail className="w-5 h-5" />
        </a>
        <button
          type="button"
          onClick={() => setShowDemoModal(true)}
          title="Book Live Demo"
          className="w-11 h-11 rounded-l-lg bg-[#EE6330] hover:bg-[#D64E1E] text-white flex items-center justify-center shadow-md transition"
        >
          <Monitor className="w-5 h-5" />
        </button>
      </div>

      {/* Fixed Responsive White Header (Always Visible on Scroll & Anchor Clicks) */}
      <header className="fixed top-0 left-0 right-0 z-50 bg-white/95 backdrop-blur border-b border-gray-100 shadow-sm">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 h-[68px] sm:h-[72px] flex items-center justify-between gap-3">
          <a
            href="#top"
            onClick={(e) => navigateSection(e, 'top')}
            className="flex items-center gap-2 sm:gap-2.5 shrink-0"
          >
            <BrandMark className="w-9 h-9 sm:w-10 sm:h-10" />
            <div className="whitespace-nowrap">
              <span className="font-bold text-[17px] sm:text-[19px] tracking-tight text-[#1D2B4F] block leading-none">
                {brand.name}
              </span>
              <span className="text-[10px] font-semibold text-[#EE6330] block mt-0.5">
                {brand.powered_by}
              </span>
            </div>
          </a>

          {/* Desktop Navigation */}
          <nav className="hidden lg:flex items-center gap-6 text-[13px] font-semibold uppercase tracking-wide text-[#1D2B4F]">
            {NAV_LINKS.map((item) => (
              <a
                key={item.id}
                href={`#${item.id}`}
                onClick={(e) => navigateSection(e, item.id)}
                className={`whitespace-nowrap pb-1 border-b-2 transition ${
                  activeSection === item.id
                    ? 'border-[#F59E0B] text-[#EE6330]'
                    : 'border-transparent hover:border-[#F59E0B] hover:text-[#EE6330]'
                }`}
              >
                {item.label}
              </a>
            ))}
          </nav>

          {/* Right Controls + Mobile Hamburger */}
          <div className="flex items-center gap-2 sm:gap-2.5 shrink-0">
            <a
              href={telHref}
              title={contact.phone}
              className="hidden sm:inline-flex w-9 h-9 rounded-full bg-[#FBBF24] hover:bg-[#F59E0B] text-white items-center justify-center shadow-sm transition"
            >
              <Phone className="w-4 h-4" />
            </a>
            <Link
              to={school ? homePathFor(school) : '/login'}
              className="inline-flex items-center px-3.5 sm:px-4 py-1.5 sm:py-2 rounded-full border border-[#F59E0B] text-[#D97706] hover:bg-[#FFF9F0] text-xs font-semibold whitespace-nowrap transition"
            >
              {school ? 'Dashboard' : 'Login'}
            </Link>
            <button
              type="button"
              onClick={() => {
                setMobileMenuOpen(false);
                setShowDemoModal(true);
              }}
              className="hidden sm:inline-flex items-center px-4 py-2 rounded-full bg-gradient-to-r from-[#F59E0B] to-[#EE6330] hover:opacity-95 text-white text-xs font-semibold whitespace-nowrap shadow-sm transition"
            >
              {home.primary_cta}
            </button>
            <button
              type="button"
              aria-label="Toggle navigation menu"
              aria-expanded={mobileMenuOpen}
              onClick={() => setMobileMenuOpen((v) => !v)}
              className="lg:hidden inline-flex items-center justify-center w-9 h-9 rounded-xl border border-orange-200 bg-[#FFFDF9] text-[#1D2B4F] hover:bg-[#FFF7ED] hover:text-[#EE6330] transition"
            >
              {mobileMenuOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
            </button>
          </div>
        </div>

        {/* Mobile / Tablet Dropdown Menu */}
        {mobileMenuOpen && (
          <div className="lg:hidden border-t border-orange-100 bg-white shadow-xl animate-panel">
            <div className="max-w-7xl mx-auto px-4 py-4 space-y-2">
              <nav className="flex flex-col gap-1">
                {NAV_LINKS.map((item) => (
                  <a
                    key={item.id}
                    href={`#${item.id}`}
                    onClick={(e) => navigateSection(e, item.id)}
                    className={`px-3.5 py-2.5 rounded-xl text-sm font-semibold transition flex items-center justify-between ${
                      activeSection === item.id
                        ? 'bg-[#FFF7ED] text-[#EE6330] border border-[#FED7AA]'
                        : 'text-[#1D2B4F] hover:bg-gray-50'
                    }`}
                  >
                    <span>{item.label}</span>
                    <ArrowRight className="w-4 h-4 opacity-70" />
                  </a>
                ))}
              </nav>

              <div className="pt-3 mt-2 border-t border-gray-100 grid grid-cols-2 gap-2.5">
                <a
                  href={telHref}
                  className="inline-flex items-center justify-center gap-1.5 px-3 py-2.5 rounded-full bg-[#FFF7ED] border border-[#FED7AA] text-[#1D2B4F] text-xs font-bold"
                >
                  <Phone className="w-3.5 h-3.5 text-[#EE6330]" />
                  Call Us
                </a>
                <button
                  type="button"
                  onClick={() => {
                    setMobileMenuOpen(false);
                    setShowDemoModal(true);
                  }}
                  className="inline-flex items-center justify-center gap-1.5 px-3 py-2.5 rounded-full bg-gradient-to-r from-[#F59E0B] to-[#EE6330] text-white text-xs font-bold shadow-sm"
                >
                  {home.primary_cta}
                </button>
              </div>
            </div>
          </div>
        )}
      </header>

      <main id="top" className="flex-1 pt-[68px] sm:pt-[72px]">
        {/* SchoolAura-Inspired Hero: Warm Saffron Circle + Floating Multi-Screen ERP Collage */}
        <section className="relative bg-white overflow-hidden">
          <div className="max-w-7xl mx-auto px-4 sm:px-6 py-12 lg:py-20 grid grid-cols-1 lg:grid-cols-12 gap-10 items-center">
            {/* Left Copy */}
            <div className="lg:col-span-5 space-y-5 relative z-10">
              <h1 className="text-3xl sm:text-[42px] font-bold leading-[1.2] text-[#1D2B4F]">
                {home.headline_prefix}{' '}
                <span className="text-[#F59E0B]">{home.headline_highlight}</span>{' '}
                {home.headline_suffix}
              </h1>

              <p className="text-sm sm:text-[15px] text-gray-600 leading-relaxed">
                {home.subtitle}
              </p>

              {/* SchoolAura Iconic Pill Button + Circular Play Button */}
              <div className="flex flex-wrap items-center gap-3.5 pt-2">
                <button
                  type="button"
                  onClick={() => setShowDemoModal(true)}
                  className="inline-flex items-center gap-2 px-6 py-3 rounded-full border-2 border-[#F59E0B] text-[#E07A16] hover:bg-[#F59E0B] hover:text-white text-sm font-semibold whitespace-nowrap transition"
                >
                  {home.primary_cta}
                </button>
                <a
                  href="#websites"
                  className="inline-flex items-center gap-2.5 group"
                  title="Explore School Website Designs"
                >
                  <span className="w-11 h-11 rounded-full bg-[#FBBF24] group-hover:bg-[#EE6330] text-white flex items-center justify-center shadow-md ring-4 ring-[#FEF3C7] transition">
                    <Play className="w-4 h-4 fill-current ml-0.5" />
                  </span>
                  <span className="text-xs font-semibold text-[#1D2B4F] group-hover:text-[#EE6330] transition">
                    {home.secondary_cta}
                  </span>
                </a>
              </div>

              {/* Live category switcher — drives the preview collage on the right */}
              <div className="flex flex-wrap items-center gap-2 pt-3 text-xs font-medium text-[#1D2B4F]">
                {!heroCategories.length
                  ? (home.flow_pills || []).map((pill, idx) => (
                      <React.Fragment key={`${pill}-${idx}`}>
                        {idx > 0 && <ArrowRight className="w-3.5 h-3.5 text-[#EE6330]" />}
                        <span className="px-3 py-1 rounded-full bg-[#FFF7ED] border border-[#FED7AA]">{pill}</span>
                      </React.Fragment>
                    ))
                  : heroCategories.map((cat, idx) => {
                      const on = heroCat?.key === cat.key;
                      return (
                        <button
                          key={cat.key}
                          type="button"
                          onClick={() => {
                            setHeroCatIdx(idx);
                            setHeroPinned(true);
                          }}
                          aria-pressed={on}
                          className={`inline-flex items-center gap-1 px-3 py-1 rounded-full border transition ${
                            on
                              ? 'bg-[#1D2B4F] text-white border-[#1D2B4F] shadow-sm'
                              : 'bg-[#FFF7ED] border-[#FED7AA] hover:border-[#EE6330] hover:text-[#EE6330]'
                          }`}
                        >
                          <span aria-hidden>{cat.emoji}</span>
                          {chipLabel(cat)}
                        </button>
                      );
                    })}
              </div>
            </div>

            {/* Right: Signature Large Warm Saffron Circle + Floating Multi-Screen UI Collage */}
            <div
              className="lg:col-span-7 relative py-4"
              onMouseEnter={() => setHeroPaused(true)}
              onMouseLeave={() => setHeroPaused(false)}
            >
              {/* Warm Golden Circle Backdrop */}
              <div className="absolute -right-12 top-1/2 -translate-y-1/2 w-[360px] h-[360px] sm:w-[470px] sm:h-[470px] rounded-full bg-gradient-to-br from-[#FBBF24] via-[#F59E0B] to-[#F48C20] pointer-events-none" />

              {/* Multi-Screen Floating Dashboard & Website Collage */}
              <div className="relative z-10 grid grid-cols-12 gap-3.5 items-stretch">
                {/* Screen 1: Dynamic Cloud ERP Analytics Dashboard */}
                <div
                  onMouseEnter={() => setHeroPaused(true)}
                  onMouseLeave={() => setHeroPaused(false)}
                  className="col-span-12 sm:col-span-7 rounded-xl bg-white shadow-xl border border-gray-100 overflow-hidden animate-float-gentle flex flex-col"
                >
                  <div className="px-3 py-2 bg-[#F8FAFC] border-b border-gray-100 flex items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5">
                      <span className="w-2 h-2 rounded-full bg-[#EE6330]" />
                      <span className="w-2 h-2 rounded-full bg-[#FBBF24]" />
                      <span className="w-2 h-2 rounded-full bg-[#22C55E]" />
                    </div>
                    <div className="flex items-center gap-1">
                      {HERO_ERP_VIEWS.map((view, idx) => (
                        <button
                          key={view.id}
                          type="button"
                          onClick={() => setHeroViewIdx(idx)}
                          className={`px-2 py-0.5 rounded-full text-[10px] font-semibold transition ${
                            idx === heroViewIdx
                              ? 'bg-[#1D2B4F] text-white'
                              : 'text-gray-500 hover:bg-gray-200/70'
                          }`}
                        >
                          {view.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="flex flex-1 min-h-[198px]">
                    {/* Mini Deep Navy Sidebar */}
                    <div className="w-9 bg-[#1D2B4F] py-3 flex flex-col items-center gap-2.5 shrink-0">
                      <span className="w-5 h-5 rounded-md bg-gradient-to-br from-[#FBBF24] to-[#EE6330] flex items-center justify-center text-[9px] font-bold text-white">
                        E
                      </span>
                      <span className="w-4 h-1 rounded-full bg-[#FBBF24]" />
                      <span className="w-4 h-1 rounded-full bg-white/30" />
                      <span className="w-4 h-1 rounded-full bg-white/30" />
                      <span className="w-4 h-1 rounded-full bg-white/30" />
                      <span className="mt-auto w-2 h-2 rounded-full bg-[#22C55E]" />
                    </div>

                    {/* Dynamic Chart & Metric Area */}
                    <div className="flex-1 p-3.5 flex flex-col justify-between bg-gradient-to-br from-white via-white to-[#FFFBF2]">
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <p className="text-[11px] font-bold text-[#1D2B4F] truncate">
                            {heroCat?.workspace || `${brandName} Cloud ERP`}
                          </p>
                          <p className="text-[10px] text-gray-500 truncate">{activeHeroView.subtitle}</p>
                        </div>
                        <span
                          className="px-2 py-0.5 rounded-full text-[10px] font-bold text-white shrink-0 transition-colors"
                          style={{ backgroundColor: activeHeroView.accent }}
                        >
                          {activeHeroView.badge}
                        </span>
                      </div>

                      {/* Animated Column & Trend Graph (period labels are real dates) */}
                      <div className="mt-3 pt-2 border-t border-gray-100">
                        <div className="h-[88px] flex items-end justify-between gap-2 px-1">
                          {activeHeroView.bars.map((bar, barIdx) => (
                            <div
                              key={`${bar.label}-${barIdx}`}
                              className="flex-1 flex flex-col items-center justify-end h-full gap-1"
                            >
                              <div className="w-full h-full bg-[#FFF7ED] rounded-t-md flex items-end overflow-hidden">
                                <div
                                  className="w-full rounded-t-md transition-all duration-500"
                                  style={{
                                    height: `${bar.pct}%`,
                                    background: `linear-gradient(180deg, ${activeHeroView.accent}, #FBBF24)`,
                                  }}
                                />
                              </div>
                              <span className="text-[9px] font-semibold text-gray-500">
                                {bar.label}
                              </span>
                            </div>
                          ))}
                        </div>
                      </div>

                      <div className="mt-2 pt-2 border-t border-gray-100 flex items-center justify-between gap-2 text-[10px]">
                        <span className="inline-flex items-center gap-1.5 font-semibold text-emerald-700 shrink-0">
                          <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse" />
                          Real-time Cloud Sync
                        </span>
                        {heroCat?.themeLabel || heroCat?.demoBrand ? (
                          <span className="inline-flex items-center gap-1.5 min-w-0 text-gray-500 font-medium">
                            <span
                              className="w-2 h-2 rounded-full ring-1 ring-black/5 shrink-0"
                              style={{ backgroundColor: heroCat.swatch }}
                            />
                            <span className="truncate">
                              {(heroCat.themeLabel || `${chipLabel(heroCat)} design`)} · {heroCat.demoBrand || heroCat.label}
                            </span>
                          </span>
                        ) : null}
                      </div>
                    </div>
                  </div>
                </div>

                {/* Screen 2: Mini KPI Dashboard Card — counts come from live data */}
                <div className="col-span-6 sm:col-span-5 rounded-xl bg-white shadow-xl border border-gray-100 p-3.5 flex flex-col justify-between">
                  <div className="flex items-center justify-between border-b border-gray-100 pb-2">
                    <span className="text-[11px] font-bold text-[#1D2B4F]">📊 Business Today</span>
                    <span className="text-[10px] font-semibold text-emerald-600">Live</span>
                  </div>
                  <div className="grid grid-cols-2 gap-2 my-2.5">
                    {heroKpis.map((kpi, idx) => {
                      const st = KPI_CARD_STYLES[idx % KPI_CARD_STYLES.length];
                      return (
                        <div key={`${kpi.label}-${idx}`} className={`rounded-lg ${st.box} p-2 text-center`}>
                          <p className={`text-base font-bold ${st.val}`}>{kpi.value}</p>
                          <p className="text-[10px] text-gray-600 leading-tight">{kpi.label}</p>
                        </div>
                      );
                    })}
                  </div>
                  <div className="text-[10px] font-semibold text-[#1D2B4F] flex items-center justify-between gap-2">
                    <span className="truncate">🎨 {heroThemeTotal} Themes Ready</span>
                    <a
                      href={previewSrc}
                      target="_blank"
                      rel="noreferrer"
                      className="text-[#EE6330] hover:underline shrink-0"
                    >
                      View →
                    </a>
                  </div>
                </div>

                {/* Screen 3: Mini Enquiries Queue — rows follow the active category */}
                <div className="col-span-6 sm:col-span-6 rounded-xl bg-white shadow-xl border border-gray-100 p-3.5 space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] font-bold text-[#1D2B4F] truncate">📝 New Enquiries</span>
                    <span className="px-2 py-0.5 rounded-full bg-[#FFF7ED] text-[#EE6330] text-[10px] font-semibold shrink-0">
                      {heroCat ? `${heroCat.clients} live` : 'Live'}
                    </span>
                  </div>
                  <div className="space-y-1.5 text-[11px]">
                    {(heroCat?.enquiries || []).map((row) => (
                      <div key={row.name} className="flex items-center justify-between gap-2 bg-gray-50 px-2.5 py-1.5 rounded-lg">
                        <span className="font-medium text-[#1D2B4F] truncate">{row.name}</span>
                        <span className="text-[#16A34A] font-semibold shrink-0">{row.status}</span>
                      </div>
                    ))}
                  </div>
                </div>

                {/* Screen 4: Mini Payments & Announcements Screen */}
                <div className="col-span-12 sm:col-span-6 rounded-xl bg-white shadow-xl border border-gray-100 p-3.5 space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="text-[11px] font-bold text-[#1D2B4F]">🧾 Payments &amp; Updates</span>
                    <span className="px-2 py-0.5 rounded-full bg-[#ECFDF5] text-[#16A34A] text-[10px] font-semibold">
                      Synced
                    </span>
                  </div>
                  <div className="space-y-1.5 text-[11px]">
                    <div className="flex items-center justify-between gap-2 bg-gray-50 px-2.5 py-1.5 rounded-lg">
                      <span className="font-medium text-[#1D2B4F] truncate">{heroCat?.payments?.label} latest</span>
                      <span className="font-bold text-[#16A34A] shrink-0">{heroCat?.payments?.amount} ✓</span>
                    </div>
                    <div className="flex items-center justify-between gap-2 bg-gray-50 px-2.5 py-1.5 rounded-lg">
                      <span className="font-medium text-[#1D2B4F] truncate">📢 {heroCat?.payments?.note}</span>
                      <span className="text-[#F59E0B] font-semibold shrink-0">{CURRENT_YEAR}</span>
                    </div>
                  </div>
                </div>

                {/* Screen 5: Live theme preview — real category photo + real theme name */}
                {heroCat?.image ? (
                  <a
                    href={heroCat.themeId ? `/theme-preview/${heroCat.themeId}` : previewSrc}
                    target="_blank"
                    rel="noreferrer"
                    className="col-span-12 group relative rounded-xl overflow-hidden border border-white/70 shadow-xl ring-1 ring-black/5"
                    title={`${heroCat.demoBrand || heroCat.themeLabel || heroCat.label} — live theme preview`}
                  >
                    <img
                      src={heroCat.image}
                      alt={`${heroCat.label} website theme preview`}
                      loading="lazy"
                      className="w-full h-[104px] object-cover transition-transform duration-500 group-hover:scale-105"
                    />
                    <div className="absolute inset-0 bg-gradient-to-t from-[#0B1226]/88 via-[#0B1226]/30 to-transparent" />
                    <div className="absolute inset-x-0 bottom-0 p-2.5 flex items-end justify-between gap-2">
                      <div className="min-w-0">
                        <p className="text-[10px] font-bold uppercase tracking-wider text-[#FBBF24]">
                          {heroCat.emoji} {heroCat.previewBrand}
                        </p>
                        <p className="text-[11px] font-bold text-white truncate">
                          {heroCat.previewTitle}
                        </p>
                      </div>
                      <span className="shrink-0 inline-flex items-center gap-1 px-2 py-1 rounded-full bg-white/95 text-[10px] font-bold text-[#1D2B4F]">
                        {heroCat.themeLabel || 'Preview'} <ArrowRight className="w-3 h-3" />
                      </span>
                    </div>
                  </a>
                ) : null}
              </div>
            </div>
          </div>
        </section>

        {/* Trust Strip — only approved portfolio clients; hidden when none exist */}
        {trustStripItems.length > 0 && (
          <section className="py-6 bg-white border-y border-gray-100">
            <div className="max-w-7xl mx-auto px-4 sm:px-6 grid grid-cols-2 lg:grid-cols-4 gap-4 items-center">
              {trustStripItems.map((item, idx) => (
                <div
                  key={`${item.name}-${idx}`}
                  title={item.place ? `${item.name} · ${item.place}` : item.name}
                  className="flex items-center justify-center gap-2.5 px-3 py-2.5 rounded-xl bg-[#FFFDF9] border border-gray-100 min-w-0"
                >
                  <span className="px-2 py-0.5 rounded bg-[#FFF0E0] text-[#EE6330] text-[11px] font-bold shrink-0">
                    {item.badge}
                  </span>
                  <span className="text-xs font-semibold text-[#1D2B4F] min-w-0 leading-tight line-clamp-2">
                    {item.name}
                    {item.place ? <span className="text-gray-400 font-medium"> · {item.place}</span> : null}
                  </span>
                </div>
              ))}
            </div>
          </section>
        )}

        {/* ⚡ AI Website Builder — Build a Full School Website in 1 Click */}
        <section id="ai-builder" className="scroll-mt-20 relative overflow-hidden bg-[#0B1226] text-white">
          <div className="absolute -top-24 -right-24 w-96 h-96 rounded-full bg-[#EE6330]/25 blur-3xl" />
          <div className="absolute -bottom-28 -left-20 w-96 h-96 rounded-full bg-[#F59E0B]/20 blur-3xl" />
          <div className="relative max-w-7xl mx-auto px-4 sm:px-6 py-16 grid grid-cols-1 lg:grid-cols-2 gap-10 items-center">
            <div>
              <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-white/10 border border-white/20 text-[11px] font-bold uppercase tracking-wider text-[#FBBF24]">
                <Sparkles className="w-3.5 h-3.5" /> New · AI in One Click
              </span>
              <h2 className="text-3xl sm:text-4xl font-black leading-tight mt-3">
                Build a Complete Business Website
                <span className="block bg-gradient-to-r from-[#F59E0B] to-[#EE6330] bg-clip-text text-transparent">
                  in 1 Click with AI
                </span>
              </h2>
              <p className="text-sm text-white/70 mt-3 max-w-lg">
                Pick your category and fill your business name, logo and services once. AI writes the header,
                hero, About Us, services, gallery, FAQs, Contact and footer — then you review and publish.
              </p>

              <div className="grid grid-cols-2 gap-2.5 mt-5 max-w-lg">
                {[
                  'Header & Footer auto-filled',
                  'About Us + owner message',
                  'Services & Programmes',
                  'Enquiry & Pricing block',
                  'Gallery / work cards',
                  'Customer FAQs + Contact',
                ].map((t) => (
                  <div key={t} className="flex items-start gap-1.5 text-[11px] font-semibold text-white/80">
                    <CheckCircle2 className="w-3.5 h-3.5 mt-0.5 text-emerald-400 shrink-0" /> {t}
                  </div>
                ))}
              </div>

              <div className="flex flex-wrap items-center gap-2.5 mt-6">
                <Link
                  to={school ? '/ai-website-builder' : '/login'}
                  className="inline-flex items-center gap-1.5 px-5 py-2.5 rounded-full bg-gradient-to-r from-[#F59E0B] to-[#EE6330] text-white text-xs font-bold shadow-lg hover:opacity-95"
                >
                  <Wand2 className="w-3.5 h-3.5" /> Generate My Website
                </Link>
                <button
                  type="button"
                  onClick={() => setShowDemoModal(true)}
                  className="inline-flex items-center gap-1.5 px-5 py-2.5 rounded-full border border-white/25 text-white text-xs font-bold hover:bg-white/10"
                >
                  <Play className="w-3.5 h-3.5" /> See how it works
                </button>
              </div>
              <p className="text-[11px] text-white/45 mt-3">
                Daily AI generation limits keep your website fresh — no unlimited token burn.
              </p>
            </div>

            {/* Mini AI → Website animation mock */}
            <div className="relative">
              <div className="rounded-2xl bg-white/[0.06] border border-white/15 p-3.5 backdrop-blur shadow-2xl">
                <div className="flex items-center gap-1.5 mb-2.5">
                  <span className="w-2 h-2 rounded-full bg-rose-400" />
                  <span className="w-2 h-2 rounded-full bg-amber-300" />
                  <span className="w-2 h-2 rounded-full bg-emerald-400" />
                  <span className="ml-2 text-[10px] font-semibold text-white/50">
                    {aiShowcase.schoolName}
                  </span>
                  <span className="ml-auto text-[9px] font-black uppercase px-2 py-0.5 rounded-full bg-emerald-400/20 text-emerald-300">
                    {aiShowcase.stepLabel}
                  </span>
                </div>

                <div className="rounded-xl overflow-hidden bg-white">
                  <div className="px-3 py-2 flex items-center justify-between" style={{ backgroundColor: aiShowcase.hex }}>
                    <span className="text-[9px] font-black uppercase tracking-wide text-white">
                      {aiShowcase.schoolName}
                    </span>
                    <div className="flex gap-1.5 text-[7px] font-bold text-white/80">
                      {['Home', 'About', 'Services', 'Pricing', 'Contact'].map((n) => (
                        <span key={n}>{n}</span>
                      ))}
                    </div>
                  </div>
                  <div className="px-4 py-5 text-center" style={{ background: `linear-gradient(180deg, ${aiShowcase.hex}12, #fff)` }}>
                    <div className="text-[8px] font-black uppercase tracking-widest" style={{ color: aiShowcase.hex }}>
                      {aiShowcase.tagline}
                    </div>
                    <div className="text-sm font-black text-[#1D2B4F] mt-1 leading-tight">{aiShowcase.hero}</div>
                    <div className="text-[8px] text-slate-500 mt-1.5 max-w-[250px] mx-auto">{aiShowcase.subtitle}</div>
                    <div className="flex justify-center gap-1.5 mt-2.5">
                      <span className="px-2 py-1 rounded text-[7px] font-bold text-white" style={{ backgroundColor: aiShowcase.hex }}>
                        Get Started
                      </span>
                      <span className="px-2 py-1 rounded text-[7px] font-bold border" style={{ borderColor: aiShowcase.hex, color: aiShowcase.hex }}>
                        Book a Visit
                      </span>
                    </div>
                  </div>

                  <div className="px-3 pb-3 space-y-1.5">
                    {aiShowcase.rows.map((row, idx) => (
                      <div
                        key={row.label}
                        className={`flex items-center justify-between rounded-lg border border-slate-100 px-2 py-1.5 transition ${
                          aiShowcase.activeRow === idx ? 'bg-amber-50 border-amber-200' : 'bg-white'
                        }`}
                      >
                        <span className="text-[8px] font-bold text-slate-500 uppercase tracking-wide">{row.label}</span>
                        <span className="text-[8px] font-semibold text-slate-700 truncate max-w-[150px]">{row.value}</span>
                        <span className="w-3.5 h-3.5 rounded-full bg-emerald-100 text-emerald-600 flex items-center justify-center text-[8px] font-black">
                          ✓
                        </span>
                      </div>
                    ))}
                  </div>

                  <div className="px-3 py-2 text-[8px] text-white" style={{ backgroundColor: aiShowcase.hex }}>
                    <span className="font-black uppercase">{aiShowcase.schoolName}</span>
                    <span className="opacity-75"> · {aiShowcase.footer}</span>
                  </div>
                </div>
              </div>
              <div className="absolute -bottom-3 -right-2 px-3 py-1.5 rounded-full bg-[#FBBF24] text-[#0B1226] text-[10px] font-black shadow-lg">
                ⚡ 1 Click → Ready
              </div>
            </div>
          </div>
        </section>

        {/* Vidyalaya-Style Centered Orange Headline + Connected Arrow Workflow + Live Workspace */}
        <section id="features" className="scroll-mt-20 py-16 bg-[#FFFDF9] border-b border-orange-100/70">
          <div className="max-w-7xl mx-auto px-4 sm:px-6 space-y-12">
            <div className="text-center max-w-3xl mx-auto">
              <h2 className="text-2xl sm:text-3xl font-bold text-[#E85D26]">
                {features.heading}
              </h2>
              <p className="text-sm text-gray-600 mt-2">
                {features.subtitle}
              </p>
            </div>

            {/* Connected Visual Step Boxes with Animated Arrows */}
            <div className="flex flex-col md:flex-row items-stretch gap-3">
              {(features.steps || []).map((step, idx, arr) => {
                const isLast = idx === arr.length - 1;
                return (
                  <React.Fragment key={`${step.title}-${idx}`}>
                    <div
                      className={`flex-1 rounded-xl p-4 space-y-2 shadow-sm ${
                        isLast
                          ? 'bg-gradient-to-br from-[#FFF7ED] to-white border-2 border-[#F59E0B]'
                          : 'bg-white border border-orange-200/80'
                      }`}
                    >
                      <div className="flex items-center justify-between">
                        <span className="text-2xl">{step.emoji}</span>
                        <span
                          className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${
                            STEP_BADGE_STYLES[idx % STEP_BADGE_STYLES.length]
                          }`}
                        >
                          {step.badge}
                        </span>
                      </div>
                      <p className="text-sm font-bold text-[#1D2B4F]">{step.title}</p>
                      <p className="text-[11px] text-gray-600">{step.desc}</p>
                    </div>
                    {!isLast && (
                      <div className="hidden md:flex items-center justify-center text-[#F59E0B] animate-arrow">
                        <ArrowRight className="w-5 h-5" />
                      </div>
                    )}
                  </React.Fragment>
                );
              })}
            </div>

          </div>
        </section>

        {/* Managed Website Designs — every business category */}
        <section id="websites" className="scroll-mt-20 py-16 bg-white border-b border-gray-100">
          <div className="max-w-7xl mx-auto px-4 sm:px-6">
            <div className="flex flex-wrap items-end justify-between gap-4 mb-9">
              <div>
                <p className="text-xs font-bold uppercase tracking-wider text-[#EE6330]">
                  {websites.eyebrow}
                </p>
                <h2 className="text-2xl sm:text-3xl font-bold text-[#1D2B4F] mt-1">
                  {websites.heading}
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setShowDemoModal(true)}
                className="inline-flex items-center gap-1.5 px-5 py-2.5 rounded-full bg-gradient-to-r from-[#F59E0B] to-[#EE6330] text-white text-xs font-semibold shadow-sm whitespace-nowrap transition hover:opacity-95"
              >
                {websites.cta_label}
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </div>

            {portfolioCategories.length > 0 && (
              <div className="flex gap-1.5 overflow-x-auto pb-1 mb-6">
                {portfolioCategories.map((cat) => {
                  const on = (activeCategory?.key || '') === cat.key;
                  return (
                    <button
                      key={cat.key}
                      type="button"
                      onClick={() => {
                        setPortfolioCat(cat.key);
                        setExpandedCat('');
                      }}
                      className={`shrink-0 px-3.5 py-2 rounded-full text-[11px] font-bold border transition ${
                        on
                          ? 'bg-[#1D2B4F] text-white border-[#1D2B4F]'
                          : 'bg-white text-gray-600 border-gray-200 hover:border-[#EE6330] hover:text-[#EE6330]'
                      }`}
                    >
                      {cat.label}
                      <span className={`ml-1.5 ${on ? 'text-white/70' : 'text-gray-400'}`}>
                        {cat.total ?? ((cat.themes?.length || 0) + (cat.clients?.length || 0))}
                      </span>
                    </button>
                  );
                })}
              </div>
            )}

            {activeCategory && (
              <p className="text-xs text-gray-500 mb-5 max-w-2xl">{activeCategory.blurb}</p>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5">
              {visibleClients.map((sch) => {
                const previewHref = `${siteHref(sch.category || activeCategory?.key, sch.slug)}${
                  sch.preview_theme ? `?preview_theme=${encodeURIComponent(sch.preview_theme)}` : ''
                }`;
                return (
                  <div
                    key={`client-${sch.slug}`}
                    className="group rounded-2xl border border-gray-200 bg-white overflow-hidden hover:shadow-lg hover:border-[#F59E0B] transition flex flex-col"
                  >
                    <div className="relative bg-gray-100 overflow-hidden border-b border-gray-100">
                      <ThemeLivePreview src={previewHref} title={sch.name} height={900} />
                    </div>
                    <div className="p-4 flex items-center justify-between gap-2">
                      <h3 className="text-sm font-bold text-[#1D2B4F] truncate">{sch.name}</h3>
                      <a
                        href={previewHref}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-1 px-3 py-1.5 rounded-full bg-[#FFF7ED] hover:bg-[#EE6330] text-[#EE6330] hover:text-white text-xs font-semibold whitespace-nowrap transition"
                      >
                        Preview
                        <ExternalLink className="w-3 h-3" />
                      </a>
                    </div>
                  </div>
                );
              })}

              {visibleThemes.map((theme) => {
                const previewHref = `/theme-preview/${theme.id}`;
                return (
                  <div
                    key={`theme-${theme.id}`}
                    className="group rounded-2xl border border-gray-200 bg-white overflow-hidden hover:shadow-lg hover:border-[#F59E0B] transition flex flex-col"
                  >
                    <div className="relative bg-gray-100 overflow-hidden border-b border-gray-100">
                      <ThemeLivePreview src={previewHref} title={theme.label} height={900} />
                    </div>
                    <div className="p-4 flex items-center justify-between gap-2">
                      <div className="min-w-0">
                        <h3 className="text-sm font-bold text-[#1D2B4F] truncate">{theme.label}</h3>
                        <p className="text-[10px] font-semibold text-gray-400 truncate">
                          {theme.tag || activeCategory?.short}
                        </p>
                      </div>
                      <a
                        href={previewHref}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-1 px-3 py-1.5 rounded-full bg-[#FFF7ED] hover:bg-[#EE6330] text-[#EE6330] hover:text-white text-xs font-semibold whitespace-nowrap transition"
                      >
                        Preview
                        <ExternalLink className="w-3 h-3" />
                      </a>
                    </div>
                  </div>
                );
              })}
            </div>

            {visibleThemes.length === 0 && visibleClients.length === 0 && (
              <div className="rounded-2xl border border-dashed border-orange-200 bg-white p-10 text-center text-xs font-semibold text-gray-500">
                This category is being designed — new themes appear here automatically.
              </div>
            )}

            {hiddenCount > 0 && (
              <div className="mt-6 flex flex-col sm:flex-row items-center justify-center gap-3">
                <p className="text-[11px] font-semibold text-gray-500">
                  Showing {visibleThemes.length + visibleClients.length} of{' '}
                  {activeCategory?.total ?? visibleThemes.length + visibleClients.length}{' '}
                  {activeCategory?.label} designs
                </p>
                <button
                  type="button"
                  onClick={() => setExpandedCat(showAll ? '' : activeCategory?.key || '')}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full border border-[#EE6330] text-[#EE6330] hover:bg-[#EE6330] hover:text-white text-[11px] font-bold transition"
                >
                  {showAll ? 'Show fewer' : `View all ${activeCategory?.total} designs`}
                  {showAll ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
                </button>
              </div>
            )}

            {overflowClients > 0 && (
              <p className="mt-4 text-center text-[11px] font-semibold text-gray-400">
                {showAll
                  ? `+${overflowClients} more live client sites in this category — open the Design Portfolio page to browse all.`
                  : `+${overflowClients} more client sites available.`}
              </p>
            )}
          </div>
        </section>

        {/* Instant Experience — Dynamic Related Schools */}
        {SHOW_LIVE_DEMO && (
        <section id="demo" className="scroll-mt-20 py-16 bg-[#FFF9F0] border-b border-orange-100">
          <div className="max-w-7xl mx-auto px-4 sm:px-6">
            <div className="flex flex-wrap items-end justify-between gap-4 mb-8">
              <div>
                <p className="text-xs font-bold uppercase tracking-wider text-[#EE6330]">
                  {liveDemo.eyebrow}
                </p>
                <h2 className="text-2xl sm:text-3xl font-bold text-[#1D2B4F] mt-1">
                  {liveDemo.heading}
                </h2>
              </div>
              <Link
                to="/login"
                className="inline-flex items-center gap-1 text-xs font-bold text-[#EE6330] hover:underline"
              >
                {liveDemo.login_link_label} <ArrowRight className="w-3.5 h-3.5" />
              </Link>
            </div>

            {relatedSchools.length === 0 ? (
              <div className="rounded-2xl border border-dashed border-orange-200 bg-white p-10 text-center text-xs font-semibold text-gray-500">
                Campuses are being onboarded — this list updates automatically.
              </div>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                {relatedSchools.map((sch, idx) => {
                  const portal = livePortals.find((p) => p.name === sch.name);
                  return (
                    <div
                      key={`${sch.id || sch.name}-${idx}`}
                      className="group rounded-2xl border border-orange-200/70 bg-white hover:border-[#EE6330] hover:shadow-md p-5 flex flex-col justify-between gap-4 transition"
                    >
                      <div className="space-y-2.5">
                        <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-[#FFF7ED] text-[#EE6330] text-[11px] font-semibold">
                          <Building2 className="w-3.5 h-3.5" />
                          {sch.board} · {sch.city}
                        </span>
                        <h3 className="text-sm font-bold text-[#1D2B4F] leading-snug">{sch.name}</h3>
                        <div className="flex flex-wrap items-center gap-1.5 text-[10px] font-semibold text-gray-500">
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-gray-100">
                            <Users className="w-3 h-3" /> {sch.students} students
                          </span>
                          <span
                            className={`px-2 py-0.5 rounded-full ${
                              sch.is_published
                                ? 'bg-emerald-50 text-emerald-700'
                                : 'bg-gray-100 text-gray-500'
                            }`}
                          >
                            {sch.is_published ? 'Website Live' : 'Website Soon'}
                          </span>
                        </div>
                      </div>

                      <div className="flex items-center justify-between gap-2 pt-3 border-t border-gray-100">
                        {portal ? (
                          <button
                            type="button"
                            disabled={Boolean(busyEmail)}
                            onClick={() => openPortal(portal)}
                            className="inline-flex items-center gap-1 text-xs font-bold text-[#EE6330] disabled:opacity-50"
                          >
                            {busyEmail === portal.email ? 'Opening...' : 'Open Portal'}
                            <ArrowRight className="w-4 h-4 group-hover:translate-x-1 transition" />
                          </button>
                        ) : (
                          <span className="text-[11px] font-semibold text-gray-400">Onboarding</span>
                        )}
                        {sch.slug ? (
                          <a
                            href={siteHref(sch.category, sch.slug)}
                            target="_blank"
                            rel="noreferrer"
                            className="inline-flex items-center gap-1 px-3 py-1.5 rounded-full bg-[#FFF7ED] hover:bg-[#EE6330] text-[#EE6330] hover:text-white text-[11px] font-semibold transition"
                          >
                            Visit Site <ExternalLink className="w-3 h-3" />
                          </a>
                        ) : null}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </section>
        )}

        {/* Client Reviews / Testimonials (CMS managed) */}
        {SHOW_TESTIMONIALS && (
        <section id="reviews" className="scroll-mt-20 py-16 bg-white border-b border-gray-100">
          <div className="max-w-7xl mx-auto px-4 sm:px-6">
            <div className="text-center max-w-2xl mx-auto mb-9">
              <p className="text-xs font-bold uppercase tracking-wider text-[#EE6330]">
                {testimonials.eyebrow}
              </p>
              <h2 className="text-2xl sm:text-3xl font-bold text-[#1D2B4F] mt-1">
                {testimonials.heading}
              </h2>
              <p className="text-sm text-gray-500 mt-2">{testimonials.subtitle}</p>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
              {(testimonials.items || []).map((rev, idx) => (
                <div
                  key={`${rev.name}-${idx}`}
                  className="rounded-2xl border border-gray-200 bg-[#FFFDF9] p-5 flex flex-col gap-3 hover:shadow-md hover:border-[#F59E0B] transition"
                >
                  <div className="flex items-center gap-1">
                    {Array.from({ length: 5 }).map((_, i) => (
                      <Star
                        key={i}
                        className={`w-3.5 h-3.5 ${
                          i < Number(rev.rating || 5)
                            ? 'text-[#F59E0B] fill-[#F59E0B]'
                            : 'text-gray-300'
                        }`}
                      />
                    ))}
                  </div>
                  <p className="text-xs leading-relaxed text-gray-700">“{rev.quote}”</p>
                  <div className="flex items-center gap-2.5 pt-2 border-t border-gray-200/70">
                    <div className="w-8 h-8 rounded-full bg-gradient-to-br from-[#F59E0B] to-[#EE6330] text-white text-xs font-bold flex items-center justify-center">
                      {(rev.name || 'S').slice(0, 1).toUpperCase()}
                    </div>
                    <div>
                      <div className="text-xs font-bold text-[#1D2B4F]">
                        {rev.name}
                        {rev.role ? <span className="text-gray-400 font-medium"> · {rev.role}</span> : null}
                      </div>
                      <div className="text-[10px] text-gray-500">{rev.meta}</div>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </section>
        )}

        {/* Pricing (Super Admin plan catalogue — limits are enforced app-wide) */}
        {plans.length > 0 && (
          <section id="pricing" className="scroll-mt-20 py-16 bg-white border-b border-gray-100">
            <div className="max-w-6xl mx-auto px-4 sm:px-6">
              <div className="text-center max-w-2xl mx-auto mb-10">
                <p className="text-xs font-bold uppercase tracking-wider text-[#EE6330]">{pricing.eyebrow}</p>
                <h2 className="text-2xl sm:text-3xl font-bold text-[#1D2B4F] mt-1">
                  {pricing.heading}
                </h2>
                <p className="text-sm text-gray-500 mt-2">
                  {pricing.subtitle}
                </p>
              </div>
              <div className={`grid gap-5 ${plans.length > 3 ? 'md:grid-cols-2 xl:grid-cols-4' : 'md:grid-cols-3'}`}>
                {plans.map((plan, planIdx) => {
                  const featured = plans.length >= 2 && planIdx === 1;
                  return (
                    <div
                      key={plan.id}
                      className={`relative flex flex-col rounded-3xl border p-6 ${
                        featured
                          ? 'border-[#EE6330] bg-gradient-to-b from-[#FFF7ED] to-white shadow-lg'
                          : 'border-gray-200 bg-white shadow-sm'
                      }`}
                    >
                      {featured && (
                        <span className="absolute -top-3 left-6 rounded-full bg-[#EE6330] px-3 py-1 text-[10px] font-bold uppercase tracking-wide text-white">
                          Most popular
                        </span>
                      )}
                      <div className="text-sm font-bold text-[#1D2B4F]">{plan.name}</div>
                      <div className="mt-2 flex items-end gap-1">
                        {plan.custom_price ? (
                          <span className="text-3xl font-extrabold text-[#1D2B4F]">Custom</span>
                        ) : (
                          <>
                            <span className="text-3xl font-extrabold text-[#1D2B4F]">
                              ₹{Number(plan.price || 0).toLocaleString('en-IN')}
                            </span>
                            <span className="mb-1 text-xs font-semibold text-gray-400">
                              /{plan.billing_cycle_label?.toLowerCase() || 'month'}
                            </span>
                          </>
                        )}
                      </div>
                      <p className="mt-2 min-h-[36px] text-xs leading-relaxed text-gray-500">{plan.description}</p>
                      <ul className="mt-4 flex-1 space-y-2">
                        {(plan.limit_lines || []).map((line) => (
                          <li key={line} className="flex items-start gap-2 text-xs text-gray-700">
                            <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-500" />
                            {line}
                          </li>
                        ))}
                        {(plan.features || []).slice(0, 3).map((feature) => (
                          <li key={feature} className="flex items-start gap-2 text-xs text-gray-500">
                            <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-orange-300" />
                            {feature}
                          </li>
                        ))}
                      </ul>
                      <button
                        type="button"
                        onClick={() => {
                          document.getElementById('contact')?.scrollIntoView({ behavior: 'smooth' });
                        }}
                        className={`mt-5 w-full rounded-full px-4 py-2.5 text-xs font-bold transition ${
                          featured
                            ? 'bg-[#EE6330] text-white hover:bg-[#d9582a]'
                            : 'border border-gray-300 text-[#1D2B4F] hover:border-[#EE6330] hover:text-[#EE6330]'
                        }`}
                      >
                        {plan.custom_price ? (pricing.cta_custom_label || 'Talk to us') : (pricing.cta_label || 'Book a demo')}
                      </button>
                    </div>
                  );
                })}
              </div>
            </div>
          </section>
        )}

        {/* FAQ (CMS managed) */}
        <section id="faq" className="scroll-mt-20 py-16 bg-[#FFFDF9] border-b border-orange-100/70">
          <div className="max-w-4xl mx-auto px-4 sm:px-6">
            <div className="text-center max-w-2xl mx-auto mb-9">
              <p className="text-xs font-bold uppercase tracking-wider text-[#EE6330]">
                {faqs.eyebrow}
              </p>
              <h2 className="text-2xl sm:text-3xl font-bold text-[#1D2B4F] mt-1">{faqs.heading}</h2>
              <p className="text-sm text-gray-500 mt-2">{faqs.subtitle}</p>
            </div>
            <div className="space-y-3">
              {(faqs.items || []).map((faq, idx) => {
                const open = openFaq === idx;
                return (
                  <div
                    key={`${faq.question}-${idx}`}
                    className={`rounded-2xl border bg-white transition ${
                      open ? 'border-[#EE6330] shadow-sm' : 'border-gray-200 hover:border-orange-200'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => setOpenFaq(open ? -1 : idx)}
                      className="w-full flex items-start justify-between gap-3 text-left px-5 py-4"
                    >
                      <span className="text-sm font-bold text-[#1D2B4F] leading-snug">
                        {faq.question}
                      </span>
                      <span
                        className={`shrink-0 w-6 h-6 rounded-full flex items-center justify-center text-[#EE6330] transition ${
                          open ? 'bg-[#EE6330] text-white rotate-45' : 'bg-[#FFF7ED]'
                        }`}
                      >
                        <Plus className="w-3.5 h-3.5" />
                      </span>
                    </button>
                    {open && (
                      <div className="px-5 pb-4 -mt-1 text-xs leading-relaxed text-gray-600">
                        {faq.answer}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
            <div className="mt-8 rounded-2xl bg-gradient-to-r from-[#FFF7ED] to-[#FFEDD5] border border-orange-200/70 p-5 flex flex-wrap items-center justify-between gap-3">
              <div>
                <div className="text-sm font-bold text-[#1D2B4F]">Still have a question?</div>
                <div className="text-[11px] text-gray-600 mt-0.5">
                  Talk to our team — we reply within one working day.
                </div>
              </div>
              <div className="flex items-center gap-2">
                <a
                  href={`mailto:${primaryEmail}`}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-white border border-orange-200 text-[#EE6330] text-xs font-semibold hover:bg-[#FFF7ED]"
                >
                  <Mail className="w-3.5 h-3.5" /> Email us
                </a>
                <button
                  type="button"
                  onClick={() => setShowDemoModal(true)}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#EE6330] hover:bg-[#D9541F] text-white text-xs font-bold shadow-sm"
                >
                  Request Demo <ArrowRight className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          </div>
        </section>

        {/* Contact & Demo Section */}
        <section id="contact" className="scroll-mt-20 py-16 bg-white">
          <div className="max-w-7xl mx-auto px-4 sm:px-6">
            <div className="rounded-3xl bg-gradient-to-r from-[#1D2B4F] to-[#263B6B] text-white p-6 sm:p-10 grid grid-cols-1 lg:grid-cols-12 gap-8 items-center shadow-xl">
              <div className="lg:col-span-7 space-y-5">
                <div>
                  <p className="text-xs font-bold uppercase tracking-wider text-[#FBBF24]">
                    {contact.eyebrow}
                  </p>
                  <h2 className="text-2xl sm:text-3xl font-bold text-white mt-1">
                    {contact.heading}
                  </h2>
                </div>

                <div className="flex flex-wrap items-center gap-4">
                  <a
                    href={telHref}
                    className="inline-flex items-center gap-2 px-5 py-3 rounded-full bg-gradient-to-r from-[#F59E0B] to-[#EE6330] text-white text-sm font-bold shadow-md whitespace-nowrap transition hover:opacity-95"
                  >
                    <Phone className="w-4 h-4" />
                    {contact.phone}
                  </a>
                  <span className="inline-flex items-center gap-2 text-sm text-gray-200">
                    <MapPin className="w-4 h-4 text-[#FBBF24] shrink-0" />
                    {contact.address}
                  </span>
                </div>

                <div className="flex flex-wrap gap-2 pt-1">
                  {(contact.emails || []).map((email, idx) => (
                    <a
                      key={`${email}-${idx}`}
                      href={`mailto:${email}`}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-white/10 hover:bg-white/15 border border-white/15 text-xs font-medium text-white transition"
                    >
                      <Mail className="w-3.5 h-3.5 text-[#FBBF24] shrink-0" />
                      {email}
                    </a>
                  ))}
                </div>
              </div>

              <div className="lg:col-span-5">
                <div className="rounded-2xl bg-white text-[#1D2B4F] p-6 shadow-lg">
                  <h3 className="text-base font-bold text-[#1D2B4F]">{contact.form_title}</h3>
                  <form onSubmit={handleDemoSubmit} className="mt-4 space-y-3">
                    <div className="grid grid-cols-2 gap-3">
                      <input
                        type="text"
                        placeholder="Your Name*"
                        value={enquiry.name}
                        onChange={(e) => setEnquiry({ ...enquiry, name: e.target.value })}
                        className="w-full px-4 py-2.5 rounded-xl border border-gray-300 text-sm focus:outline-none focus:border-[#F59E0B]"
                      />
                      <input
                        type="text"
                        placeholder="Business name*"
                        value={enquiry.school}
                        onChange={(e) => setEnquiry({ ...enquiry, school: e.target.value })}
                        className="w-full px-4 py-2.5 rounded-xl border border-gray-300 text-sm focus:outline-none focus:border-[#F59E0B]"
                      />
                    </div>
                    <select
                      value={enquiry.category}
                      onChange={(e) => setEnquiry({ ...enquiry, category: e.target.value })}
                      className="w-full px-4 py-2.5 rounded-xl border border-gray-300 text-sm bg-white text-[#1D2B4F] focus:outline-none focus:border-[#F59E0B]"
                    >
                      <option value="">Business category</option>
                      {catalogItems.map((c) => (
                        <option key={c.key} value={c.key}>{c.label}</option>
                      ))}
                    </select>
                    <div className="grid grid-cols-[92px_1fr] gap-3">
                      <select
                        value={enquiry.dial}
                        onChange={(e) => {
                          const opt = DIAL_OPTIONS.find((d) => d.code === e.target.value);
                          setEnquiry({
                            ...enquiry,
                            dial: e.target.value,
                            country: opt?.country || enquiry.country,
                          });
                        }}
                        className="w-full px-2 py-2.5 rounded-xl border border-gray-300 text-sm bg-white text-[#1D2B4F] focus:outline-none focus:border-[#F59E0B]"
                      >
                        {DIAL_OPTIONS.map((d) => (
                          <option key={`${d.code}-${d.country}`} value={d.code}>{d.code}</option>
                        ))}
                      </select>
                      <input
                        type="tel"
                        inputMode="numeric"
                        placeholder="Contact number*"
                        value={enquiry.phone}
                        onChange={(e) => setEnquiry({ ...enquiry, phone: e.target.value })}
                        className="w-full px-4 py-2.5 rounded-xl border border-gray-300 text-sm focus:outline-none focus:border-[#F59E0B]"
                      />
                    </div>
                    <input
                      type="email"
                      placeholder="Email"
                      value={enquiry.email}
                      onChange={(e) => setEnquiry({ ...enquiry, email: e.target.value })}
                      className="w-full px-4 py-2.5 rounded-xl border border-gray-300 text-sm focus:outline-none focus:border-[#F59E0B]"
                    />
                    <button
                      type="submit"
                      disabled={submittingDemo}
                      className="w-full inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-full bg-gradient-to-r from-[#F59E0B] to-[#EE6330] text-white text-sm font-semibold shadow-sm hover:opacity-95 disabled:opacity-60 transition"
                    >
                      {submittingDemo ? 'Submitting...' : 'Submit'}
                      <ArrowRight className="w-4 h-4" />
                    </button>
                  </form>
                </div>
              </div>
            </div>
          </div>
        </section>
      </main>

      {/* Deep Navy Corporate Footer */}
      <footer className="bg-[#131E3A] text-gray-300 border-t border-white/10">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 py-12 grid grid-cols-1 md:grid-cols-2 lg:grid-cols-12 gap-8">
          <div className="lg:col-span-4 space-y-3">
            <div className="flex items-center gap-2.5">
              <BrandMark className="w-9 h-9" />
              <div>
                <p className="font-bold text-base text-white leading-none">{brand.name}</p>
                <p className="text-[11px] font-semibold text-[#FBBF24] mt-0.5">
                  {brand.footer_powered_by}
                </p>
              </div>
            </div>
            <div className="space-y-1.5 text-xs text-gray-300 pt-2">
              <p className="flex items-start gap-2">
                <MapPin className="w-4 h-4 text-[#FBBF24] mt-0.5 shrink-0" />
                <span>{contact.address}</span>
              </p>
              <p className="flex items-center gap-2">
                <Phone className="w-4 h-4 text-[#FBBF24] shrink-0" />
                <a href={telHref} className="hover:text-white font-semibold">
                  {contact.phone}
                </a>
              </p>
            </div>
          </div>

          <div className="lg:col-span-3 space-y-2.5">
            <h4 className="text-xs font-bold uppercase tracking-wider text-white">Platform</h4>
            <ul className="space-y-2 text-xs text-gray-400">
              <li>
                <a href="#features" className="hover:text-white transition">
                  Enquiry &amp; Lead CRM
                </a>
              </li>
              <li>
                <a href="#features" className="hover:text-white transition">
                  Appointments &amp; Team
                </a>
              </li>
              <li>
                <a href="#features" className="hover:text-white transition">
                  Billing &amp; Receipts
                </a>
              </li>
              <li>
                <a href="#websites" className="hover:text-white transition">
                  Design Portfolio
                </a>
              </li>
            </ul>
          </div>

          <div className="lg:col-span-3 space-y-2.5">
            <h4 className="text-xs font-bold uppercase tracking-wider text-white">
              SELECTION AIM Contact
            </h4>
            <ul className="space-y-2 text-xs text-gray-200">
              {(contact.emails || []).map((email, idx) => (
                <li key={`${email}-${idx}`}>
                  <a href={`mailto:${email}`} className="hover:text-[#FBBF24] transition">
                    {email}
                  </a>
                </li>
              ))}
            </ul>
          </div>

          <div className="lg:col-span-2 space-y-2.5">
            <h4 className="text-xs font-bold uppercase tracking-wider text-white">Access</h4>
            <ul className="space-y-2 text-xs text-gray-400">
              <li>
                <Link
                  to={school ? homePathFor(school) : '/login'}
                  className="hover:text-white transition"
                >
                  {school ? 'Dashboard' : 'Client Login'}
                </Link>
              </li>
              <li>
                <a href="#websites" className="hover:text-white transition">
                  Design Portfolio
                </a>
              </li>
              <li>
                <button
                  type="button"
                  onClick={() => setShowDemoModal(true)}
                  className="hover:text-white transition"
                >
                  {home.primary_cta}
                </button>
              </li>
            </ul>
          </div>
        </div>

        <div className="border-t border-white/10">
          <div className="max-w-7xl mx-auto px-4 sm:px-6 py-4 flex flex-wrap items-center justify-between gap-2 text-xs text-gray-400">
            <p>© {new Date().getFullYear()} {contact.copyright_text}</p>
            <p>{contact.address} · {contact.phone}</p>
          </div>
        </div>
      </footer>

      {/* SchoolAura-Inspired Split "Request Demo" Modal */}
      {showDemoModal && (
        <div
          className="fixed inset-0 z-50 bg-black/55 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={(e) => {
            if (e.target === e.currentTarget) setShowDemoModal(false);
          }}
        >
          <div
            className="relative w-full max-w-2xl max-h-[92vh] overflow-y-auto rounded-2xl bg-white shadow-2xl grid grid-cols-1 md:grid-cols-12 animate-panel"
            onClick={(e) => e.stopPropagation()}
            onMouseDown={(e) => e.stopPropagation()}
          >
            <button
              type="button"
              onClick={() => setShowDemoModal(false)}
              className="absolute top-3 right-3 w-8 h-8 rounded-full bg-gray-100 hover:bg-gray-200 text-gray-600 flex items-center justify-center z-10"
            >
              <X className="w-4 h-4" />
            </button>

            <div className="hidden md:flex md:col-span-5 bg-gradient-to-b from-[#FEF3C7] via-[#FDE68A] to-[#F59E0B] p-6 flex-col justify-between text-[#1D2B4F]">
              {/* Sleek Silver Laptop Cloud ERP Dashboard Mockup */}
              <div className="w-full pt-1">
                <div className="rounded-t-xl border-[4px] border-[#1D2B4F] bg-white shadow-lg overflow-hidden">
                  {/* Top Bar */}
                  <div className="px-2 py-1 bg-[#F8FAFC] border-b border-gray-100 flex items-center justify-between">
                    <div className="flex items-center gap-1">
                      <span className="w-1.5 h-1.5 rounded-full bg-[#EE6330]" />
                      <span className="w-1.5 h-1.5 rounded-full bg-[#FBBF24]" />
                      <span className="w-1.5 h-1.5 rounded-full bg-[#22C55E]" />
                    </div>
                    <span className="text-[8px] font-semibold text-gray-500">
                      {brandName} Cloud ERP
                    </span>
                    <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse" />
                  </div>

                  {/* Screen Body */}
                  <div className="flex">
                    {/* Slim Navy Sidebar */}
                    <div className="w-6 bg-[#1D2B4F] py-2 flex flex-col items-center gap-1.5 shrink-0">
                      <span className="w-3 h-3 rounded bg-[#F59E0B]" />
                      <span className="w-2.5 h-0.5 rounded bg-white/70" />
                      <span className="w-2.5 h-0.5 rounded bg-white/30" />
                      <span className="w-2.5 h-0.5 rounded bg-white/30" />
                      <span className="w-2.5 h-0.5 rounded bg-white/30" />
                    </div>

                    {/* Dashboard Widgets */}
                    <div className="flex-1 p-2 space-y-2 bg-white">
                      {/* 4 Pastel Metric Tiles */}
                      <div className="grid grid-cols-4 gap-1">
                        <div className="rounded bg-[#FEF3C7] px-1 py-1 text-center">
                          <p className="text-[9px] font-extrabold text-[#B45309] leading-none">
                            500+
                          </p>
                          <p className="text-[6px] text-gray-600 mt-0.5">Leads</p>
                        </div>
                        <div className="rounded bg-[#FFE4E6] px-1 py-1 text-center">
                          <p className="text-[9px] font-extrabold text-[#E11D48] leading-none">
                            48
                          </p>
                          <p className="text-[6px] text-gray-600 mt-0.5">Team</p>
                        </div>
                        <div className="rounded bg-[#E0E7FF] px-1 py-1 text-center">
                          <p className="text-[9px] font-extrabold text-[#3730A3] leading-none">
                            96%
                          </p>
                          <p className="text-[6px] text-gray-600 mt-0.5">Confirmed</p>
                        </div>
                        <div className="rounded bg-[#DCFCE7] px-1 py-1 text-center">
                          <p className="text-[9px] font-extrabold text-[#15803D] leading-none">
                            ₹14L
                          </p>
                          <p className="text-[6px] text-gray-600 mt-0.5">Revenue</p>
                        </div>
                      </div>

                      {/* Smooth Dual-Wave Analytics Chart */}
                      <div className="rounded-md bg-[#FFFDF9] border border-orange-100 p-1.5">
                        <svg viewBox="0 0 180 54" className="w-full h-11 overflow-visible">
                          <defs>
                            <linearGradient id="demoWaveAmber" x1="0" y1="0" x2="0" y2="1">
                              <stop offset="0%" stopColor="#F59E0B" stopOpacity="0.45" />
                              <stop offset="100%" stopColor="#F59E0B" stopOpacity="0.02" />
                            </linearGradient>
                            <linearGradient id="demoWaveGreen" x1="0" y1="0" x2="0" y2="1">
                              <stop offset="0%" stopColor="#16A34A" stopOpacity="0.32" />
                              <stop offset="100%" stopColor="#16A34A" stopOpacity="0.02" />
                            </linearGradient>
                          </defs>
                          <path
                            d="M0 42 C24 38, 36 22, 60 25 C84 28, 102 10, 128 14 C150 18, 162 8, 180 6 L180 52 L0 52 Z"
                            fill="url(#demoWaveAmber)"
                          />
                          <path
                            d="M0 42 C24 38, 36 22, 60 25 C84 28, 102 10, 128 14 C150 18, 162 8, 180 6"
                            fill="none"
                            stroke="#EE6330"
                            strokeWidth="2"
                            strokeLinecap="round"
                          />
                          <path
                            d="M0 48 C28 44, 48 34, 76 35 C104 36, 124 24, 152 25 C166 26, 172 20, 180 18 L180 52 L0 52 Z"
                            fill="url(#demoWaveGreen)"
                          />
                          <path
                            d="M0 48 C28 44, 48 34, 76 35 C104 36, 124 24, 152 25 C166 26, 172 20, 180 18"
                            fill="none"
                            stroke="#16A34A"
                            strokeWidth="1.6"
                            strokeLinecap="round"
                          />
                          <circle cx="128" cy="14" r="3" fill="#EE6330" />
                          <circle cx="180" cy="6" r="3" fill="#F59E0B" />
                        </svg>
                      </div>

                      {/* Mini Progress Row */}
                      <div className="grid grid-cols-2 gap-1.5">
                        <div className="rounded bg-gray-50 p-1.5 space-y-1">
                          <div className="flex justify-between text-[7px] font-bold text-[#1D2B4F]">
                            <span>Enquiries</span>
                            <span className="text-[#EE6330]">88%</span>
                          </div>
                          <div className="h-1 rounded-full bg-gray-200 overflow-hidden">
                            <div className="h-full w-[88%] rounded-full bg-gradient-to-r from-[#F59E0B] to-[#EE6330]" />
                          </div>
                        </div>
                        <div className="rounded bg-gray-50 p-1.5 space-y-1">
                          <div className="flex justify-between text-[7px] font-bold text-[#1D2B4F]">
                            <span>Payments</span>
                            <span className="text-[#16A34A]">94%</span>
                          </div>
                          <div className="h-1 rounded-full bg-gray-200 overflow-hidden">
                            <div className="h-full w-[94%] rounded-full bg-[#16A34A]" />
                          </div>
                        </div>
                      </div>
                    </div>
                  </div>
                </div>
                {/* Metallic Laptop Base */}
                <div className="mx-[-6px] h-2.5 rounded-b-lg bg-gradient-to-b from-gray-200 via-gray-300 to-gray-400 shadow-md flex justify-center">
                  <div className="w-10 h-1 rounded-b bg-gray-400/90" />
                </div>
              </div>

              <div className="mt-5 space-y-2 text-center">
                <h4 className="text-base font-bold leading-snug">
                  {contact.modal_side_title}
                </h4>
                <p className="text-xs leading-relaxed text-[#1D2B4F]/85">
                  {contact.modal_side_desc}
                </p>
                <div className="pt-1 space-y-1.5 text-left">
                  {[
                    'Website drafted in minutes',
                    'Enquiries, billing & team in one login',
                    'Live in 24–48 hours',
                  ].map((line) => (
                    <p key={line} className="flex items-start gap-1.5 text-[11px] font-semibold text-[#1D2B4F]">
                      <CheckCircle2 className="w-3.5 h-3.5 mt-0.5 shrink-0 text-[#0F766E]" />
                      {line}
                    </p>
                  ))}
                </div>
              </div>
            </div>

            <div className="md:col-span-7 p-6">
              <h3 className="text-xl font-bold text-[#1D2B4F] text-center">
                {contact.modal_heading}
                <span className="block text-[#F59E0B]">{contact.modal_highlight}</span>
              </h3>

              <form onSubmit={handleDemoSubmit} className="mt-5 space-y-3">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="text-xs font-semibold text-[#1D2B4F]">Name*</label>
                    <input
                      type="text"
                      placeholder="Enter your name"
                      value={enquiry.name}
                      onChange={(e) => setEnquiry({ ...enquiry, name: e.target.value })}
                      className="mt-1 w-full px-3 py-2 rounded-lg border border-gray-300 text-xs focus:outline-none focus:border-[#F59E0B]"
                    />
                  </div>
                  <div>
                    <label className="text-xs font-semibold text-[#1D2B4F]">Business name*</label>
                    <input
                      type="text"
                      placeholder="e.g. Meridian Clinic"
                      value={enquiry.school}
                      onChange={(e) => setEnquiry({ ...enquiry, school: e.target.value })}
                      className="mt-1 w-full px-3 py-2 rounded-lg border border-gray-300 text-xs focus:outline-none focus:border-[#F59E0B]"
                    />
                  </div>
                </div>

                <div>
                  <label className="text-xs font-semibold text-[#1D2B4F]">Business category</label>
                  <select
                    value={enquiry.category}
                    onChange={(e) => setEnquiry({ ...enquiry, category: e.target.value })}
                    className="mt-1 w-full px-3 py-2 rounded-lg border border-gray-300 text-xs bg-white text-[#1D2B4F] focus:outline-none focus:border-[#F59E0B]"
                  >
                    <option value="">Select category</option>
                    {catalogItems.map((c) => (
                      <option key={c.key} value={c.key}>{c.label}</option>
                    ))}
                  </select>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="text-xs font-semibold text-[#1D2B4F]">Contact number*</label>
                    <div className="mt-1 flex items-center rounded-lg border border-gray-300 overflow-hidden focus-within:border-[#F59E0B]">
                      <select
                        value={enquiry.dial}
                        onChange={(e) => {
                          const opt = DIAL_OPTIONS.find((d) => d.code === e.target.value);
                          setEnquiry({
                            ...enquiry,
                            dial: e.target.value,
                            country: opt?.country || enquiry.country,
                          });
                        }}
                        className="px-1.5 py-2 bg-gray-50 text-xs font-semibold text-gray-600 border-r border-gray-200 focus:outline-none"
                      >
                        {DIAL_OPTIONS.map((d) => (
                          <option key={`${d.code}-${d.country}`} value={d.code}>{d.code}</option>
                        ))}
                      </select>
                      <input
                        type="tel"
                        inputMode="numeric"
                        placeholder="Contact number"
                        value={enquiry.phone}
                        onChange={(e) => setEnquiry({ ...enquiry, phone: e.target.value })}
                        className="w-full px-2.5 py-2 text-xs focus:outline-none"
                      />
                    </div>
                  </div>
                  <div>
                    <label className="text-xs font-semibold text-[#1D2B4F]">Email</label>
                    <input
                      type="email"
                      placeholder="name@business.com"
                      value={enquiry.email}
                      onChange={(e) => setEnquiry({ ...enquiry, email: e.target.value })}
                      className="mt-1 w-full px-3 py-2 rounded-lg border border-gray-300 text-xs focus:outline-none focus:border-[#F59E0B]"
                    />
                  </div>
                </div>

                <div className="pt-1 text-center">
                  <button
                    type="submit"
                    disabled={submittingDemo}
                    className="w-full px-8 py-2.5 rounded-full bg-gradient-to-r from-[#F59E0B] to-[#EE6330] text-white text-xs font-bold shadow hover:opacity-95 disabled:opacity-60 transition inline-flex items-center justify-center gap-1.5"
                  >
                    {submittingDemo ? 'Submitting...' : 'Request Free Demo'}
                    {!submittingDemo && <ArrowRight className="w-3.5 h-3.5" />}
                  </button>
                  <p className="text-[10px] text-gray-500 mt-2.5">
                    No card needed · we reply within one working day · {brand.footer_powered_by}
                  </p>
                </div>
              </form>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
