import React, { useEffect, useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import {
  ArrowRight,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  GraduationCap,
  Mail,
  MapPin,
  Menu,
  MessageCircle,
  Phone,
  Send,
  X,
} from 'lucide-react';
import { toast } from 'sonner';
import GalleryShowcase from '../components/GalleryShowcase';
import { resolveMediaUrl } from '../api/client';
import { onMediaError } from '../lib/mediaFallback';
import { appLoginUrl } from '../lib/tenantHost';
import { buildThemePalette } from '../lib/brandTheme';
import { getThemeImages } from '../lib/themeImages';
import { mapEmbedUrl } from '../lib/mapEmbed';
import OrchidsThemeView from '../components/themes/OrchidsThemeView';
import DisEdgeThemeView from '../components/themes/DisEdgeThemeView';
import GoenkaThemeView from '../components/themes/GoenkaThemeView';
import GenericThemeView from '../components/themes/GenericThemeView';
import SocialLinks from '../components/themes/SocialLinks';

const CLASSES = [
  'Nursery', 'LKG', 'UKG', 'Class I', 'Class II', 'Class III', 'Class IV', 'Class V',
  'Class VI', 'Class VII', 'Class VIII', 'Class IX', 'Class X', 'Class XI (Science)',
  'Class XI (Commerce)', 'Class XI (Humanities)', 'Class XII',
];

function whatsappLink(number, text) {
  const digits = (number || '').replace(/[^0-9]/g, '');
  if (!digits) return null;
  const full = digits.length === 10 ? `91${digits}` : digits;
  return `https://wa.me/${full}?text=${encodeURIComponent(text)}`;
}

// Placeholder identity used ONLY for sample / theme previews so no real
// campus name, phone number or email address is ever exposed.
export const SAMPLE_IDENTITY = {
  brand_name: 'Your School Name',
  phone: '+91 90000 00000',
  whatsapp: '+91 90000 00000',
  email: 'info@yourschool.edu.in',
  city: 'Your City',
  address: 'School Address, Knowledge Park, Your City',
  principal_name: 'Principal Name',
  affiliation_no: 'Affiliation No. 0000000',
  school_code: 'School Code: 00000',
};

// Admin "create client" live draft preview: any `pv_*` query param overrides the
// identity fields of the rendered theme, so typed data appears on the real theme.
function draftIdentity(site, sp) {
  const get = (k) => (sp.get(`pv_${k}`) || '').trim();
  const name = get('name') || site.brand_name;
  const city = get('city') || site.city || SAMPLE_IDENTITY.city;
  const board = (get('board') || String(site.board || 'CBSE').split('·')[0].replace(/affiliat(ed|ion)/gi, '').trim() || 'CBSE');
  const phone = get('phone');
  const email = get('email');
  const address = get('address') || site.address || SAMPLE_IDENTITY.address;
  const classes = get('classes');
  const hours = get('hours');
  const fb = get('fb');
  const tagline = get('tagline');
  const gallery = Array.isArray(site.gallery) ? site.gallery : [];
  return {
    ...site,
    logo_url: '',
    brand_name: name,
    board,
    city,
    phone: phone || SAMPLE_IDENTITY.phone,
    whatsapp: phone || SAMPLE_IDENTITY.phone,
    email: email || SAMPLE_IDENTITY.email,
    facebook_url: fb,
    address,
    school_hours: hours || site.school_hours,
    classes_offered: classes || site.classes_offered,
    gallery: gallery.map((g, idx) => ({
      ...g,
      photo_url: `/samples/students/student-${(idx % 6) + 1}.svg`,
    })),
    tagline: tagline || `Inspiring Excellence in Education · ${city}`,
    hero_title: `Shaping Bright Futures at ${name}`,
    hero_subtitle: `${board}-affiliated campus in ${city} offering smart classrooms, holistic academics, sports & online admissions for Session ${site.admission_session || '2026–27'}.`,
    about_title: `About ${name}`,
    about_description: `A modern co-educational campus committed to strong academic foundations, modern classrooms, dedicated mentorship, and all-round student development at ${name}.`,
  };
}

function sampleIdentity(site) {
  const board = String(site.board || 'CBSE')
    .split('·')[0]
    .replace(/affiliat(ed|ion)/gi, '')
    .trim() || 'CBSE';
  const gallery = Array.isArray(site.gallery) ? site.gallery : [];
  return {
    ...site,
    ...SAMPLE_IDENTITY,
    logo_url: '',
    gallery: gallery.map((g, idx) => ({
      ...g,
      photo_url: `/samples/students/student-${(idx % 6) + 1}.svg`,
    })),
    tagline: `Inspiring Excellence in Education · ${SAMPLE_IDENTITY.city}`,
    hero_title: `Shaping Bright Futures at ${name}`,
    hero_subtitle: `${board}-affiliated campus in ${SAMPLE_IDENTITY.city} offering smart classrooms, holistic academics, sports & online admissions for Session ${site.admission_session || '2026–27'}.`,
    about_title: `About ${name}`,
    about_description:
      `A modern co-educational campus committed to strong academic foundations, modern STEM labs, dedicated mentorship, and all-round student development at ${name}.`,
  };
}

export default function PublicSchoolWebsitePage({ slugOverride = '' }) {
  const params = useParams();
  const section = params.section;
  const slug = (slugOverride || params.slug || '').toLowerCase();
  const [searchParams] = useSearchParams();
  const previewTheme = searchParams.get('preview_theme') || '';
  const previewToken = searchParams.get('preview_token') || '';
  // `own=1` keeps the school's real data while previewing another theme
  // (client dashboard). Without it, portfolio previews use sample identity.
  const ownPreview = searchParams.get('own') === '1';
  const activePage = ['admissions', 'academics', 'gallery', 'about', 'contact'].includes(section)
    ? section
    : ['admissions', 'academics', 'gallery', 'about', 'contact'].includes(
        slugOverride ? window.location.pathname.split('/').filter(Boolean)[0] : ''
      )
      ? window.location.pathname.split('/').filter(Boolean)[0]
      : 'home';

  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [notFound, setNotFound] = useState(false);
  const [mobileMenu, setMobileMenu] = useState(false);
  const [galleryCat, setGalleryCat] = useState('All');
  const [heroIdx, setHeroIdx] = useState(0);
  const [campusIdx, setCampusIdx] = useState(0);
  const [expandedNotice, setExpandedNotice] = useState(null);
  const [showAllNotices, setShowAllNotices] = useState(false);

  const [admForm, setAdmForm] = useState({
    student_name: '',
    dob: '',
    gender: 'Male',
    applying_class: 'Class I',
    parent_name: '',
    phone: '',
    email: '',
    previous_school: '',
    address: '',
    notes: '',
  });
  const [submittingAdm, setSubmittingAdm] = useState(false);
  const [submittedRef, setSubmittedRef] = useState('');

  const [contact, setContact] = useState({ name: '', phone: '', message: '' });
  const [sendingContact, setSendingContact] = useState(false);
  const [admInquiry, setAdmInquiry] = useState({ name: '', phone: '', message: '' });
  const [sendingAdmInquiry, setSendingAdmInquiry] = useState(false);

  useEffect(() => {
    setMobileMenu(false);
    window.scrollTo({ top: 0, behavior: 'instant' });
  }, [activePage, slug]);

  useEffect(() => {
    let alive = true;
    const params = new URLSearchParams();
    if (previewTheme) params.set('preview_theme', previewTheme);
    if (previewToken) params.set('preview_token', previewToken);
    const qs = params.toString() ? `?${params.toString()}` : '';
    fetch(`/api/v1/public/school/${slug}${qs}`)
      .then((res) => (res.ok ? res.json() : Promise.reject()))
      .then((json) => {
        if (alive) {
          setData(json);
          setNotFound(false);
        }
      })
      .catch(() => {
        if (alive) setNotFound(true);
      })
      .finally(() => {
        if (alive) setLoading(false);
      });
    return () => { alive = false; };
  }, [slug, previewTheme, previewToken]);

  async function handleAdmissionSubmit(e) {
    e.preventDefault();
    if (previewTheme) {
      toast.info('This is a sample preview — demo form submissions are disabled.');
      return;
    }
    setSubmittingAdm(true);
    try {
      const res = await fetch(`/api/v1/public/school/${slug}/admission`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(admForm),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.detail || 'Submission failed');
      setSubmittedRef(json.application_no);
      toast.success(json.message);
      setAdmForm({
        student_name: '', dob: '', gender: 'Male', applying_class: 'Class I',
        parent_name: '', phone: '', email: '', previous_school: '', address: '', notes: '',
      });
    } catch (err) {
      toast.error(err.message);
    } finally {
      setSubmittingAdm(false);
    }
  }

  /**
   * Admissions page form is a short enquiry: Name + Phone + Inquiry.
   * Every submission lands in the school dashboard under Website Inquiries.
   */
  async function handleAdmissionInquirySubmit(e) {
    e.preventDefault();
    if (previewTheme) {
      toast.info('This is a sample preview — demo enquiries are disabled.');
      return;
    }
    if (!admInquiry.name.trim() || !admInquiry.phone.trim()) {
      toast.error('Please add your name and phone number.');
      return;
    }
    setSendingAdmInquiry(true);
    try {
      const res = await fetch(`/api/v1/public/school/${slug}/inquiry`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: admInquiry.name,
          phone: admInquiry.phone,
          message: admInquiry.message,
          source_page: 'admission',
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.detail || 'Unable to send enquiry');
      toast.success(json.message);
      setAdmInquiry({ name: '', phone: '', message: '' });
    } catch (err) {
      toast.error(err.message || 'Unable to send enquiry');
    } finally {
      setSendingAdmInquiry(false);
    }
  }

  async function handleContactSubmit(e) {
    e.preventDefault();
    if (previewTheme) {
      toast.info('This is a sample preview — demo enquiries are disabled.');
      return;
    }
    setSendingContact(true);
    try {
      // Track which theme/page the lead came from (same 3 fields on every theme).
      const payload = {
        name: contact.name,
        phone: contact.phone,
        message: contact.message,
        source_page: activePage === 'contact' ? 'contact' : 'school_website',
      };
      const res = await fetch(`/api/v1/public/school/${slug}/inquiry`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.detail || 'Unable to send');
      toast.success(json.message);
      setContact({ name: '', phone: '', message: '' });
    } catch (err) {
      toast.error(err.message);
    } finally {
      setSendingContact(false);
    }
  }

  if (loading) {
    return <div className="min-h-screen flex items-center justify-center bg-white text-sm text-neutral-500">Loading school website...</div>;
  }

  if (notFound || !data?.website) {
    return (
      <div className="min-h-screen flex flex-col items-center justify-center bg-white p-6 text-center space-y-3">
        <GraduationCap className="w-10 h-10 text-neutral-400" />
        <h1 className="text-xl font-bold text-neutral-900">School Website Not Found</h1>
        <p className="text-xs text-neutral-500">This campus website has not been published yet.</p>
        <Link to="/" className="px-4 py-2 bg-neutral-900 text-white text-xs font-semibold">Back to Home</Link>
      </div>
    );
  }

  const isDraftPreview = Boolean(searchParams.get('pv_name') || searchParams.get('pv_draft'));
  const w = previewTheme && !ownPreview
    ? (isDraftPreview ? draftIdentity(data.website, searchParams) : sampleIdentity(data.website))
    : data.website;
  const notices = data.notices || [];
  const pal = buildThemePalette(w.theme_swatch || w.theme_color);
  const qs = previewTheme
    ? `?preview_theme=${encodeURIComponent(previewTheme)}${ownPreview ? '&own=1' : ''}`
    : '';

  const navLinks = [
    { id: 'home', label: 'HOME', to: `/school/${slug}${qs}` },
    { id: 'about', label: 'ABOUT US', to: `/school/${slug}/about${qs}` },
    { id: 'academics', label: 'ACADEMICS', to: `/school/${slug}/academics${qs}` },
    { id: 'admissions', label: 'ADMISSIONS', to: `/school/${slug}/admissions${qs}` },
    { id: 'gallery', label: 'GALLERY', to: `/school/${slug}/gallery${qs}` },
    { id: 'contact', label: 'CONTACT US', to: `/school/${slug}/contact${qs}` },
  ];

  const photoCards = (Array.isArray(w.photos) ? w.photos : []).map((p, i) => ({
    student_name: p.caption || `School Photo ${i + 1}`,
    class_or_batch: '',
    achievement: '',
    category: 'Campus Life',
    quote: '',
    photo_url: p.url,
  }));
  const achieverItems = Array.isArray(w.gallery) ? w.gallery : [];
  const galleryItems = [...photoCards, ...achieverItems];
  const galleryCategories = ['All', ...Array.from(new Set(achieverItems.map((g) => g.category).filter(Boolean)))];
  const filteredGallery = galleryCat === 'All' ? achieverItems : achieverItems.filter((g) => g.category === galleryCat);

  const waHref = whatsappLink(
    w.whatsapp || w.phone,
    `Hello ${w.brand_name}, I would like information about admissions for ${w.admission_session}.`,
  );

  const themeKey = (w.theme_layout || w.theme_color || '').toLowerCase();
  const sharedThemeProps = {
    slug,
    qs,
    activePage,
    w,
    notices,
    pal,
    waHref,
    isSample: Boolean(previewTheme),
    admForm,
    setAdmForm,
    handleAdmissionSubmit,
    submittingAdm,
    submittedRef,
    contact,
    setContact,
    handleContactSubmit,
    sendingContact,
    admInquiry,
    setAdmInquiry,
    handleAdmissionInquirySubmit,
    sendingAdmInquiry,
    mapUrl: mapEmbedUrl(w.google_maps_url),
    hasAdmissionForm: true,
    hasEnquiryForm: false,
  };

  // AI-designed themes carry their own layout spec + copy → data-driven renderer.
  // Must be checked BEFORE the base-layout branches: an AI theme also stores a
  // base layout, but its section order/palette must win.
  if (w.theme_design && Array.isArray(w.theme_design.sections) && w.theme_design.sections.length) {
    return <GenericThemeView {...sharedThemeProps} />;
  }
  if (themeKey === 'crimson') {
    return <OrchidsThemeView {...sharedThemeProps} />;
  }
  if (themeKey === 'royal') {
    return <DisEdgeThemeView {...sharedThemeProps} />;
  }
  if (themeKey === 'indigo') {
    return <GoenkaThemeView {...sharedThemeProps} />;
  }

  // Ticker items matching DPS top bar
  const tickerItems = [
    w.admissions_open ? `ADMISSIONS OPEN NOW — ${w.admission_session}` : null,
    w.admission_notice || null,
    ...notices.slice(0, 2).map((n) => n.title),
  ].filter(Boolean);
  const tickerText = tickerItems.length > 0 ? tickerItems : [`WELCOME TO ${w.brand_name.toUpperCase()}`];

  const imgs = getThemeImages(w);

  // Hero slides
  const heroSlides = [
    {
      image: imgs.classroom,
      headline: w.hero_title || `WELCOME TO ${w.brand_name}`,
    },
    {
      image: imgs.hero_campus,
      headline: `ADMISSIONS OPEN ${w.admission_session || '2026–27'}`,
    },
    {
      image: imgs.admissions,
      headline: w.tagline || 'INSPIRING BRIGHT FUTURES EVERY DAY',
    },
  ];
  const activeSlide = heroSlides[heroIdx % heroSlides.length];

  // Campus showcase slides (Screenshot 2 aerial/building banner)
  const campusSlides = [
    imgs.hero_campus,
    imgs.stats_banner,
    imgs.enquiry_banner,
  ];

  // 3 Academic Wings (Kindergarten / Primary & Secondary / Senior Secondary)
  const academicWings = [
    {
      label: 'KINDERGARTEN',
      image: imgs.campus_life,
      tint: '#d9f0c7',
    },
    {
      label: 'PRIMARY & SECONDARY',
      image: imgs.classroom,
      tint: pal.s100,
    },
    {
      label: 'SENIOR SECONDARY',
      image: imgs.admissions,
      tint: '#e2f2b5',
    },
  ];

  // Home gallery grid: uploaded school photos first, then theme images.
  const uploadedPhotos = (Array.isArray(w.photos) ? w.photos : []).filter((p) => p && p.url).slice(0, 6);
  const homeGalleryPhotos = (uploadedPhotos.length
    ? uploadedPhotos.map((p, i) => ({
        src: resolveMediaUrl(p.url),
        caption: p.caption || `School Photo ${i + 1}`,
      }))
    : [
        imgs.hero_campus,
        imgs.classroom,
        imgs.admissions,
        imgs.campus_life,
        imgs.stats_banner,
        imgs.enquiry_banner,
      ].map((src, i) => ({
        src,
        caption: ['Campus View', 'Smart Classroom', 'Student Collaboration', 'Early Learning', 'Academic Hall', 'Campus Seminar'][i],
      }))
  );

  const visibleNotices = showAllNotices ? notices : notices.slice(0, 3);

  const initials = (name) =>
    (name || 'S')
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((p) => p[0].toUpperCase())
      .join('');

  return (
    <div className="min-h-screen flex flex-col bg-white text-neutral-800 relative">
      {/* 1. Top Announcement Ticker Bar */}
      <div className="overflow-hidden text-white text-[11px] sm:text-xs font-semibold py-2" style={{ backgroundColor: pal.s600 }}>
        <div className="animate-school-marquee">
          {[0, 1].map((dup) => (
            <div key={dup} className="inline-flex items-center shrink-0">
              {tickerText.map((item, i) => (
                <span key={`${dup}-${i}`} className="inline-flex items-center">
                  <span className="px-5 tracking-wide">{item}</span>
                  <span className="opacity-45">|</span>
                </span>
              ))}
            </div>
          ))}
        </div>
      </div>

      {/* 2. Clean White Institutional Header */}
      <header className="sticky top-0 z-40 bg-white border-b border-neutral-200/80">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 h-20 flex items-center justify-between gap-4">
          <Link to={`/school/${slug}${qs}`} className="flex items-center gap-3 min-w-0">
            <div
              className="w-12 h-12 flex items-center justify-center shrink-0 overflow-hidden"
              style={{
                border: `1.5px solid ${pal.s600}`,
                borderRadius: '10px',
                backgroundColor: '#fff',
              }}
            >
              {w.logo_url ? (
                <img src={resolveMediaUrl(w.logo_url)} alt={w.brand_name} className="w-full h-full object-contain p-1" />
              ) : (
                <GraduationCap className="w-6 h-6" style={{ color: pal.s600 }} />
              )}
            </div>
            <div className="min-w-0 leading-tight">
              <span
                className="block font-black text-xs sm:text-sm uppercase tracking-tight line-clamp-2 max-w-[190px] sm:max-w-[230px]"
                style={{ color: pal.s600 }}
              >
                {w.brand_name}
              </span>
              {w.city && (
                <span className="block text-[10px] font-bold uppercase tracking-widest text-neutral-500 mt-0.5 truncate">
                  {w.city}
                </span>
              )}
            </div>
          </Link>

          <nav className="hidden md:flex items-center gap-4 lg:gap-6">
            {navLinks.map((l) => {
              const active = activePage === l.id;
              return (
                <Link
                  key={l.id}
                  to={l.to}
                  className="py-2 text-[11px] font-bold uppercase tracking-wider whitespace-nowrap transition border-b-2"
                  style={
                    active
                      ? { color: pal.s600, borderColor: pal.s600 }
                      : { color: pal.s700, borderColor: 'transparent' }
                  }
                >
                  {l.label}
                </Link>
              );
            })}
            {!previewTheme && (
              <a
                href={appLoginUrl()}
                className="py-2 text-[11px] font-bold uppercase tracking-wider whitespace-nowrap border-b-2 border-transparent hover:opacity-75"
                style={{ color: pal.s700 }}
              >
                LOGIN
              </a>
            )}
          </nav>

          <button
            type="button"
            onClick={() => setMobileMenu(true)}
            className="md:hidden p-2 border border-neutral-200 text-neutral-700"
            aria-label="Open menu"
          >
            <Menu className="w-5 h-5" />
          </button>
        </div>
      </header>

      {/* Mobile Navigation Drawer */}
      {mobileMenu && (
        <div className="fixed inset-0 z-50 md:hidden bg-black/50 flex justify-end">
          <div className="w-72 bg-white h-full p-6 flex flex-col justify-between shadow-2xl">
            <div className="space-y-4">
              <div className="flex items-center justify-between pb-3 border-b border-neutral-100">
                <span className="font-bold text-xs uppercase tracking-wider truncate" style={{ color: pal.s600 }}>
                  {w.brand_name}
                </span>
                <button type="button" onClick={() => setMobileMenu(false)} className="p-1 text-neutral-500">
                  <X className="w-5 h-5" />
                </button>
              </div>
              <div className="flex flex-col space-y-1">
                {navLinks.map((l) => (
                  <Link
                    key={l.id}
                    to={l.to}
                    className="px-3 py-2.5 text-xs font-bold uppercase tracking-wider"
                    style={
                      activePage === l.id
                        ? { backgroundColor: pal.s50, color: pal.s600 }
                        : { color: '#374151' }
                    }
                  >
                    {l.label}
                  </Link>
                ))}
                {!previewTheme && (
                  <a href={appLoginUrl()} className="px-3 py-2.5 text-xs font-bold uppercase tracking-wider text-neutral-600">
                    LOGIN
                  </a>
                )}
              </div>
            </div>
            <Link
              to={`/school/${slug}/admissions${qs}`}
              className="w-full py-3 text-center text-white text-xs font-bold uppercase tracking-wider"
              style={{ backgroundColor: pal.s600 }}
            >
              Enquire Now
            </Link>
          </div>
        </div>
      )}

      {/* Floating Right-Edge "Enquire Now" Tab (DPS Style) */}
      {activePage !== 'admissions' && (
        <Link
          to={`/school/${slug}/admissions${qs}`}
          className="fixed right-0 top-1/2 -translate-y-1/2 z-40 text-white text-[11px] font-bold tracking-wider px-2.5 py-4 shadow-lg hover:opacity-95 transition"
          style={{
            backgroundColor: pal.s600,
            writingMode: 'vertical-rl',
          }}
        >
          Enquire Now
        </Link>
      )}

      {/* ================= PAGE BODY ================= */}
      <main className="flex-1">
        {/* -------- HOME PAGE (DPS CLEAN EDITORIAL THEME) -------- */}
        {activePage === 'home' && (
          <>
            {/* Hero Full-Width Carousel */}
            <section className="relative w-full h-[360px] sm:h-[420px] lg:h-[520px] bg-neutral-900 overflow-hidden">
              <img
                src={activeSlide.image}
                alt={activeSlide.headline}
                className="w-full h-full object-cover object-center transition-all duration-500"
              />
              <div className="absolute inset-0 bg-black/15" />

              {/* Left / Right Slider Arrows */}
              <button
                type="button"
                aria-label="Previous slide"
                onClick={() => setHeroIdx((i) => (i - 1 + heroSlides.length) % heroSlides.length)}
                className="absolute left-3 sm:left-5 top-1/2 -translate-y-1/2 w-10 h-10 flex items-center justify-center text-white/90 hover:text-white transition"
              >
                <ChevronLeft className="w-8 h-8 drop-shadow" />
              </button>
              <button
                type="button"
                aria-label="Next slide"
                onClick={() => setHeroIdx((i) => (i + 1) % heroSlides.length)}
                className="absolute right-8 sm:right-12 top-1/2 -translate-y-1/2 w-10 h-10 flex items-center justify-center text-white/90 hover:text-white transition"
              >
                <ChevronRight className="w-8 h-8 drop-shadow" />
              </button>

              {/* Bold Bottom-Left Solid Brand Block */}
              <div
                className="absolute bottom-0 left-0 sm:left-6 md:left-10 max-w-sm sm:max-w-lg px-6 py-6 sm:px-9 sm:py-8 text-white shadow-xl"
                style={{ backgroundColor: pal.s600 }}
              >
                <h1 className="text-2xl sm:text-4xl lg:text-[42px] font-black uppercase leading-[1.08] tracking-tight">
                  {activeSlide.headline}
                </h1>
              </div>
            </section>

            {/* About Section (Clean Centered White Block) */}
            <section className="bg-white py-16 sm:py-24 px-5">
              <div className="max-w-2xl mx-auto">
                <h2 className="text-3xl sm:text-4xl font-black text-neutral-800 uppercase leading-tight tracking-tight">
                  ABOUT
                  <br />
                  {w.brand_name}
                </h2>
                <p className="mt-5 text-sm text-neutral-600 leading-7">
                  {w.about_description || w.hero_subtitle}
                </p>
                <Link
                  to={`/school/${slug}/about${qs}`}
                  className="inline-block mt-6 text-xs font-bold underline underline-offset-4 hover:opacity-80"
                  style={{ color: pal.s600 }}
                >
                  View More
                </Link>
              </div>
            </section>

            {/* Full-Width Campus Architecture Carousel */}
            <section className="relative w-full h-[300px] sm:h-[440px] lg:h-[500px] bg-neutral-100 overflow-hidden">
              <img
                src={campusSlides[campusIdx % campusSlides.length]}
                alt={`${w.brand_name} Campus`}
                className="w-full h-full object-cover"
              />
              <button
                type="button"
                aria-label="Previous campus photo"
                onClick={() => setCampusIdx((i) => (i - 1 + campusSlides.length) % campusSlides.length)}
                className="absolute left-3 sm:left-5 top-1/2 -translate-y-1/2 text-white/90 hover:text-white"
              >
                <ChevronLeft className="w-8 h-8 drop-shadow" />
              </button>
              <button
                type="button"
                aria-label="Next campus photo"
                onClick={() => setCampusIdx((i) => (i + 1) % campusSlides.length)}
                className="absolute right-8 sm:right-10 top-1/2 -translate-y-1/2 text-white/90 hover:text-white"
              >
                <ChevronRight className="w-8 h-8 drop-shadow" />
              </button>
            </section>

            {/* Choose Your Academics (3 Clean Columns) */}
            <section className="bg-white py-16 sm:py-24 px-5">
              <div className="max-w-5xl mx-auto">
                <h2 className="text-3xl sm:text-4xl font-black text-neutral-800 uppercase leading-tight tracking-tight text-center">
                  CHOOSE YOUR
                  <br />
                  ACADEMICS
                </h2>

                <div className="mt-12 grid grid-cols-1 sm:grid-cols-3 gap-10">
                  {academicWings.map((wing) => (
                    <Link
                      key={wing.label}
                      to={`/school/${slug}/academics${qs}`}
                      className="group flex flex-col items-center"
                    >
                      <div className="relative w-56 h-60 flex items-end justify-center">
                        <div
                          className="absolute right-2 bottom-0 w-40 h-48 transition-transform duration-300 group-hover:translate-x-1"
                          style={{ backgroundColor: wing.tint }}
                        />
                        <div className="relative z-10 w-48 h-56 overflow-hidden bg-neutral-100 shadow-sm">
                          <img
                            src={wing.image}
                            alt={wing.label}
                            className="w-full h-full object-cover object-top group-hover:scale-105 transition-transform duration-300"
                          />
                        </div>
                      </div>
                      <span
                        className="mt-4 text-xs sm:text-sm font-extrabold uppercase tracking-wider text-center"
                        style={{ color: pal.s600 }}
                      >
                        {wing.label}
                      </span>
                    </Link>
                  ))}
                </div>
              </div>
            </section>

            {/* Campus Life Strip */}
            <section className="w-full h-56 sm:h-72 lg:h-80 overflow-hidden bg-neutral-100">
              <img
                src={imgs.admissions}
                onError={onMediaError('admissions')}
                alt="Campus Life"
                className="w-full h-full object-cover object-center"
              />
            </section>

            {/* News & Events */}
            {notices.length > 0 && (
              <section id="news" className="bg-white pt-16 sm:pt-20 pb-10 px-5">
                <div className="max-w-5xl mx-auto">
                  <h2 className="text-3xl sm:text-4xl font-black text-neutral-800 uppercase tracking-tight text-center">
                    NEWS &amp; EVENTS
                  </h2>
                  {notices.length > 3 && (
                    <div className="mt-2 flex justify-end">
                      <button
                        type="button"
                        onClick={() => setShowAllNotices((v) => !v)}
                        className="text-xs font-bold underline underline-offset-4"
                        style={{ color: pal.s600 }}
                      >
                        {showAllNotices ? 'Show Less' : 'View All'}
                      </button>
                    </div>
                  )}

                  <div className="mt-8 grid grid-cols-1 sm:grid-cols-3 gap-6">
                    {visibleNotices.map((n, idx) => {
                      const isOpen = expandedNotice === n.id;
                      const isWarm = idx % 2 === 0;
                      return (
                        <article key={n.id} className="flex flex-col">
                          <div
                            className="h-40 w-full flex flex-col items-center justify-center p-4 text-center border border-neutral-200/70"
                            style={{ backgroundColor: isWarm ? '#facc15' : pal.s50 }}
                          >
                            <div className="bg-white px-4 py-3 shadow-sm w-full max-w-[85%]">
                              <span
                                className="block text-[10px] font-extrabold uppercase tracking-widest"
                                style={{ color: pal.s600 }}
                              >
                                {n.category || 'CAMPUS UPDATE'}
                              </span>
                              <p className="mt-1 text-sm font-black uppercase tracking-tight text-neutral-900 line-clamp-2 leading-tight">
                                {w.admission_session}
                              </p>
                            </div>
                          </div>

                          <h3 className="mt-3.5 text-sm font-bold text-neutral-800 leading-snug">
                            {n.title}
                          </h3>
                          {isOpen && n.body && (
                            <p className="mt-2 text-xs text-neutral-600 leading-relaxed">{n.body}</p>
                          )}
                          {n.body && (
                            <button
                              type="button"
                              onClick={() => setExpandedNotice(isOpen ? null : n.id)}
                              className="mt-2 self-start text-[11px] font-extrabold uppercase tracking-wider hover:underline"
                              style={{ color: pal.s600 }}
                            >
                              {isOpen ? 'SHOW LESS' : 'READ MORE »'}
                            </button>
                          )}
                        </article>
                      );
                    })}
                  </div>
                </div>
              </section>
            )}

            {/* Gallery (Clean 3-Column Photo Grid) */}
            <section className="bg-white pt-10 pb-16 sm:pb-20 px-4 sm:px-6">
              <div className="max-w-6xl mx-auto">
                <h2 className="text-3xl sm:text-4xl font-black text-neutral-800 uppercase tracking-tight text-center">
                  GALLERY
                </h2>
                <div className="mt-10 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
                  {homeGalleryPhotos.map((item, idx) => (
                    <Link
                      key={idx}
                      to={`/school/${slug}/gallery${qs}`}
                      className="group relative aspect-[16/10] overflow-hidden bg-neutral-100 block"
                    >
                      <img
                        src={item.src}
                        alt={item.caption}
                        className="w-full h-full object-cover object-top group-hover:scale-105 transition-transform duration-300"
                      />
                    </Link>
                  ))}
                </div>
              </div>
            </section>

            {/* Admissions Open Brand Banner (DPS Green + Yellow CTA Button) */}
            <section style={{ backgroundColor: pal.s600 }} className="text-white overflow-hidden">
              <div className="max-w-6xl mx-auto px-5 sm:px-8 grid grid-cols-1 md:grid-cols-12 items-center gap-8">
                <div className="md:col-span-7 py-12 sm:py-16 space-y-5">
                  <p className="text-xs font-bold uppercase tracking-widest text-white/80">
                    {w.brand_name}
                  </p>
                  <h2 className="text-3xl sm:text-5xl font-black uppercase leading-none tracking-tight">
                    ADMISSIONS OPEN
                    <br />
                    {w.admission_session || '2026–27'}
                  </h2>
                  <Link
                    to={`/school/${slug}/admissions${qs}`}
                    className="inline-flex items-center gap-2.5 px-7 py-3.5 bg-[#FACC15] hover:bg-[#EAB308] text-neutral-900 text-xs sm:text-sm font-extrabold uppercase tracking-wider transition"
                  >
                    ENQUIRE NOW
                    <ArrowRight className="w-4 h-4" />
                  </Link>
                </div>
                <div className="md:col-span-5 h-56 sm:h-72 self-end overflow-hidden">
                  <img
                    src={imgs.hero_campus}
                    onError={onMediaError('hero_campus')}
                    alt="Campus"
                    className="w-full h-full object-cover object-center"
                  />
                </div>
              </div>
            </section>
          </>
        )}

        {/* -------- ADMISSIONS PAGE -------- */}
        {activePage === 'admissions' && (
          <>
            <div style={{ backgroundColor: pal.s600 }} className="text-white py-12 px-5">
              <div className="max-w-4xl mx-auto">
                <p className="text-xs font-bold uppercase tracking-widest text-white/80">
                  Session {w.admission_session} · {w.admissions_open ? 'Admissions Open' : 'Closed'}
                </p>
                <h1 className="text-2xl sm:text-4xl font-black uppercase tracking-tight mt-1">
                  Admission Enquiry
                </h1>
                {w.classes_offered && (
                  <p className="text-xs sm:text-sm text-white/85 mt-2">{w.classes_offered}</p>
                )}
              </div>
            </div>

            <section className="max-w-4xl mx-auto px-5 py-12 space-y-6">
              {w.admissions_open ? (
                <form onSubmit={handleAdmissionInquirySubmit} className="bg-white border border-neutral-200 p-6 sm:p-8 space-y-5">
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    <div>
                      <label className="block text-xs font-semibold text-neutral-600 mb-1">Your Name *</label>
                      <input
                        required
                        value={admInquiry.name}
                        onChange={(e) => setAdmInquiry({ ...admInquiry, name: e.target.value })}
                        className="w-full px-3 py-2.5 text-sm border border-neutral-300 focus:outline-none"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-neutral-600 mb-1">Phone / Mobile Number *</label>
                      <input
                        required
                        type="tel"
                        value={admInquiry.phone}
                        onChange={(e) => setAdmInquiry({ ...admInquiry, phone: e.target.value })}
                        className="w-full px-3 py-2.5 text-sm border border-neutral-300 focus:outline-none"
                      />
                    </div>
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-neutral-600 mb-1">Your Inquiry</label>
                    <textarea
                      rows={4}
                      value={admInquiry.message}
                      onChange={(e) => setAdmInquiry({ ...admInquiry, message: e.target.value })}
                      placeholder="Class, session, fee structure or anything you want to ask…"
                      className="w-full px-3 py-2.5 text-sm border border-neutral-300 focus:outline-none"
                    />
                  </div>
                  <button
                    type="submit"
                    disabled={sendingAdmInquiry}
                    className="inline-flex items-center gap-2 px-7 py-3 text-white text-xs font-extrabold uppercase tracking-wider disabled:opacity-50"
                    style={{ backgroundColor: pal.s600 }}
                  >
                    <Send className="w-4 h-4" />
                    {sendingAdmInquiry ? 'Submitting...' : 'Submit Inquiry'}
                  </button>
                </form>
              ) : (
                <div className="border border-neutral-200 p-8 text-center text-sm text-neutral-600">
                  Online admissions are currently closed. {w.phone && <strong>{w.phone}</strong>}
                </div>
              )}
            </section>
          </>
        )}

        {/* -------- ACADEMICS PAGE -------- */}
        {activePage === 'academics' && (
          <>
            <div style={{ backgroundColor: pal.s600 }} className="text-white py-12 px-5">
              <div className="max-w-5xl mx-auto">
                <h1 className="text-2xl sm:text-4xl font-black uppercase tracking-tight">Academics</h1>
                {w.classes_offered && <p className="text-xs sm:text-sm text-white/85 mt-1">{w.classes_offered}</p>}
              </div>
            </div>
            <section className="max-w-5xl mx-auto px-5 py-14">
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
                {(w.programs || []).map((p, idx) => (
                  <div key={idx} className="border border-neutral-200 p-6 bg-white space-y-2">
                    <span className="text-xs font-black tracking-widest" style={{ color: pal.s600 }}>
                      0{idx + 1}
                    </span>
                    <h2 className="text-base font-bold text-neutral-900">{p.title}</h2>
                    <p className="text-xs text-neutral-600 leading-relaxed">{p.description}</p>
                  </div>
                ))}
              </div>
            </section>
          </>
        )}

        {/* -------- GALLERY PAGE -------- */}
        {activePage === 'gallery' && (
          <>
            <div style={{ backgroundColor: pal.s600 }} className="text-white py-12 px-5">
              <div className="max-w-6xl mx-auto">
                <h1 className="text-2xl sm:text-4xl font-black uppercase tracking-tight">Gallery</h1>
                <p className="text-xs sm:text-sm text-white/85 mt-1">Student achievers and campus highlights</p>
              </div>
            </div>

            <section className="max-w-6xl mx-auto px-5 py-12 space-y-8">
              <GalleryShowcase
                photos={w.photos}
                videos={w.videos}
                pal={pal}
                accent={pal.s400}
                brand={w.brand_name}
                heading="Campus Photo Gallery"
                videoHeading="Campus Video Gallery"
              />

              {galleryCategories.length > 1 && (
                <div className="flex flex-wrap items-center gap-2">
                  {galleryCategories.map((cat) => {
                    const active = galleryCat === cat;
                    return (
                      <button
                        key={cat}
                        type="button"
                        onClick={() => setGalleryCat(cat)}
                        className="px-4 py-1.5 text-xs font-bold uppercase tracking-wider border transition"
                        style={
                          active
                            ? { backgroundColor: pal.s600, color: '#fff', borderColor: pal.s600 }
                            : { backgroundColor: '#fff', color: '#404040', borderColor: '#d4d4d4' }
                        }
                      >
                        {cat}
                      </button>
                    );
                  })}
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6">
                {filteredGallery.map((g, idx) => (
                  <article key={idx} className="border border-neutral-200 bg-white overflow-hidden flex flex-col">
                    <div
                      className="h-56 flex items-center justify-center overflow-hidden"
                      style={{ backgroundColor: pal.s50 }}
                    >
                      {g.photo_url ? (
                        <img src={resolveMediaUrl(g.photo_url)} onError={onMediaError('campus_life')} alt={g.student_name} className="w-full h-full object-cover object-top" />
                      ) : (
                        <div className="w-16 h-16 rounded-full flex items-center justify-center text-white text-xl font-extrabold" style={{ backgroundColor: pal.s600 }}>
                          {initials(g.student_name)}
                        </div>
                      )}
                    </div>
                    <div className="p-5 space-y-1.5 flex-1">
                      <span className="text-[10px] font-extrabold uppercase tracking-wider" style={{ color: pal.s600 }}>
                        {g.category || 'Achiever'}
                      </span>
                      <h2 className="text-sm font-extrabold text-neutral-900">{g.student_name}</h2>
                      {g.class_or_batch && <p className="text-xs text-neutral-500">{g.class_or_batch}</p>}
                      {g.achievement && <p className="text-xs font-semibold text-neutral-800 pt-1">{g.achievement}</p>}
                      {g.quote && <p className="text-xs text-neutral-600 italic leading-relaxed pt-1">"{g.quote}"</p>}
                    </div>
                  </article>
                ))}
              </div>
            </section>
          </>
        )}

        {/* -------- ABOUT PAGE -------- */}
        {activePage === 'about' && (
          <>
            <div style={{ backgroundColor: pal.s600 }} className="text-white py-12 px-5">
              <div className="max-w-4xl mx-auto">
                <h1 className="text-2xl sm:text-4xl font-black uppercase tracking-tight">
                  {w.about_title || `About ${w.brand_name}`}
                </h1>
              </div>
            </div>
            <section className="max-w-4xl mx-auto px-5 py-14 space-y-8">
              <p className="text-sm text-neutral-700 leading-7">{w.about_description}</p>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 text-xs">
                <div className="p-4 border border-neutral-200"><span className="text-neutral-500 block">Board</span><strong className="text-neutral-900 mt-1 block">{w.board || 'CBSE'}</strong></div>
                <div className="p-4 border border-neutral-200"><span className="text-neutral-500 block">Affiliation No.</span><strong className="text-neutral-900 mt-1 block">{w.affiliation_no || 'Verified'}</strong></div>
                <div className="p-4 border border-neutral-200"><span className="text-neutral-500 block">School Code</span><strong className="text-neutral-900 mt-1 block">{w.school_code || 'Verified'}</strong></div>
              </div>
              {w.principal_message && (
                <div className="p-7 text-white space-y-2" style={{ backgroundColor: pal.s600 }}>
                  <p className="text-xs font-bold uppercase tracking-widest text-white/75">Principal's Message</p>
                  <p className="text-base italic leading-relaxed">"{w.principal_message}"</p>
                  {w.principal_name && <p className="text-xs font-bold pt-2">— {w.principal_name}, Principal</p>}
                </div>
              )}
            </section>
          </>
        )}

        {/* -------- CONTACT PAGE -------- */}
        {activePage === 'contact' && (
          <>
            <div style={{ backgroundColor: pal.s600 }} className="text-white py-12 px-5">
              <div className="max-w-5xl mx-auto">
                <h1 className="text-2xl sm:text-4xl font-black uppercase tracking-tight">Contact Us</h1>
              </div>
            </div>
            <section className="max-w-5xl mx-auto px-5 py-14 space-y-8">
              <div className="border border-neutral-200 p-6 space-y-4">
                <h2 className="text-sm font-extrabold uppercase tracking-wider text-neutral-900">Campus Office</h2>
                <div className="space-y-3 text-sm text-neutral-600">
                  {w.address && (
                    <p className="flex items-start gap-2.5">
                      <MapPin className="w-4 h-4 shrink-0 mt-0.5" style={{ color: pal.s600 }} />
                      <span>
                        {w.address}
                        {w.city && !w.address.toLowerCase().includes(w.city.toLowerCase()) ? `, ${w.city}` : ''}
                      </span>
                    </p>
                  )}
                  {w.phone && <p className="flex items-center gap-2.5"><Phone className="w-4 h-4 shrink-0" style={{ color: pal.s600 }} /> <a href={`tel:${w.phone}`} className="hover:underline">{w.phone}</a></p>}
                  {w.email && <p className="flex items-center gap-2.5"><Mail className="w-4 h-4 shrink-0" style={{ color: pal.s600 }} /> <a href={`mailto:${w.email}`} className="hover:underline">{w.email}</a></p>}
                  {w.school_hours && <p className="flex items-center gap-2.5"><Clock className="w-4 h-4 shrink-0" style={{ color: pal.s600 }} /> <span>{w.school_hours}</span></p>}
                </div>
                {waHref && (
                  <a
                    href={waHref}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex px-5 py-2.5 text-white text-xs font-bold uppercase tracking-wider items-center justify-center gap-2"
                    style={{ backgroundColor: pal.s600 }}
                  >
                    <MessageCircle className="w-4 h-4" /> WhatsApp Desk
                  </a>
                )}
              </div>

              {mapEmbedUrl(w.google_maps_url) && (
                <div className="border border-neutral-200 overflow-hidden">
                  <iframe
                    title={`${w.brand_name} location map`}
                    src={mapEmbedUrl(w.google_maps_url)}
                    className="w-full h-[360px]"
                    loading="lazy"
                    referrerPolicy="no-referrer-when-downgrade"
                    allowFullScreen
                  />
                </div>
              )}
            </section>
          </>
        )}
      </main>

      {/* Clean Light Institutional Footer (DPS Style) */}
      <footer className="bg-neutral-50 border-t border-neutral-200 text-neutral-700">
        <div className="max-w-6xl mx-auto px-5 sm:px-8 py-12 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-8 text-xs">
          <div className="space-y-3">
            <div className="flex items-center gap-2.5">
              <div
                className="w-11 h-11 flex items-center justify-center shrink-0 overflow-hidden bg-white"
                style={{ border: `1.5px solid ${pal.s600}`, borderRadius: '8px' }}
              >
                {w.logo_url ? (
                  <img src={resolveMediaUrl(w.logo_url)} alt={w.brand_name} className="w-full h-full object-contain p-1" />
                ) : (
                  <GraduationCap className="w-5 h-5" style={{ color: pal.s600 }} />
                )}
              </div>
              <span className="font-black text-xs uppercase leading-tight" style={{ color: pal.s600 }}>
                {w.brand_name}
              </span>
            </div>
            {(w.address || w.city) && (
              <p className="leading-relaxed font-medium" style={{ color: pal.s700 }}>
                {w.address}
                {w.city && !(w.address || '').toLowerCase().includes(w.city.toLowerCase()) ? `, ${w.city}` : ''}
              </p>
            )}
          </div>

          <div className="space-y-2.5">
            <h3 className="font-extrabold uppercase tracking-wider text-neutral-800">IMPORTANT LINKS</h3>
            <ul className="space-y-1.5 font-bold uppercase text-[11px]" style={{ color: pal.s600 }}>
              <li><Link to={`/school/${slug}${qs}`} className="hover:underline">HOME</Link></li>
              <li><Link to={`/school/${slug}/gallery${qs}`} className="hover:underline">GALLERY</Link></li>
              <li><Link to={`/school/${slug}/contact${qs}`} className="hover:underline">CONTACT US</Link></li>
            </ul>
          </div>

          <div className="space-y-2.5">
            <h3 className="font-extrabold uppercase tracking-wider text-neutral-800">USEFUL LINKS</h3>
            <ul className="space-y-1.5 font-bold uppercase text-[11px]" style={{ color: pal.s600 }}>
              <li><Link to={`/school/${slug}/admissions${qs}`} className="hover:underline">ADMISSIONS</Link></li>
              <li><Link to={`/school/${slug}/academics${qs}`} className="hover:underline">ACADEMICS</Link></li>
              <li><Link to={`/school/${slug}/about${qs}`} className="hover:underline">ABOUT US</Link></li>
            </ul>
          </div>

          <div className="space-y-2">
            <h3 className="font-extrabold uppercase tracking-wider text-neutral-800">CONTACT US</h3>
            {w.phone && (
              <p>
                Phone:{' '}
                <a href={`tel:${w.phone}`} className="font-bold hover:underline" style={{ color: pal.s600 }}>
                  {w.phone}
                </a>
              </p>
            )}
            {w.whatsapp && w.whatsapp !== w.phone && (
              <p>
                Mobile:{' '}
                <a href={`tel:${w.whatsapp}`} className="font-bold hover:underline" style={{ color: pal.s600 }}>
                  {w.whatsapp}
                </a>
              </p>
            )}
            {w.email && (
              <p>
                Email:{' '}
                <a href={`mailto:${w.email}`} className="font-bold hover:underline break-all" style={{ color: pal.s600 }}>
                  {w.email}
                </a>
              </p>
            )}
            {waHref && (
              <div className="pt-2">
                <a
                  href={waHref}
                  target="_blank"
                  rel="noreferrer"
                  aria-label="WhatsApp"
                  className="inline-flex items-center justify-center w-8 h-8 rounded-full border hover:opacity-80"
                  style={{ borderColor: pal.s600, color: pal.s600 }}
                >
                  <MessageCircle className="w-4 h-4" />
                </a>
                <SocialLinks w={w} className="ml-2" style={{ borderColor: pal.s600, color: pal.s600 }} />
              </div>
            )}
          </div>
        </div>
        <div className="h-2 w-full" style={{ backgroundColor: pal.s600 }} />
      </footer>
    </div>
  );
}
