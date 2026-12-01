import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Award,
  CheckCircle2,
  ChevronDown,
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
import { resolveMediaUrl } from '../../api/client';
import { getThemeImages } from '../../lib/themeImages';

const CLASSES = [
  'Nursery', 'LKG', 'UKG', 'Class I', 'Class II', 'Class III', 'Class IV', 'Class V',
  'Class VI', 'Class VII', 'Class VIII', 'Class IX', 'Class X', 'Class XI (Science)',
  'Class XI (Commerce)', 'Class XI (Humanities)', 'Class XII',
];

export default function OrchidsThemeView({
  slug,
  qs,
  activePage,
  w,
  notices,
  pal,
  waHref,
  isSample = false,
  admForm,
  setAdmForm,
  handleAdmissionSubmit,
  submittingAdm,
  submittedRef,
  contact,
  setContact,
  handleContactSubmit,
  sendingContact,
}) {
  const [mobileMenu, setMobileMenu] = useState(false);
  const [galleryCat, setGalleryCat] = useState('All');
  const [openFaq, setOpenFaq] = useState(0);
  const imgs = getThemeImages(w);
  const LAB_PHOTOS = [imgs.campus_life, imgs.classroom, imgs.admissions, imgs.enquiry_banner];

  // Live Hero Quick Admission Form
  const [quickAdm, setQuickAdm] = useState({
    parent_name: '',
    student_name: '',
    phone: '',
    email: '',
    applying_class: 'Class I',
  });
  const [sendingQuick, setSendingQuick] = useState(false);
  const [quickRef, setQuickRef] = useState('');

  async function submitQuickHeroForm(e) {
    e.preventDefault();
    setSendingQuick(true);
    try {
      const res = await fetch(`/api/v1/public/school/${slug}/admission`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          student_name: quickAdm.student_name,
          parent_name: quickAdm.parent_name,
          phone: quickAdm.phone,
          email: quickAdm.email,
          applying_class: quickAdm.applying_class,
          gender: 'Male',
          dob: '',
          previous_school: '',
          address: '',
          notes: 'Hero Quick Enquiry',
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.detail || 'Submission failed');
      setQuickRef(json.application_no);
      toast.success(json.message);
      setQuickAdm({ parent_name: '', student_name: '', phone: '', email: '', applying_class: 'Class I' });
    } catch (err) {
      toast.error(err.message);
    } finally {
      setSendingQuick(false);
    }
  }

  const navLinks = [
    { id: 'admissions', label: 'Admission', to: `/school/${slug}/admissions${qs}` },
    { id: 'academics', label: 'Curriculum', to: `/school/${slug}/academics${qs}` },
    { id: 'gallery', label: 'Campus Life', to: `/school/${slug}/gallery${qs}` },
    { id: 'about', label: 'About Us', to: `/school/${slug}/about${qs}` },
    { id: 'contact', label: 'Contact', to: `/school/${slug}/contact${qs}` },
  ];

  const galleryItems = Array.isArray(w.gallery) ? w.gallery : [];
  const galleryCategories = ['All', ...Array.from(new Set(galleryItems.map((g) => g.category).filter(Boolean)))];
  const filteredGallery = galleryCat === 'All' ? galleryItems : galleryItems.filter((g) => g.category === galleryCat);

  const reviewCards = galleryItems.filter((g) => g.quote).slice(0, 3);
  const labCards = (w.programs || []).slice(0, 4);

  const boardShort = (w.board || 'CBSE').split(' ')[0];
  const faqs = [
    {
      q: `What curriculum does ${w.brand_name} follow?`,
      a: `${w.brand_name} follows the ${w.board || 'CBSE'} curriculum covering ${w.classes_offered || 'Nursery to Class XII'} with focus on academics, STEM labs, sports, and arts.`,
    },
    {
      q: `What are the school timings and campus facilities?`,
      a: `Campus timings are ${w.school_hours || 'Monday to Saturday, 8:00 AM to 2:30 PM'}. Facilities include smart classrooms, science & robotics labs, library, and sports grounds.`,
    },
    {
      q: `How does ${w.brand_name} manage student safety and transport?`,
      a: w.transport_available
        ? `The campus features CCTV surveillance and ${w.transport_note || 'GPS-tracked school bus transport across major routes'}.`
        : 'The campus is monitored 24/7 with CCTV surveillance, verified staff, and dedicated student safety protocols.',
    },
    {
      q: `What is the admission process for Session ${w.admission_session || '2026–27'}?`,
      a: `Submit the online enquiry form on this website. Our admissions counsellor will schedule a campus visit and interaction.`,
    },
    {
      q: `How can parents stay connected and track student progress?`,
      a: `Parents receive regular attendance updates, campus notices, and term progress reports directly through the school portal.`,
    },
  ];

  const initials = (name) =>
    (name || 'S')
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((p) => p[0].toUpperCase())
      .join('');

  return (
    <div className="min-h-screen flex flex-col bg-white text-neutral-900 relative">
      {/* 1. Crimson Brand Top Header Bar (Orchids Style) */}
      <div style={{ backgroundColor: pal.s600 }} className="text-white">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 py-3 flex flex-wrap items-center justify-between gap-3">
          <Link to={`/school/${slug}${qs}`} className="flex items-center gap-2.5 min-w-0">
            <div className="w-10 h-10 rounded-lg bg-white flex items-center justify-center shrink-0 overflow-hidden shadow-sm">
              {w.logo_url ? (
                <img src={resolveMediaUrl(w.logo_url)} alt={w.brand_name} className="w-full h-full object-contain p-1" />
              ) : (
                <GraduationCap className="w-5 h-5" style={{ color: pal.s600 }} />
              )}
            </div>
            <div className="min-w-0 leading-tight">
              <span className="block font-black text-sm sm:text-base tracking-wide uppercase truncate max-w-[220px] sm:max-w-[300px]">
                {w.brand_name}
              </span>
              <span className="block text-[10px] text-white/80 truncate">
                {w.board || 'International School'}
              </span>
            </div>
          </Link>

          <div className="hidden lg:flex items-center gap-5 text-xs">
            {w.phone && (
              <a href={`tel:${w.phone}`} className="inline-flex items-center gap-1.5 font-semibold hover:opacity-85">
                <Phone className="w-3.5 h-3.5" />
                {w.phone}
              </a>
            )}
            {w.email && (
              <a href={`mailto:${w.email}`} className="inline-flex items-center gap-1.5 font-medium hover:opacity-85">
                <Mail className="w-3.5 h-3.5" />
                {w.email}
              </a>
            )}
            <Link
              to={`/school/${slug}/admissions${qs}`}
              className="px-4 py-2 rounded-lg bg-neutral-950 text-white text-xs font-bold hover:bg-neutral-800 transition"
            >
              Admissions {w.admission_session || '2026–27'}
            </Link>
            {!isSample && (
              <Link
                to="/login"
                className="px-4 py-2 rounded-lg bg-black/35 border border-white/20 text-white text-xs font-bold hover:bg-black/55 transition"
              >
                Portal Login
              </Link>
            )}
          </div>

          <button
            type="button"
            onClick={() => setMobileMenu(true)}
            className="md:hidden p-2 rounded-lg bg-white/15 text-white"
            aria-label="Open menu"
          >
            <Menu className="w-5 h-5" />
          </button>
        </div>
      </div>

      {/* 2. Clean White Sticky Sub-Navbar */}
      <header className="sticky top-0 z-40 bg-white border-b border-neutral-200 shadow-sm">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 h-14 flex items-center justify-between gap-4">
          <div className="flex items-center gap-5 overflow-x-auto">
            <Link
              to={`/school/${slug}${qs}`}
              className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded-full text-xs font-bold text-white shrink-0"
              style={{ backgroundColor: pal.s600 }}
            >
              Day &amp; K-12 Campus
            </Link>
            <nav className="hidden md:flex items-center gap-6">
              {navLinks.map((l) => {
                const active = activePage === l.id;
                return (
                  <Link
                    key={l.id}
                    to={l.to}
                    className="text-xs font-semibold whitespace-nowrap transition"
                    style={active ? { color: pal.s600, fontWeight: 700 } : { color: '#374151' }}
                  >
                    {l.label}
                  </Link>
                );
              })}
            </nav>
          </div>
          {w.city && (
            <span className="hidden sm:inline-block text-[11px] font-semibold" style={{ color: pal.s600 }}>
              {w.city} Campus
            </span>
          )}
        </div>
      </header>

      {/* Mobile Drawer */}
      {mobileMenu && (
        <div className="fixed inset-0 z-50 md:hidden bg-black/50 flex justify-end">
          <div className="w-72 bg-white h-full p-5 flex flex-col justify-between shadow-2xl">
            <div className="space-y-4">
              <div className="flex items-center justify-between pb-3 border-b border-neutral-100">
                <span className="font-bold text-xs uppercase truncate" style={{ color: pal.s600 }}>{w.brand_name}</span>
                <button type="button" onClick={() => setMobileMenu(false)} className="p-1 text-neutral-500">
                  <X className="w-5 h-5" />
                </button>
              </div>
              <div className="flex flex-col space-y-1">
                <Link to={`/school/${slug}${qs}`} onClick={() => setMobileMenu(false)} className="px-3 py-2 text-sm font-semibold text-neutral-800">Home</Link>
                {navLinks.map((l) => (
                  <Link key={l.id} to={l.to} onClick={() => setMobileMenu(false)} className="px-3 py-2 text-sm font-semibold text-neutral-700">
                    {l.label}
                  </Link>
                ))}
                {!isSample && (
                  <Link to="/login" onClick={() => setMobileMenu(false)} className="px-3 py-2 text-sm font-semibold text-neutral-700">Portal Login</Link>
                )}
              </div>
            </div>
            <Link
              to={`/school/${slug}/admissions${qs}`}
              onClick={() => setMobileMenu(false)}
              className="w-full py-2.5 rounded-lg text-center text-white text-xs font-bold"
              style={{ backgroundColor: pal.s600 }}
            >
              Admissions {w.admission_session}
            </Link>
          </div>
        </div>
      )}

      {/* Right Sticky "Need Help!" Tab + Bottom WhatsApp Pill (Orchids Style) */}
      {activePage !== 'contact' && (
        <Link
          to={`/school/${slug}/contact${qs}`}
          className="fixed right-0 top-1/2 -translate-y-1/2 z-40 text-white text-[11px] font-bold px-2.5 py-4 rounded-l-lg shadow-lg hover:opacity-95"
          style={{ backgroundColor: pal.s600, writingMode: 'vertical-rl' }}
        >
          Need Help!
        </Link>
      )}
      {waHref && (
        <a
          href={waHref}
          target="_blank"
          rel="noreferrer"
          className="fixed right-4 bottom-5 z-40 inline-flex items-center gap-2 px-4 py-2.5 rounded-full bg-[#15803d] hover:bg-[#166534] text-white text-xs font-bold shadow-xl transition"
        >
          <MessageCircle className="w-4 h-4" />
          Chat with us
        </a>
      )}

      {/* ================= PAGE CONTENT ================= */}
      <main className="flex-1">
        {activePage === 'home' && (
          <>
            {/* HERO BANNER WITH INLINE LIVE ADMISSIONS CARD */}
            <section className="bg-gradient-to-r from-[#fbf5ee] via-[#fdfaf6] to-[#f8efe6] border-b border-neutral-200/70">
              <div className="max-w-7xl mx-auto px-4 sm:px-6 py-10 lg:py-12 grid grid-cols-1 lg:grid-cols-12 gap-8 items-center">
                {/* Left Showcase & Highlight */}
                <div className="lg:col-span-7 grid grid-cols-1 sm:grid-cols-12 gap-6 items-center">
                  <div className="sm:col-span-6 rounded-2xl overflow-hidden shadow-md border border-white bg-white">
                    <img
                      src={imgs.admissions}
                      alt={w.brand_name}
                      className="w-full h-64 sm:h-72 object-cover"
                    />
                  </div>
                  <div className="sm:col-span-6 space-y-3 text-center sm:text-left">
                    <p className="text-xs font-extrabold uppercase tracking-widest" style={{ color: pal.s600 }}>
                      The School of Champions
                    </p>
                    <h1 className="text-2xl sm:text-3xl font-black leading-tight text-neutral-900">
                      {w.hero_title || `Empowering Every Student at ${w.brand_name}`}
                    </h1>
                    <p className="text-xs font-bold uppercase tracking-wide" style={{ color: pal.s700 }}>
                      {w.years_excellence || '15+ Years of Academic Excellence'} · {w.classes_offered || 'Nursery to Class XII'}
                    </p>
                  </div>
                </div>

                {/* Right Soft Blush Admissions Open Quick Form */}
                <div className="lg:col-span-5">
                  <div className="rounded-2xl bg-[#fdecef] border border-[#f5c7d0] shadow-xl p-5 space-y-3.5">
                    <div className="flex items-center justify-between gap-2 flex-wrap">
                      <span className="text-sm font-extrabold" style={{ color: pal.s600 }}>
                        Admissions Open for
                      </span>
                      <span
                        className="px-3 py-0.5 rounded-full bg-white text-xs font-bold border"
                        style={{ color: pal.s600, borderColor: pal.s600 }}
                      >
                        {w.admission_session || '2026–27'}
                      </span>
                    </div>

                    {quickRef ? (
                      <div className="bg-white rounded-xl p-4 border border-emerald-200 space-y-1.5">
                        <div className="flex items-center gap-2 text-emerald-700 font-bold text-xs">
                          <CheckCircle2 className="w-4 h-4" />
                          Enquiry Submitted · {quickRef}
                        </div>
                        <p className="text-[11px] text-neutral-600">
                          Our admissions team will reach out to you shortly.
                        </p>
                        <button
                          type="button"
                          onClick={() => setQuickRef('')}
                          className="text-[11px] font-bold underline"
                          style={{ color: pal.s600 }}
                        >
                          Submit another enquiry
                        </button>
                      </div>
                    ) : (
                      <form onSubmit={submitQuickHeroForm} className="space-y-2.5">
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                          <div>
                            <label className="block text-[11px] font-bold text-neutral-700 mb-0.5">Parent Name *</label>
                            <input
                              required
                              placeholder="Parent Name"
                              value={quickAdm.parent_name}
                              onChange={(e) => setQuickAdm({ ...quickAdm, parent_name: e.target.value })}
                              className="w-full px-3 py-2 text-xs bg-white border border-neutral-200 rounded-lg focus:outline-none"
                            />
                          </div>
                          <div>
                            <label className="block text-[11px] font-bold text-neutral-700 mb-0.5">Child Name *</label>
                            <input
                              required
                              placeholder="Child Name"
                              value={quickAdm.student_name}
                              onChange={(e) => setQuickAdm({ ...quickAdm, student_name: e.target.value })}
                              className="w-full px-3 py-2 text-xs bg-white border border-neutral-200 rounded-lg focus:outline-none"
                            />
                          </div>
                          <div>
                            <label className="block text-[11px] font-bold text-neutral-700 mb-0.5">Mobile No. *</label>
                            <input
                              required
                              placeholder="+91 Mobile No"
                              value={quickAdm.phone}
                              onChange={(e) => setQuickAdm({ ...quickAdm, phone: e.target.value })}
                              className="w-full px-3 py-2 text-xs bg-white border border-neutral-200 rounded-lg focus:outline-none"
                            />
                          </div>
                          <div>
                            <label className="block text-[11px] font-bold text-neutral-700 mb-0.5">Email</label>
                            <input
                              type="email"
                              placeholder="your@email.com"
                              value={quickAdm.email}
                              onChange={(e) => setQuickAdm({ ...quickAdm, email: e.target.value })}
                              className="w-full px-3 py-2 text-xs bg-white border border-neutral-200 rounded-lg focus:outline-none"
                            />
                          </div>
                        </div>
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 items-end">
                          <div>
                            <label className="block text-[11px] font-bold text-neutral-700 mb-0.5">Select Grade *</label>
                            <select
                              value={quickAdm.applying_class}
                              onChange={(e) => setQuickAdm({ ...quickAdm, applying_class: e.target.value })}
                              className="w-full px-3 py-2 text-xs bg-white border border-neutral-200 rounded-lg focus:outline-none"
                            >
                              {CLASSES.map((c) => <option key={c}>{c}</option>)}
                            </select>
                          </div>
                          <button
                            type="submit"
                            disabled={sendingQuick}
                            className="w-full py-2.5 rounded-lg text-white text-xs font-extrabold tracking-wide shadow-sm disabled:opacity-50"
                            style={{ backgroundColor: pal.s600 }}
                          >
                            {sendingQuick ? 'Submitting...' : 'Submit'}
                          </button>
                        </div>
                      </form>
                    )}
                  </div>
                </div>
              </div>
            </section>

            {/* CENTERED INTRODUCTION BLOCK */}
            <section className="max-w-5xl mx-auto px-5 py-12 text-center space-y-4">
              <h2 className="text-xl sm:text-2xl font-extrabold text-neutral-900">
                Best {boardShort} School in {w.city || 'India'} — {w.brand_name}
              </h2>
              <p className="text-xs sm:text-sm text-neutral-600 leading-7 text-left sm:text-center max-w-4xl mx-auto">
                {w.about_description}
              </p>
              {w.hero_subtitle && (
                <p className="text-xs sm:text-sm text-neutral-600 leading-7 text-left sm:text-center max-w-4xl mx-auto">
                  {w.hero_subtitle}
                </p>
              )}
            </section>

            {/* TRUSTED BY PARENTS — BOLD BLACK SPLIT BANNER */}
            <section className="bg-black text-white">
              <div className="max-w-7xl mx-auto px-5 sm:px-8 grid grid-cols-1 lg:grid-cols-12 items-center gap-8">
                <div className="lg:col-span-5 py-12 space-y-4">
                  <h2 className="text-3xl sm:text-4xl font-black uppercase leading-tight tracking-tight">
                    TRUSTED BY PARENTS
                    <br />
                    NATIONWIDE
                  </h2>
                  <p className="text-xs sm:text-sm text-neutral-300 leading-relaxed">
                    {w.brand_name} combines {w.years_excellence || 'proven academic excellence'} with future-ready classrooms and holistic mentorship.
                  </p>
                  <Link
                    to={`/school/${slug}/admissions${qs}`}
                    className="inline-flex items-center gap-1.5 px-5 py-2.5 rounded-lg text-white text-xs font-bold hover:opacity-90"
                    style={{ backgroundColor: pal.s600 }}
                  >
                    Enquire Now <ChevronRight className="w-4 h-4" />
                  </Link>
                </div>
                <div className="lg:col-span-7 relative h-64 sm:h-80 overflow-hidden">
                  <img
                    src={imgs.classroom}
                    alt="Campus Experience"
                    className="w-full h-full object-cover"
                  />
                  <div
                    className="absolute bottom-5 left-5 px-5 py-3 text-white shadow-lg max-w-xs"
                    style={{ backgroundColor: `${pal.s600}e6` }}
                  >
                    <p className="text-xs sm:text-sm font-bold leading-snug">
                      Explore the {w.brand_name} Experience Designed to Create Champions
                    </p>
                  </div>
                </div>
              </div>
            </section>

            {/* EXPLORE OUR CAMPUS CARD (Orchids Branch Card Style) */}
            <section className="max-w-5xl mx-auto px-5 py-14 space-y-6">
              <div className="text-center space-y-2">
                <h2 className="text-xl sm:text-2xl font-extrabold text-neutral-900">
                  Explore Our Campus{w.city ? ` in ${w.city}` : ''}
                </h2>
                <div className="inline-block px-6 py-1.5 rounded-md text-white text-xs font-bold" style={{ backgroundColor: pal.s600 }}>
                  {w.board || 'All Grades'}
                </div>
              </div>

              <div className="bg-white rounded-2xl border border-neutral-200 shadow-md overflow-hidden">
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-1.5 p-2 bg-neutral-50">
                  <img src={imgs.hero_campus} alt="Campus" className="w-full h-44 object-cover rounded-xl" />
                  <img src={imgs.stats_banner} alt="Academic Block" className="w-full h-44 object-cover rounded-xl" />
                  <img src={imgs.campus_life} alt="Learning Studio" className="w-full h-44 object-cover rounded-xl" />
                </div>

                <div className="p-6 space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <h3 className="text-base sm:text-lg font-extrabold" style={{ color: pal.s600 }}>
                        {w.brand_name}{w.city ? `, ${w.city}` : ''}
                      </h3>
                      {w.address && <p className="text-xs text-neutral-500 mt-0.5">{w.address}</p>}
                    </div>
                    <div className="flex items-center gap-2">
                      <Link
                        to={`/school/${slug}/admissions${qs}`}
                        className="px-5 py-2.5 rounded-lg text-white text-xs font-bold"
                        style={{ backgroundColor: pal.s600 }}
                      >
                        Apply now
                      </Link>
                      {w.phone && (
                        <a
                          href={`tel:${w.phone}`}
                          aria-label="Call Campus"
                          className="w-9 h-9 rounded-full text-white flex items-center justify-center"
                          style={{ backgroundColor: pal.s600 }}
                        >
                          <Phone className="w-4 h-4" />
                        </a>
                      )}
                      {waHref && (
                        <a
                          href={waHref}
                          target="_blank"
                          rel="noreferrer"
                          aria-label="WhatsApp"
                          className="w-9 h-9 rounded-full bg-[#22c55e] text-white flex items-center justify-center"
                        >
                          <MessageCircle className="w-4 h-4" />
                        </a>
                      )}
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 py-3 border-y border-neutral-200 text-center">
                    <div>
                      <span className="block text-xs font-bold text-neutral-800">Grades</span>
                      <span className="text-xs font-semibold" style={{ color: pal.s600 }}>
                        {w.classes_offered || 'Pre-Nursery – Grade XII'}
                      </span>
                    </div>
                    <div className="sm:border-l sm:border-neutral-200">
                      <span className="block text-xs font-bold text-neutral-800">School Timings</span>
                      <span className="text-xs font-semibold" style={{ color: pal.s600 }}>
                        {w.school_hours || '08:00 AM – 02:30 PM'}
                      </span>
                    </div>
                  </div>
                </div>
              </div>
            </section>

            {/* INTERACTIVE LEARNING — 2x2 CRIMSON-BORDERED LAB CARDS */}
            {labCards.length > 0 && (
              <section className="max-w-6xl mx-auto px-5 py-10 space-y-6">
                <div className="text-center max-w-3xl mx-auto space-y-2">
                  <h2 className="text-xl sm:text-2xl font-extrabold text-neutral-900">
                    Interactive Learning at {w.brand_name}
                  </h2>
                  <p className="text-xs sm:text-sm text-neutral-600 leading-relaxed">
                    Hands-on learning across modern classrooms, STEM labs, sports, and creative studios.
                  </p>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-5">
                  {labCards.map((prog, idx) => (
                    <Link
                      key={idx}
                      to={`/school/${slug}/academics${qs}`}
                      className="group relative rounded-2xl border-2 overflow-hidden block h-64 sm:h-72 bg-neutral-100"
                      style={{ borderColor: pal.s600 }}
                    >
                      <img
                        src={LAB_PHOTOS[idx % LAB_PHOTOS.length]}
                        alt={prog.title}
                        className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                      />
                      <div
                        className="absolute bottom-0 right-0 left-6 sm:left-16 px-4 py-2.5 text-white flex items-center gap-2.5 rounded-tl-xl"
                        style={{ backgroundColor: pal.s600 }}
                      >
                        <span className="w-3.5 h-3.5 bg-[#FACC15] rotate-45 shrink-0" />
                        <span className="text-xs font-extrabold truncate">{prog.title}</span>
                      </div>
                    </Link>
                  ))}
                </div>
              </section>
            )}

            {/* PARENT & STUDENT REVIEWS — JET-BLACK ROUNDED CARDS */}
            {reviewCards.length > 0 && (
              <section className="max-w-6xl mx-auto px-5 py-14 space-y-6">
                <div className="text-center space-y-1.5">
                  <h2 className="text-xl sm:text-2xl font-extrabold text-neutral-900">
                    {w.brand_name} Reviews by Parents &amp; Students
                  </h2>
                  <p className="text-xs text-neutral-500">
                    Real stories from our school community.
                  </p>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
                  {reviewCards.map((r, idx) => (
                    <article key={idx} className="bg-black text-white rounded-2xl p-6 flex flex-col justify-between space-y-4">
                      <div className="flex items-start justify-between gap-3">
                        <div className="flex items-center gap-3 min-w-0">
                          <div
                            className="w-12 h-12 rounded-full bg-white flex items-center justify-center font-extrabold text-xs shrink-0"
                            style={{ color: pal.s600 }}
                          >
                            {initials(r.student_name)}
                          </div>
                          <div className="min-w-0">
                            <h3 className="text-xs font-bold text-white truncate">{r.student_name}</h3>
                            <p className="text-[11px] text-neutral-400 truncate">{r.class_or_batch}</p>
                          </div>
                        </div>
                        <span className="text-3xl font-serif leading-none text-white/80">“</span>
                      </div>
                      <p className="text-xs text-neutral-200 leading-relaxed">{r.quote}</p>
                    </article>
                  ))}
                </div>
              </section>
            )}

            {/* FREQUENTLY ASKED QUESTIONS (CRIMSON DIVIDER ACCORDION) */}
            <section className="max-w-5xl mx-auto px-5 py-12 space-y-6">
              <h2 className="text-xl sm:text-2xl font-extrabold text-neutral-900 text-center">
                Frequently Asked Questions
              </h2>
              <div className="border-t" style={{ borderColor: `${pal.s600}40` }}>
                {faqs.map((item, idx) => {
                  const isOpen = openFaq === idx;
                  return (
                    <div key={idx} className="border-b" style={{ borderColor: `${pal.s600}40` }}>
                      <button
                        type="button"
                        onClick={() => setOpenFaq(isOpen ? -1 : idx)}
                        className="w-full py-4 flex items-center justify-between gap-4 text-left"
                      >
                        <span className="text-xs sm:text-sm font-semibold text-neutral-900">{item.q}</span>
                        <ChevronDown
                          className={`w-4 h-4 shrink-0 transition-transform ${isOpen ? 'rotate-180' : ''}`}
                          style={{ color: pal.s600 }}
                        />
                      </button>
                      {isOpen && (
                        <p className="pb-4 text-xs sm:text-sm text-neutral-600 leading-relaxed">{item.a}</p>
                      )}
                    </div>
                  );
                })}
              </div>
            </section>
          </>
        )}

        {/* -------- SUBPAGE: ADMISSIONS -------- */}
        {activePage === 'admissions' && (
          <section className="max-w-4xl mx-auto px-5 py-12 space-y-6">
            <div className="rounded-2xl text-white p-7" style={{ backgroundColor: pal.s600 }}>
              <p className="text-xs font-bold uppercase tracking-wider text-white/80">
                Session {w.admission_session} · {w.admissions_open ? 'Admissions Open' : 'Closed'}
              </p>
              <h1 className="text-2xl sm:text-3xl font-black mt-1">Online Admission Application</h1>
              {w.classes_offered && <p className="text-xs text-white/85 mt-1">{w.classes_offered}</p>}
            </div>

            {submittedRef && (
              <div className="bg-emerald-50 border border-emerald-200 rounded-xl p-5 flex items-start gap-3">
                <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0 mt-0.5" />
                <div>
                  <p className="text-sm font-bold text-emerald-900">Application Submitted · Ref: {submittedRef}</p>
                  <p className="text-xs text-emerald-800 mt-0.5">Our admissions office will contact you shortly.</p>
                </div>
              </div>
            )}

            {w.admissions_open ? (
              <form onSubmit={handleAdmissionSubmit} className="bg-white rounded-2xl border border-neutral-200 p-6 sm:p-8 space-y-4">
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-xs font-semibold text-neutral-600 mb-1">Student Full Name *</label>
                    <input required value={admForm.student_name} onChange={(e) => setAdmForm({ ...admForm, student_name: e.target.value })} className="w-full px-3 py-2.5 text-sm border border-neutral-300 rounded-lg" />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-neutral-600 mb-1">Applying for Class *</label>
                    <select value={admForm.applying_class} onChange={(e) => setAdmForm({ ...admForm, applying_class: e.target.value })} className="w-full px-3 py-2.5 text-sm border border-neutral-300 rounded-lg bg-white">
                      {CLASSES.map((c) => <option key={c}>{c}</option>)}
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-neutral-600 mb-1">Date of Birth</label>
                    <input type="date" value={admForm.dob} onChange={(e) => setAdmForm({ ...admForm, dob: e.target.value })} className="w-full px-3 py-2.5 text-sm border border-neutral-300 rounded-lg" />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-neutral-600 mb-1">Gender</label>
                    <select value={admForm.gender} onChange={(e) => setAdmForm({ ...admForm, gender: e.target.value })} className="w-full px-3 py-2.5 text-sm border border-neutral-300 rounded-lg bg-white">
                      <option>Male</option><option>Female</option><option>Other</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-neutral-600 mb-1">Parent / Guardian Name *</label>
                    <input required value={admForm.parent_name} onChange={(e) => setAdmForm({ ...admForm, parent_name: e.target.value })} className="w-full px-3 py-2.5 text-sm border border-neutral-300 rounded-lg" />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-neutral-600 mb-1">Mobile / WhatsApp *</label>
                    <input required value={admForm.phone} onChange={(e) => setAdmForm({ ...admForm, phone: e.target.value })} className="w-full px-3 py-2.5 text-sm border border-neutral-300 rounded-lg" />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-neutral-600 mb-1">Email</label>
                    <input type="email" value={admForm.email} onChange={(e) => setAdmForm({ ...admForm, email: e.target.value })} className="w-full px-3 py-2.5 text-sm border border-neutral-300 rounded-lg" />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-neutral-600 mb-1">Previous School</label>
                    <input value={admForm.previous_school} onChange={(e) => setAdmForm({ ...admForm, previous_school: e.target.value })} className="w-full px-3 py-2.5 text-sm border border-neutral-300 rounded-lg" />
                  </div>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-neutral-600 mb-1">Address</label>
                  <input value={admForm.address} onChange={(e) => setAdmForm({ ...admForm, address: e.target.value })} className="w-full px-3 py-2.5 text-sm border border-neutral-300 rounded-lg" />
                </div>
                <button type="submit" disabled={submittingAdm} className="inline-flex items-center gap-2 px-6 py-3 rounded-lg text-white text-xs font-bold disabled:opacity-50" style={{ backgroundColor: pal.s600 }}>
                  <Send className="w-4 h-4" />
                  {submittingAdm ? 'Submitting...' : 'Submit Application'}
                </button>
              </form>
            ) : (
              <div className="rounded-2xl border border-neutral-200 p-8 text-center text-sm text-neutral-600">
                Admissions are currently closed. Please contact <strong>{w.phone}</strong>.
              </div>
            )}
          </section>
        )}

        {/* -------- SUBPAGE: ACADEMICS -------- */}
        {activePage === 'academics' && (
          <section className="max-w-6xl mx-auto px-5 py-12 space-y-6">
            <div className="rounded-2xl text-white p-7" style={{ backgroundColor: pal.s600 }}>
              <h1 className="text-2xl sm:text-3xl font-black">Curriculum &amp; Programs</h1>
              {w.classes_offered && <p className="text-xs text-white/85 mt-1">{w.classes_offered}</p>}
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
              {(w.programs || []).map((p, idx) => (
                <div key={idx} className="rounded-2xl border border-neutral-200 p-6 bg-white space-y-2">
                  <span className="text-xs font-black" style={{ color: pal.s600 }}>0{idx + 1}</span>
                  <h2 className="text-base font-bold text-neutral-900">{p.title}</h2>
                  <p className="text-xs text-neutral-600 leading-relaxed">{p.description}</p>
                </div>
              ))}
            </div>
          </section>
        )}

        {/* -------- SUBPAGE: GALLERY -------- */}
        {activePage === 'gallery' && (
          <section className="max-w-6xl mx-auto px-5 py-12 space-y-6">
            <div className="rounded-2xl text-white p-7" style={{ backgroundColor: pal.s600 }}>
              <h1 className="text-2xl sm:text-3xl font-black">Campus Life &amp; Achievers</h1>
            </div>
            {galleryCategories.length > 1 && (
              <div className="flex flex-wrap gap-2">
                {galleryCategories.map((cat) => (
                  <button
                    key={cat}
                    type="button"
                    onClick={() => setGalleryCat(cat)}
                    className="px-4 py-1.5 rounded-full text-xs font-bold border transition"
                    style={
                      galleryCat === cat
                        ? { backgroundColor: pal.s600, color: '#fff', borderColor: pal.s600 }
                        : { backgroundColor: '#fff', color: '#404040', borderColor: '#d4d4d4' }
                    }
                  >
                    {cat}
                  </button>
                ))}
              </div>
            )}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5">
              {filteredGallery.map((g, idx) => (
                <article key={idx} className="rounded-2xl border border-neutral-200 overflow-hidden bg-white flex flex-col">
                  <div className="h-48 flex items-center justify-center bg-neutral-100 overflow-hidden">
                    {g.photo_url ? (
                      <img src={resolveMediaUrl(g.photo_url)} alt={g.student_name} className="w-full h-full object-cover object-top" />
                    ) : (
                      <div className="w-16 h-16 rounded-full flex items-center justify-center text-white font-bold" style={{ backgroundColor: pal.s600 }}>
                        {initials(g.student_name)}
                      </div>
                    )}
                  </div>
                  <div className="p-5 space-y-1">
                    <span className="text-[10px] font-bold uppercase" style={{ color: pal.s600 }}>{g.category}</span>
                    <h2 className="text-sm font-bold text-neutral-900">{g.student_name}</h2>
                    {g.achievement && <p className="text-xs font-semibold text-neutral-700">{g.achievement}</p>}
                    {g.quote && <p className="text-xs text-neutral-600 italic pt-1">"{g.quote}"</p>}
                  </div>
                </article>
              ))}
            </div>
          </section>
        )}

        {/* -------- SUBPAGE: ABOUT -------- */}
        {activePage === 'about' && (
          <section className="max-w-4xl mx-auto px-5 py-12 space-y-6">
            <div className="rounded-2xl text-white p-7" style={{ backgroundColor: pal.s600 }}>
              <h1 className="text-2xl sm:text-3xl font-black">{w.about_title || `About ${w.brand_name}`}</h1>
            </div>
            <p className="text-sm text-neutral-700 leading-7">{w.about_description}</p>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 text-xs">
              <div className="p-4 rounded-xl border border-neutral-200"><span className="text-neutral-500 block">Board</span><strong className="mt-1 block">{w.board || 'CBSE'}</strong></div>
              <div className="p-4 rounded-xl border border-neutral-200"><span className="text-neutral-500 block">Affiliation No.</span><strong className="mt-1 block">{w.affiliation_no || 'Verified'}</strong></div>
              <div className="p-4 rounded-xl border border-neutral-200"><span className="text-neutral-500 block">School Code</span><strong className="mt-1 block">{w.school_code || 'Verified'}</strong></div>
            </div>
            {w.principal_message && (
              <div className="rounded-2xl p-7 bg-black text-white space-y-2">
                <p className="text-xs font-bold uppercase tracking-wider text-neutral-400">Principal's Message</p>
                <p className="text-base italic leading-relaxed">"{w.principal_message}"</p>
                {w.principal_name && <p className="text-xs font-bold pt-1">— {w.principal_name}</p>}
              </div>
            )}
          </section>
        )}

        {/* -------- SUBPAGE: CONTACT -------- */}
        {activePage === 'contact' && (
          <section className="max-w-5xl mx-auto px-5 py-12 grid grid-cols-1 lg:grid-cols-12 gap-6">
            <div className="lg:col-span-5 rounded-2xl border border-neutral-200 p-6 space-y-4">
              <h1 className="text-xl font-black text-neutral-900">Contact Campus</h1>
              <div className="space-y-3 text-xs text-neutral-600">
                {w.address && <p className="flex items-start gap-2"><MapPin className="w-4 h-4 shrink-0 mt-0.5" style={{ color: pal.s600 }} /> <span>{w.address}</span></p>}
                {w.phone && <p className="flex items-center gap-2"><Phone className="w-4 h-4 shrink-0" style={{ color: pal.s600 }} /> <span>{w.phone}</span></p>}
                {w.email && <p className="flex items-center gap-2"><Mail className="w-4 h-4 shrink-0" style={{ color: pal.s600 }} /> <span>{w.email}</span></p>}
                {w.school_hours && <p className="flex items-center gap-2"><Clock className="w-4 h-4 shrink-0" style={{ color: pal.s600 }} /> <span>{w.school_hours}</span></p>}
              </div>
            </div>
            <form onSubmit={handleContactSubmit} className="lg:col-span-7 rounded-2xl border border-neutral-200 p-6 space-y-4">
              <h2 className="text-base font-bold text-neutral-900">Send an Enquiry</h2>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <input required placeholder="Your Name *" value={contact.name} onChange={(e) => setContact({ ...contact, name: e.target.value })} className="px-3 py-2 text-sm border border-neutral-300 rounded-lg" />
                <input required placeholder="Phone Number *" value={contact.phone} onChange={(e) => setContact({ ...contact, phone: e.target.value })} className="px-3 py-2 text-sm border border-neutral-300 rounded-lg" />
              </div>
              <textarea rows={3} placeholder="Message" value={contact.message} onChange={(e) => setContact({ ...contact, message: e.target.value })} className="w-full px-3 py-2 text-sm border border-neutral-300 rounded-lg" />
              <button type="submit" disabled={sendingContact} className="px-6 py-2.5 rounded-lg text-white text-xs font-bold" style={{ backgroundColor: pal.s600 }}>
                {sendingContact ? 'Sending...' : 'Send Message'}
              </button>
            </form>
          </section>
        )}
      </main>

      {/* SLEEK JET-BLACK FOOTER (Orchids Style) */}
      <footer className="bg-black text-neutral-300">
        <div className="max-w-7xl mx-auto px-5 sm:px-8 py-12 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-8 text-xs">
          <div className="space-y-4">
            <div className="flex items-center gap-2.5">
              <div className="w-9 h-9 rounded-lg bg-white flex items-center justify-center shrink-0 overflow-hidden">
                {w.logo_url ? (
                  <img src={resolveMediaUrl(w.logo_url)} alt={w.brand_name} className="w-full h-full object-contain p-1" />
                ) : (
                  <GraduationCap className="w-5 h-5" style={{ color: pal.s600 }} />
                )}
              </div>
              <span className="font-black text-sm text-white uppercase">{w.brand_name}</span>
            </div>
            <p className="text-neutral-400 leading-relaxed">{w.tagline || w.board}</p>
            <div className="space-y-1.5 text-neutral-300">
              {w.phone && <p className="flex items-center gap-2"><Phone className="w-3.5 h-3.5" /> {w.phone}</p>}
              {w.email && <p className="flex items-center gap-2"><Mail className="w-3.5 h-3.5" /> {w.email}</p>}
            </div>
            <div className="bg-white rounded-xl p-3.5 text-center inline-flex flex-col items-center gap-1 shadow">
              <Award className="w-5 h-5 text-neutral-900" />
              <span className="font-black text-xs leading-tight uppercase" style={{ color: pal.s600 }}>
                Award Winning School
              </span>
            </div>
          </div>

          <div className="space-y-2.5">
            <h3 className="font-bold text-white text-sm">Quick Links</h3>
            <ul className="space-y-2 text-neutral-400">
              <li><Link to={`/school/${slug}${qs}`} className="hover:text-white">Home</Link></li>
              <li><Link to={`/school/${slug}/admissions${qs}`} className="hover:text-white">Admission Procedure</Link></li>
              <li><Link to={`/school/${slug}/academics${qs}`} className="hover:text-white">Curriculum</Link></li>
              <li><Link to={`/school/${slug}/gallery${qs}`} className="hover:text-white">Campus Life</Link></li>
              <li><Link to={`/school/${slug}/about${qs}`} className="hover:text-white">About Us</Link></li>
              <li><Link to={`/school/${slug}/contact${qs}`} className="hover:text-white">Contact Us</Link></li>
              {!isSample && (
                <li><Link to="/login" className="hover:text-white">Parent &amp; Staff Portal</Link></li>
              )}
            </ul>
          </div>

          <div className="space-y-2.5">
            <h3 className="font-bold text-white text-sm">Academic Wings</h3>
            <ul className="space-y-2 text-neutral-400">
              {(w.programs || []).slice(0, 6).map((p, i) => (
                <li key={i}>
                  <Link to={`/school/${slug}/academics${qs}`} className="hover:text-white">
                    {p.title}
                  </Link>
                </li>
              ))}
            </ul>
          </div>

          <div className="space-y-3">
            <h3 className="font-bold text-white text-sm">Campus Office</h3>
            {w.address && <p className="text-neutral-400 leading-relaxed">{w.address}</p>}
            {w.school_hours && <p className="text-neutral-400">{w.school_hours}</p>}
            {notices.length > 0 && (
              <div className="pt-2 space-y-1">
                <p className="font-bold text-white">Latest Notice</p>
                <p className="text-neutral-400">{notices[0].title}</p>
              </div>
            )}
          </div>
        </div>

        <div className="border-t border-white/15">
          <div className="max-w-7xl mx-auto px-5 sm:px-8 py-4 flex flex-wrap items-center justify-between gap-3 text-[11px] text-neutral-400">
            <span>© {new Date().getFullYear()} {w.brand_name}. All rights reserved.</span>
            <span>{w.board || 'Official School Portal'}</span>
          </div>
        </div>
      </footer>
    </div>
  );
}
