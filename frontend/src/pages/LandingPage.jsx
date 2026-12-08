import React, { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  ArrowRight,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  ExternalLink,
  Mail,
  MapPin,
  Menu,
  Minus,
  Phone,
  Plus,
  Sparkles,
  Wand2,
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



const NAV_LINKS = [
  { id: 'top', label: 'Home' },
  { id: 'features', label: 'Platform' },
  { id: 'websites', label: 'Designs' },
  { id: 'pricing', label: 'Pricing' },
  { id: 'faq', label: 'FAQ' },
  { id: 'contact', label: 'Contact' },
];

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

export default function LandingPage() {
  const { login, school } = useAuth();
  const navigate = useNavigate();
  const { items: catalogItems } = useCatalog();

  const [site, setSite] = useState(() => mergeSaasSiteContent(DEFAULT_SAAS_SITE_CONTENT));
  const [portfolioCat, setPortfolioCat] = useState('school');
  const [expandedCat, setExpandedCat] = useState('');
  const [activeSection, setActiveSection] = useState('top');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [heroCatIdx, setHeroCatIdx] = useState(0);
  const [heroPaused, setHeroPaused] = useState(false);
  const [submittingDemo, setSubmittingDemo] = useState(false);
  const [enquiry, setEnquiry] = useState({
    name: '',
    school: '',
    phone: '',
    email: '',
    category: '',
    plan: '',
    planLabel: '',
    dial: '+91',
    country: 'India',
  });
  const [liveSamples, setLiveSamples] = useState({ samples: [], portals: [], preview_slug: '' });
  const [plans, setPlans] = useState([]);
  const [openFaq, setOpenFaq] = useState(0);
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

  // Hero: the category strip rotates the design preview until the visitor hovers.
  useEffect(() => {
    if (heroPaused) return undefined;
    const timer = setInterval(() => {
      setHeroCatIdx((prev) => prev + 1);
    }, 4200);
    return () => clearInterval(timer);
  }, [heroPaused]);

  // Live brand name — Super Admin renames it once in My Website and every string updates.
  const liveBrand = useBrandName();
  const brandName = (site?.brand?.name || '').trim() || liveBrand;
  const { brand, home, features, websites, pricing, portfolio, faqs, contact } = useMemo(
    () => replaceBrandDeep(site, brandName),
    [site, brandName]
  );
  const telHref = `tel:${(contact.phone || '').replace(/[^+\d]/g, '')}`;
  const primaryEmail = (contact.emails && contact.emails[0]) || 'enquiry@selectionaim.com';
  // One short line per plan card — the feature list carries the detail.
  const shortDescription = (text, max = 78) => {
    const first = String(text || '').split(/(?<=\.)\s/)[0].trim();
    return first.length > max ? `${first.slice(0, max).trimEnd()}…` : first;
  };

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
  const relatedSchools = liveSamples.schools?.length ? liveSamples.schools : [];
  const previewSlug =
    liveSamples.preview_slug || relatedSchools[0]?.slug || themeSamples[0]?.id || '';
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
          plan_code: enquiry.plan || '',
          source: 'demo',
        }),
      });
      toast.success('Demo request submitted! Our SELECTION AIM team will contact you shortly.');
      setEnquiry({
        name: '',
        school: '',
        phone: '',
        email: '',
        category: '',
        plan: '',
        planLabel: '',
        dial: '+91',
        country: 'India',
      });
    } catch (err) {
      toast.error(err.message || 'Could not submit request. Please try again.');
    } finally {
      setSubmittingDemo(false);
    }
  }

  return (
    <div className="min-h-screen bg-white text-[#1D2B4F] flex flex-col overflow-x-clip">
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
          <nav className="hidden lg:flex items-center gap-5 xl:gap-6 text-[12px] font-semibold uppercase tracking-[0.08em] text-[#1D2B4F]">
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

          {/* Right Controls + Mobile Hamburger — one primary action, no duplicate dock */}
          <div className="flex items-center gap-2 sm:gap-2.5 shrink-0">
            {school ? (
              <Link
                to={homePathFor(school)}
                className="inline-flex items-center px-4 py-2 rounded-full bg-gradient-to-r from-[#F59E0B] to-[#EE6330] hover:opacity-95 text-white text-xs font-semibold whitespace-nowrap shadow-sm transition"
              >
                Dashboard
              </Link>
            ) : (
              <>
                <Link
                  to="/login"
                  className="inline-flex items-center px-3.5 sm:px-4 py-1.5 sm:py-2 rounded-full border border-[#F59E0B] text-[#D97706] hover:bg-[#FFF9F0] text-xs font-semibold whitespace-nowrap transition"
                >
                  Login
                </Link>
                <Link
                  to="/login?mode=register&plan=free"
                  className="hidden sm:inline-flex items-center px-4 py-2 rounded-full bg-gradient-to-r from-[#F59E0B] to-[#EE6330] hover:opacity-95 text-white text-xs font-semibold whitespace-nowrap shadow-sm transition"
                >
                  {home.primary_cta}
                </Link>
              </>
            )}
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
                <Link
                  to={school ? homePathFor(school) : '/login'}
                  onClick={() => setMobileMenuOpen(false)}
                  className="inline-flex items-center justify-center gap-1.5 px-3 py-2.5 rounded-full bg-[#FFF7ED] border border-[#FED7AA] text-[#1D2B4F] text-xs font-bold"
                >
                  {school ? 'Dashboard' : 'Login'}
                </Link>
                <Link
                  to={school ? homePathFor(school) : '/login?mode=register&plan=free'}
                  onClick={() => setMobileMenuOpen(false)}
                  className="inline-flex items-center justify-center gap-1.5 px-3 py-2.5 rounded-full bg-gradient-to-r from-[#F59E0B] to-[#EE6330] text-white text-xs font-bold shadow-sm"
                >
                  {school ? 'Open Dashboard' : home.primary_cta}
                </Link>
              </div>
            </div>
          </div>
        )}
      </header>

      <main id="top" className="flex-1 pt-[68px] sm:pt-[72px]">
        {/* Hero: quiet warm glow behind one real design preview */}
        <section className="relative bg-white overflow-hidden">
          <div className="max-w-7xl mx-auto px-4 sm:px-6 pt-6 pb-10 sm:pt-8 sm:pb-12 lg:pt-10 lg:pb-14 grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-14 items-center">
            {/* Left Copy */}
            <div className="lg:col-span-5 space-y-5 relative z-10">
              <h1 className="text-[32px] sm:text-[40px] xl:text-[46px] font-bold leading-[1.1] tracking-tight text-[#1D2B4F]">
                <span className="block">{home.headline_prefix}</span>
                <span className="block text-[#F59E0B]">{home.headline_highlight}</span>
                {home.headline_suffix ? <span className="block">{home.headline_suffix}</span> : null}
              </h1>

              <p className="max-w-md text-sm sm:text-[15px] leading-relaxed text-slate-600">
                {home.subtitle}
              </p>

              {/* One primary action (self-serve signup) + one low-commitment link */}
              <div className="flex flex-wrap items-center gap-3.5 pt-2">
                <Link
                  to="/login?mode=register&plan=free"
                  className="inline-flex items-center gap-2 px-6 py-3 rounded-full bg-gradient-to-r from-[#F59E0B] to-[#EE6330] text-white text-sm font-semibold whitespace-nowrap shadow-sm transition hover:opacity-95"
                >
                  {home.primary_cta}
                  <ArrowRight className="w-4 h-4" />
                </Link>
                <a
                  href="#websites"
                  onClick={(e) => navigateSection(e, 'websites')}
                  className="inline-flex items-center gap-1.5 px-2 py-3 text-sm font-semibold text-[#1D2B4F] hover:text-[#EE6330] transition group"
                  title="Browse website designs"
                >
                  {home.secondary_cta}
                  <ArrowRight className="w-4 h-4 group-hover:translate-x-0.5 transition-transform" />
                </a>
              </div>

              {/* Three plain product facts from CMS — never an industry list */}
              <div className="flex flex-wrap items-center gap-2 pt-3 text-xs font-medium text-slate-600">
                {(home.flow_pills || []).map((pill, idx) => (
                  <span
                    key={`${pill}-${idx}`}
                    className="px-3 py-1 rounded-full bg-white border border-slate-200"
                  >
                    {pill}
                  </span>
                ))}
              </div>
            </div>

            {/* Right: one real design preview inside a browser frame */}
            <div
              className="lg:col-span-7 relative py-2 lg:py-0"
              onMouseEnter={() => setHeroPaused(true)}
              onMouseLeave={() => setHeroPaused(false)}
            >
              {/* Quiet depth: dot grid + warm bloom, no solid shapes */}
              <div className="pointer-events-none absolute inset-0 -z-0 overflow-hidden rounded-[2rem]">
                <div className="absolute inset-0 bg-[radial-gradient(60%_60%_at_72%_38%,rgba(245,158,11,0.16),transparent_70%)]" />
                <div className="absolute inset-0 bg-[radial-gradient(rgba(29,43,79,0.10)_1px,transparent_1px)] [background-size:24px_24px] [mask-image:radial-gradient(60%_60%_at_60%_45%,black,transparent_75%)]" />
              </div>

              <div className="relative z-10">
                {heroCat?.image ? (
                  <>
                    {/* Offset page — depth without a second screenshot */}
                    <div
                      aria-hidden="true"
                      className="absolute inset-x-6 top-5 bottom-0 rounded-2xl bg-white border border-slate-200/80 rotate-[-2deg] scale-[0.97] shadow-sm"
                    />
                    <a
                      href={heroCat.themeId ? `/theme-preview/${heroCat.themeId}` : previewSrc}
                      target="_blank"
                      rel="noreferrer"
                      className="group relative block rounded-2xl overflow-hidden bg-white shadow-[0_30px_70px_-40px_rgba(15,23,42,0.45)] border border-slate-200/90 ring-1 ring-white transition hover:-translate-y-0.5"
                      title={`${heroCat.demoBrand || heroCat.themeLabel || heroCat.label} — live design preview`}
                    >
                    {/* Browser chrome */}
                    <div className="px-3 py-2 bg-[#F8FAFC] border-b border-gray-100 flex items-center gap-1.5">
                      <span className="w-2 h-2 rounded-full bg-[#EE6330]" />
                      <span className="w-2 h-2 rounded-full bg-[#FBBF24]" />
                      <span className="w-2 h-2 rounded-full bg-[#22C55E]" />
                      <span className="ml-2 min-w-0 truncate text-[10px] font-semibold text-gray-500">
                        {heroCat.demoBrand || heroCat.previewBrand}
                      </span>
                      <span className="ml-auto shrink-0 text-[9px] font-bold uppercase tracking-wider text-emerald-600">
                        Live
                      </span>
                    </div>

                    <div className="relative">
                      <img
                        src={heroCat.image}
                        alt={`${heroCat.label} website design preview`}
                        loading="lazy"
                        className="w-full h-[260px] sm:h-[340px] object-cover object-top transition-transform duration-500 group-hover:scale-105"
                      />
                      <div className="absolute inset-0 bg-gradient-to-t from-[#0B1226]/85 via-[#0B1226]/15 to-transparent" />
                      <div className="absolute inset-x-0 bottom-0 p-4 flex items-end justify-between gap-3">
                        <div className="min-w-0">
                          <p className="text-[10px] font-bold uppercase tracking-wider text-[#FBBF24]">
                            {heroCat.emoji} {heroCat.label}
                          </p>
                          <p className="text-sm font-bold text-white truncate">
                            {heroCat.previewTitle || heroCat.themeLabel}
                          </p>
                        </div>
                        <span className="shrink-0 inline-flex items-center gap-1 px-3 py-1.5 rounded-full bg-white text-[11px] font-bold text-[#1D2B4F]">
                          View design <ArrowRight className="w-3 h-3" />
                        </span>
                      </div>
                    </div>
                    </a>
                  </>
                ) : null}
              </div>
            </div>
          </div>
        </section>

        {/* Platform — how it works + what AI drafts, one band */}
        <section id="features" className="scroll-mt-20 relative overflow-hidden bg-[#0B1226] text-white">
          <div className="absolute -top-24 -right-24 w-96 h-96 rounded-full bg-[#EE6330]/20 blur-3xl" />
          <div className="absolute -bottom-28 -left-20 w-96 h-96 rounded-full bg-[#F59E0B]/15 blur-3xl" />
          <div className="relative max-w-7xl mx-auto px-4 sm:px-6 py-14 grid grid-cols-1 lg:grid-cols-2 gap-12 items-stretch">
            <div className="flex flex-col justify-center">
              <span className="inline-flex w-fit items-center gap-1.5 px-3 py-1 rounded-full bg-white/10 border border-white/20 text-[11px] font-bold uppercase tracking-wider text-[#FBBF24]">
                <Sparkles className="w-3.5 h-3.5" /> AI Website Builder
              </span>
              <h2 className="text-2xl sm:text-3xl font-bold leading-tight mt-4">
                {features.heading}
              </h2>
              <p className="text-sm text-white/55 mt-2">{features.subtitle}</p>

              <ol className="relative mt-7 space-y-5">
                <span
                  aria-hidden="true"
                  className="absolute left-4 top-9 bottom-2 w-px bg-gradient-to-b from-white/25 via-white/10 to-transparent"
                />
                {(features.steps || []).map((step, idx) => (
                  <li key={`${step.title}-${idx}`} className="relative flex items-start gap-3.5">
                    <span className="relative z-10 shrink-0 w-8 h-8 rounded-full bg-[#0B1226] border border-white/25 flex items-center justify-center text-[11px] font-bold text-[#FBBF24]">
                      {idx + 1}
                    </span>
                    <div className="min-w-0 pt-0.5">
                      <p className="text-sm font-semibold text-white">{step.title}</p>
                      <p className="text-[11px] text-white/45 mt-0.5">{step.desc}</p>
                    </div>
                  </li>
                ))}
              </ol>

              <Link
                to={school ? '/ai-website-builder' : '/login?mode=register&plan=free'}
                className="mt-8 inline-flex w-fit items-center gap-1.5 px-5 py-2.5 rounded-full bg-gradient-to-r from-[#F59E0B] to-[#EE6330] text-white text-xs font-bold shadow-lg hover:opacity-95"
              >
                <Wand2 className="w-3.5 h-3.5" /> {home.primary_cta}
              </Link>
            </div>

            {/* Brief → generated pages, fills the full column height */}
            <div className="flex h-full flex-col rounded-2xl bg-white/[0.05] border border-white/12 backdrop-blur shadow-2xl">
              <div className="flex items-center gap-1.5 px-5 pt-4">
                <span className="w-2 h-2 rounded-full bg-rose-400/80" />
                <span className="w-2 h-2 rounded-full bg-amber-300/80" />
                <span className="w-2 h-2 rounded-full bg-emerald-400/80" />
                <span className="ml-2 min-w-0 truncate text-[10px] font-semibold text-white/45">
                  AI drafts every page
                </span>
                <span className="ml-auto shrink-0 text-[9px] font-bold uppercase tracking-wider text-emerald-300">
                  Ready
                </span>
              </div>

              {/* Stage 1 — the brief */}
              <div className="px-5 pt-4 space-y-2">
                {[
                  ['Business', 'Name & category'],
                  ['Services', 'What you offer'],
                  ['Brand', 'Colour & logo'],
                  ['Domain', 'yourbusiness.com'],
                ].map(([label, value]) => (
                  <div key={label} className="flex items-center justify-between gap-3 rounded-lg bg-white/[0.04] border border-white/8 px-3 py-2">
                    <span className="text-[10px] font-bold uppercase tracking-wider text-white/40">{label}</span>
                    <span className="min-w-0 truncate text-[11px] font-semibold text-white/75">{value}</span>
                  </div>
                ))}
              </div>

              {/* Stage 2 — generated pages */}
              <div className="mt-4 flex items-center gap-2 px-5">
                <span className="h-px flex-1 bg-white/10" />
                <span className="text-[9px] font-bold uppercase tracking-wider text-[#FBBF24]">AI writes 9 pages</span>
                <span className="h-px flex-1 bg-white/10" />
              </div>
              <div className="flex-1 px-5 py-4 grid grid-cols-3 gap-2 content-center">
                {[
                  'Header',
                  'Hero',
                  'About',
                  'Services',
                  'Pricing',
                  'Gallery',
                  'FAQ',
                  'Contact',
                  'Footer',
                ].map((page) => (
                  <div
                    key={page}
                    className="flex items-center gap-1.5 rounded-md bg-white/[0.06] border border-white/10 px-2 py-1.5 text-[10px] font-semibold text-white/70"
                  >
                    <CheckCircle2 className="w-3 h-3 shrink-0 text-emerald-400" /> {page}
                  </div>
                ))}
              </div>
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
                onClick={(e) => navigateSection(e, 'contact')}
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
                {plans.map((plan) => {
                  const featured = Boolean(plan.is_featured);
                  const isFree = !plan.custom_price && Number(plan.price || 0) === 0;
                  const included = Array.isArray(plan.features) ? plan.features : [];
                  const excluded = Array.isArray(plan.not_included) ? plan.not_included : [];
                  const isFreePlan = plan.code === 'free';
                  return (
                    <div
                      key={plan.id}
                      className={`relative flex flex-col rounded-2xl border p-6 ${
                        featured
                          ? 'border-[#EE6330]/70 bg-gradient-to-b from-[#FFF7ED] to-white shadow-[0_16px_40px_-24px_rgba(238,99,48,0.55)]'
                          : 'border-slate-200 bg-white shadow-sm'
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
                          <span className="text-[34px] font-extrabold leading-none tracking-tight text-[#1D2B4F]">Custom</span>
                        ) : isFree ? (
                          <>
                            <span className="text-[34px] font-extrabold leading-none tracking-tight text-[#1D2B4F]">Free</span>
                            <span className="mb-1 text-[11px] font-semibold text-slate-400">forever</span>
                          </>
                        ) : (
                          <>
                            <span className="mb-0.5 text-lg font-bold text-[#1D2B4F]">₹</span>
                            <span className="text-[34px] font-extrabold leading-none tracking-tight text-[#1D2B4F]">
                              {Number(plan.price || 0).toLocaleString('en-IN')}
                            </span>
                            <span className="mb-1 text-[11px] font-semibold text-slate-400">
                              /{plan.billing_cycle_label?.toLowerCase() || 'month'}
                            </span>
                          </>
                        )}
                      </div>
                      <p className="mt-2 text-[11px] leading-snug text-slate-500 line-clamp-1">
                        {shortDescription(plan.description)}
                      </p>
                      <div className="mt-4 h-px bg-slate-100" />
                      <ul className="mt-4 flex-1 space-y-2.5">
                        {included.map((line) => (
                          <li key={`in-${plan.id}-${line}`} className="flex items-start gap-2.5 text-[12px] font-medium text-slate-700">
                            <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-500" />
                            {line}
                          </li>
                        ))}
                        {excluded.map((line) => (
                          <li key={`out-${plan.id}-${line}`} className="flex items-start gap-2.5 text-[12px] text-slate-400">
                            <Minus className="mt-0.5 h-4 w-4 shrink-0 text-amber-400" />
                            <span className="line-through decoration-amber-300">{line}</span>
                          </li>
                        ))}
                      </ul>
                      <button
                        type="button"
                        onClick={() => {
                          if (isFreePlan) {
                            navigate('/login?mode=register&plan=free');
                            return;
                          }
                          setEnquiry((prev) => ({
                            ...prev,
                            plan: plan.code,
                            planLabel: plan.name,
                            category: prev.category || '',
                          }));
                          document.getElementById('contact')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
                        }}
                        className={`mt-6 h-10 w-full rounded-xl px-4 text-xs font-bold transition ${
                          featured
                            ? 'bg-[#EE6330] text-white hover:bg-[#d9582a]'
                            : 'border border-slate-300 text-[#1D2B4F] hover:border-[#EE6330] hover:text-[#EE6330]'
                        }`}
                      >
                        {isFreePlan
                          ? 'Start free'
                          : plan.custom_price
                            ? (pricing.cta_custom_label || 'Talk to us')
                            : (pricing.cta_label || 'Book a demo')}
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
                  We reply within one working day.
                </div>
              </div>
              <div className="flex items-center gap-2">
                <a
                  href={`mailto:${primaryEmail}`}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-white border border-orange-200 text-[#EE6330] text-xs font-semibold hover:bg-[#FFF7ED]"
                >
                  <Mail className="w-3.5 h-3.5" /> Email us
                </a>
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
                  <a
                    href={`mailto:${primaryEmail}`}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-white/10 hover:bg-white/15 border border-white/15 text-xs font-medium text-white transition"
                  >
                    <Mail className="w-3.5 h-3.5 text-[#FBBF24] shrink-0" />
                    {primaryEmail}
                  </a>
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
                    {enquiry.planLabel && (
                      <div className="flex items-center justify-between gap-2 rounded-xl border border-[#F59E0B]/40 bg-[#FFF7ED] px-3 py-2">
                        <span className="text-xs text-[#1D2B4F]">
                          Plan: <strong>{enquiry.planLabel}</strong>
                        </span>
                        <button
                          type="button"
                          onClick={() => setEnquiry({ ...enquiry, plan: '', planLabel: '' })}
                          className="text-[11px] font-semibold text-[#EE6330] hover:underline"
                        >
                          Change
                        </button>
                      </div>
                    )}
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
          <div className="lg:col-span-5 space-y-3">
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

          <div className="lg:col-span-4 space-y-2.5">
            <h4 className="text-xs font-bold uppercase tracking-wider text-white">Platform</h4>
            <ul className="space-y-2 text-xs text-gray-400">
              <li>
                <a href="#features" className="hover:text-white transition">
                  AI Website Builder
                </a>
              </li>
              <li>
                <a href="#websites" className="hover:text-white transition">
                  Design Portfolio
                </a>
              </li>
              <li>
                <a href="#pricing" className="hover:text-white transition">
                  Custom Domain &amp; SSL
                </a>
              </li>
              <li>
                <a href="#features" className="hover:text-white transition">
                  Enquiry Inbox
                </a>
              </li>
            </ul>
          </div>

          <div className="lg:col-span-3 space-y-2.5">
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
                <Link
                  to="/login?mode=register&plan=free"
                  className="hover:text-white transition"
                >
                  {home.primary_cta}
                </Link>
              </li>
            </ul>
          </div>
        </div>

        <div className="border-t border-white/10">
          <div className="max-w-7xl mx-auto px-4 sm:px-6 py-4 text-xs text-gray-400">
            <p>© {new Date().getFullYear()} {contact.copyright_text}</p>
          </div>
        </div>
      </footer>
    </div>
  );
}
