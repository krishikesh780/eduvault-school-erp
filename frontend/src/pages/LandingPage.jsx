import React, { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { toast } from 'sonner';
import { apiFetch } from '../api/client';
import { useAuth } from '../context/AuthContext';
import { applyPlatformTheme } from '../lib/brandTheme';
import { DEFAULT_SAAS_SITE_CONTENT, mergeSaasSiteContent, replaceBrandDeep } from '../lib/saasSiteDefaults';
import { useBrandName } from '../lib/brandName';
import { homePathFor } from '../lib/homePath';
import { buildHeroCategories } from '../lib/heroShowcase';
import { useCatalog } from '../lib/catalog';
import { siteHref } from '../lib/siteRoutes';
import PlatformSteps from '../components/PlatformSteps';
import LandingNav, { orderedNavLinks } from '../components/landing/LandingNav';
import HeroSection from '../components/landing/HeroSection';
import ProofStrip from '../components/landing/ProofStrip';
import ProductTabs from '../components/landing/ProductTabs';
import PortfolioSection from '../components/landing/PortfolioSection';
import TestimonialsSection from '../components/landing/TestimonialsSection';
import TrustSection from '../components/landing/TrustSection';
import PricingSection from '../components/landing/PricingSection';
import FaqSection from '../components/landing/FaqSection';
import ContactSection from '../components/landing/ContactSection';
import LandingFooter from '../components/landing/LandingFooter';
import StickyMobileCta from '../components/landing/StickyMobileCta';

/**
 * Public SaaS landing page (`/site`).
 *
 * This file is the data layer + section order only; every section is a
 * component under `components/landing/`. All copy comes from `/public/saas-site`
 * (defaults in lib/saasSiteDefaults.js) and all numbers come from live APIs:
 *   /public/website-samples → hero console, proof strip, portfolio, industries
 *   /public/plans           → pricing
 *   /public/catalog         → industry list in the demo form
 *
 * Mobile order equals desktop order: the page is designed at 360 px first.
 */

export default function LandingPage() {
  const { school } = useAuth();
  const navigate = useNavigate();
  const { items: catalogItems } = useCatalog();

  const [site, setSite] = useState(() => mergeSaasSiteContent(DEFAULT_SAAS_SITE_CONTENT));
  const [liveSamples, setLiveSamples] = useState({ samples: [], categories: [], schools: [], preview_slug: '' });
  const [plans, setPlans] = useState([]);

  const [activeSection, setActiveSection] = useState('home');
  const [heroCatIdx, setHeroCatIdx] = useState(0);
  const [portfolioCat, setPortfolioCat] = useState('');
  const [expandedCat, setExpandedCat] = useState('');
  const [openFaq, setOpenFaq] = useState(0);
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

  const navSections = useMemo(
    () => ({ ...DEFAULT_SAAS_SITE_CONTENT.nav_sections, ...(site?.nav_sections || {}) }),
    [site]
  );
  const visible = (id) => navSections[id] !== false;
  const navOrder = useMemo(
    () =>
      Array.isArray(site?.nav_order) && site.nav_order.length
        ? site.nav_order
        : DEFAULT_SAAS_SITE_CONTENT.nav_order,
    [site]
  );
  const blocks = useMemo(
    () => ({ ...DEFAULT_SAAS_SITE_CONTENT.landing_blocks, ...(site?.landing_blocks || {}) }),
    [site]
  );

  // Which nav item is in view. One scroll listener, no per-section observers.
  useEffect(() => {
    const ids = orderedNavLinks(navOrder)
      .filter((item) => visible(item.id) && item.id !== 'home')
      .map((item) => item.id);
    function onScroll() {
      const y = window.scrollY + 140;
      const sections = ids
        .map((id) => {
          const el = document.getElementById(id);
          if (!el) return null;
          return { id, top: el.getBoundingClientRect().top + window.scrollY };
        })
        .filter(Boolean)
        .sort((a, b) => a.top - b.top);
      let current = 'home';
      for (const section of sections) {
        if (section.top <= y) current = section.id;
        else break;
      }
      setActiveSection(current);
    }
    window.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('resize', onScroll);
    onScroll();
    return () => {
      window.removeEventListener('scroll', onScroll);
      window.removeEventListener('resize', onScroll);
    };
  }, [navSections, navOrder]);

  function navigateSection(id) {
    if (id === 'top' || id === 'home') {
      window.scrollTo({ top: 0, behavior: 'smooth' });
      return;
    }
    const el = document.getElementById(id);
    if (el) {
      const top = el.getBoundingClientRect().top + window.scrollY - 70;
      window.scrollTo({ top: Math.max(0, top), behavior: 'smooth' });
    }
  }

  const liveBrand = useBrandName();
  const brandName = (site?.brand?.name || '').trim() || liveBrand;
  const {
    brand,
    home,
    features,
    websites,
    pricing,
    faqs,
    contact,
    announce,
    proof,
    product,
    industries,
    integrations,
    trust,
    site_footer: siteFooter,
    sticky_cta: stickyCta,
    testimonials,
  } = useMemo(() => replaceBrandDeep(site, brandName), [site, brandName]);

  const telHref = `tel:${(contact.phone || '').replace(/[^+\d]/g, '')}`;
  const primaryEmail = (contact.emails && contact.emails[0]) || 'enquiry@selectionaim.com';
  const homeHref = school ? homePathFor(school) : '/login';

  // ── Hero categories: one card per live business category ──────────────────
  const heroCategories = useMemo(
    () =>
      buildHeroCategories({
        categories: liveSamples.categories || [],
        samples: liveSamples.samples || [],
        portfolio: liveSamples.portfolio || [],
      }),
    [liveSamples]
  );
  const heroCat = heroCategories.length ? heroCategories[heroCatIdx % heroCategories.length] : null;
  const heroPreviewHref = heroCat?.themeId ? `/theme-preview/${heroCat.themeId}` : `/school/${liveSamples.preview_slug || 'school'}`;

  // Proof numbers are CMS copy, except the category count — that must always
  // match the live catalog (a tenant can add a category at any time).
  const heroTrustStats = (home.trust_stats || []).map((stat) =>
    /categor/i.test(stat.label || '') && heroCategories.length
      ? { ...stat, value: String(heroCategories.length) }
      : stat
  );

  // ── Portfolio: clients get their real public URL stamped on ───────────────
  const portfolioCategories = useMemo(() => {
    const withHref = (sch, categoryKey) =>
      sch
        ? {
            ...sch,
            href: `${siteHref(sch.category || categoryKey, sch.slug)}${
              sch.preview_theme ? `?preview_theme=${encodeURIComponent(sch.preview_theme)}` : ''
            }`,
          }
        : sch;
    return (liveSamples.categories || [])
      .filter((cat) => (cat.themes?.length || 0) > 0 || (cat.clients?.length || 0) > 0)
      .map((cat) => ({
        ...cat,
        clients: (cat.clients || []).map((sch) => withHref(sch, cat.key)),
        more_clients: (cat.more_clients || []).map((sch) => withHref(sch, cat.key)),
      }));
  }, [liveSamples]);

  const activeCategory =
    portfolioCategories.find((cat) => cat.key === portfolioCat) || portfolioCategories[0] || null;

  // Keep the portfolio on a category that exists (catalog can change at runtime).
  useEffect(() => {
    if (activeCategory && !portfolioCat) setPortfolioCat(activeCategory.key);
  }, [activeCategory, portfolioCat]);

  // Proof strip: prefer real published client sites, de-duplicated.
  const proofItems = useMemo(() => {
    const seen = new Set();
    const out = [];
    portfolioCategories.forEach((cat) => {
      [...(cat.clients || []), ...(cat.more_clients || [])].forEach((sch) => {
        if (!sch?.slug || seen.has(sch.slug)) return;
        seen.add(sch.slug);
        out.push({
          name: sch.name,
          href: sch.href,
          meta: [sch.board, sch.city].filter(Boolean).join(' · ') || cat.label,
          swatch: cat.themes?.[0]?.swatch || '#1D2B4F',
        });
      });
    });
    return out.slice(0, 12);
  }, [portfolioCategories]);

  const startHref = school ? '/website-setup?tab=ai' : '/login?mode=register&plan=free';

  function choosePlan(plan) {
    setEnquiry((prev) => ({ ...prev, plan: plan.code, planLabel: plan.name }));
    navigateSection('contact');
  }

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
      toast.success('Demo request submitted. Our team will contact you shortly.');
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
    <div className="flex min-h-screen flex-col overflow-x-clip bg-white pb-[72px] text-[#1D2B4F] lg:pb-0">
      <a
        href="#main"
        className="sr-only focus:not-sr-only focus:fixed focus:left-3 focus:top-3 focus:z-[70] focus:rounded-full focus:bg-[#1D2B4F] focus:px-4 focus:py-2 focus:text-xs focus:font-bold focus:text-white"
      >
        Skip to content
      </a>
      <LandingNav
        brand={brand}
        home={home}
        activeSection={activeSection}
        onNavigate={navigateSection}
        school={school}
        homeHref={homeHref}
        announce={announce}
        sections={navSections}
        order={navOrder}
      />

      <main id="main" className="flex-1">
        <HeroSection
          home={home}
          categories={heroCategories}
          activeIndex={heroCatIdx}
          onSelectCategory={setHeroCatIdx}
          previewHref={heroPreviewHref}
          trustStats={heroTrustStats}
        />

        <ProofStrip copy={proof} items={proofItems} />

        {visible('features') ? (
          <PlatformSteps
            features={features}
            categories={heroCategories}
            startLabel={home.primary_cta}
            onStart={() => navigate(startHref)}
            blocks={blocks}
          />
        ) : null}

        {visible('product') ? <ProductTabs copy={product} blocks={blocks} /> : null}

        {visible('designs') ? (
          <PortfolioSection
            copy={websites}
            industries={industries}
            categories={portfolioCategories}
            activeCategory={activeCategory}
            activeKey={activeCategory?.key || ''}
            onSelectCategory={(key) => {
              setPortfolioCat(key);
              setExpandedCat('');
            }}
            expanded={expandedCat === activeCategory?.key}
            onToggleExpand={() =>
              setExpandedCat((prev) => (prev === activeCategory?.key ? '' : activeCategory?.key || ''))
            }
            onRequestWebsite={() => navigateSection('contact')}
            blocks={blocks}
          />
        ) : null}

        <TrustSection trust={trust} integrations={integrations} />

        {visible('pricing') ? (
          <PricingSection
            copy={pricing}
            plans={plans}
            onFree={() => navigate('/login?mode=register&plan=free')}
            onChoose={choosePlan}
            blocks={blocks}
          />
        ) : null}

        <TestimonialsSection copy={testimonials} />

        {visible('faq') ? (
          <FaqSection
            copy={faqs}
            openIndex={openFaq}
            onToggle={setOpenFaq}
            email={primaryEmail}
            blocks={blocks}
          />
        ) : null}

        {visible('contact') ? (
          <ContactSection
            copy={contact}
            enquiry={enquiry}
            setEnquiry={setEnquiry}
            onSubmit={handleDemoSubmit}
            submitting={submittingDemo}
            catalogItems={catalogItems}
            primaryEmail={primaryEmail}
            telHref={telHref}
            blocks={blocks}
          />
        ) : null}
      </main>

      <LandingFooter
        brand={brand}
        copy={siteFooter}
        contact={contact}
        primaryEmail={primaryEmail}
        telHref={telHref}
        school={school}
        homeHref={homeHref}
      />

      <StickyMobileCta
        primaryLabel={stickyCta?.primary_label || home.primary_cta || 'Start free'}
        secondaryLabel={stickyCta?.secondary_label || 'Book a demo'}
        primaryHref={school ? homeHref : '/login?mode=register&plan=free'}
        phone={contact.phone}
      />
    </div>
  );
}
