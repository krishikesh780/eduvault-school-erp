import GalleryShowcase from '../GalleryShowcase';
import { onMediaError } from '../../lib/mediaFallback';
import { getThemeControls, plainGallery, sectionOn, sectionTitle, themeNav, txt, visibleGallery } from '../../lib/themeControls';
import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import {
  ArrowRight,
  ArrowUp,
  Award,
  BookOpen,
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Clock,
  GraduationCap,
  Mail,
  MapPin,
  Menu,
  MessageCircle,
  Minus,
  Phone,
  Play,
  Send,
  ShieldCheck,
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

export default function GoenkaThemeView({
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
  admInquiry,
  setAdmInquiry,
  handleAdmissionInquirySubmit,
  sendingAdmInquiry,
  mapUrl,
}) {
  const [mobileMenu, setMobileMenu] = useState(false);
  const imgs = getThemeImages(w);
  const HERO_SLIDES = [imgs.hero_campus, imgs.classroom, imgs.admissions];
  const SIP_PHOTOS = [imgs.classroom, imgs.admissions, imgs.stats_banner, imgs.enquiry_banner];
  const [heroIdx, setHeroIdx] = useState(0);
  const [openCircular, setOpenCircular] = useState(0);
  const [openFaqLeft, setOpenFaqLeft] = useState(0);
  const [openFaqRight, setOpenFaqRight] = useState(0);
  const [galleryCat, setGalleryCat] = useState('All');

  // Hero enquiry card (Name + Phone + Inquiry) — same lead flow as every theme.
  const [sendingEnq, setSendingEnq] = useState(false);
  const [enqDone, setEnqDone] = useState(false);

  async function submitHeroEnquiry(e) {
    e.preventDefault();
    if (isSample) {
      toast.info('This is a sample preview — demo enquiries are disabled.');
      return;
    }
    if (!admInquiry?.name?.trim() || !admInquiry?.phone?.trim()) {
      toast.error('Please add your name and phone number.');
      return;
    }
    setSendingEnq(true);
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
      if (!res.ok) throw new Error(json.detail || 'Submission failed');
      toast.success(json.message);
      setAdmInquiry({ name: '', phone: '', message: '' });
      setEnqDone(true);
    } catch (err) {
      toast.error(err.message);
    } finally {
      setSendingEnq(false);
    }
  }

  const navLinks = [
    { id: 'home', label: 'HOME', to: `/school/${slug}${qs}` },
    { id: 'about', label: 'ABOUT US', to: `/school/${slug}/about${qs}` },
    { id: 'academics', label: 'ACADEMIC', to: `/school/${slug}/academics${qs}` },
    { id: 'admissions', label: 'ADMISSION', to: `/school/${slug}/admissions${qs}` },
    { id: 'gallery', label: 'GALLERY', to: `/school/${slug}/gallery${qs}` },
    { id: 'contact', label: 'CONTACT US', to: `/school/${slug}/contact${qs}` },
  ];

  // Super Admin → Client Control → Content
  const controls = getThemeControls(w);
  const nav = themeNav(controls, navLinks, Object.fromEntries(navLinks.map((l) => [l.id, l.to])));
  const isPlainGallery = plainGallery(controls);

  const photoCards = (Array.isArray(w.photos) ? w.photos : []).map((p, i) => ({
    student_name: p.caption || `School Photo ${i + 1}`,
    class_or_batch: '',
    achievement: '',
    category: 'Campus Life',
    quote: '',
    photo_url: p.url,
  }));
  const achieverItems = visibleGallery(controls, Array.isArray(w.gallery) ? w.gallery : []);
  const galleryItems = [...photoCards, ...achieverItems];
  const galleryCategories = ['All', ...Array.from(new Set(achieverItems.map((g) => g.category).filter(Boolean)))];
  const filteredGallery = galleryCat === 'All' ? achieverItems : achieverItems.filter((g) => g.category === galleryCat);

  const topAchiever = galleryItems[0] || null;
  const achieverHighlights = galleryItems.slice(0, 4);
  const parentReviews = galleryItems.filter((g) => g.quote).slice(0, 2);

  const whyPoints = [
    {
      icon: GraduationCap,
      title: (w.programs?.[4]?.title) || 'Smart Classrooms',
      desc: (w.programs?.[4]?.description) || 'Interactive digital classrooms with modern learning labs.',
    },
    {
      icon: ShieldCheck,
      title: (w.programs?.[3]?.title) || 'Academic Excellence',
      desc: (w.programs?.[3]?.description) || 'Structured mentoring across Science, Commerce & Humanities.',
    },
    {
      icon: BookOpen,
      title: (w.programs?.[5]?.title) || 'Library & Holistic Campus',
      desc: (w.programs?.[5]?.description) || 'Well-stocked library, sports courts, music, and safe GPS transport.',
    },
  ];

  const faqsLeft = [
    {
      q: `What curriculum does ${w.brand_name} follow?`,
      a: `${w.brand_name} follows the ${w.board || txt(controls, 'board_label_fallback', 'CBSE')} curriculum for ${w.classes_offered || 'Nursery to Class XII'}, blending strong academics with co-curricular growth.`,
    },
    {
      q: `Does ${w.brand_name} offer transport facilities?`,
      a: w.transport_available
        ? (w.transport_note || 'Yes, GPS-enabled school buses cover all major city routes.')
        : 'Please check with the campus office for available commute options.',
    },
    {
      q: `What extracurricular activities are offered?`,
      a: 'Students participate in STEM robotics, athletics, basketball, debate, music, visual arts, and Olympiads.',
    },
  ];

  const faqsRight = [
    {
      q: `How does ${w.brand_name} ensure student safety on campus?`,
      a: 'Our campus maintains 24/7 CCTV surveillance, trained security staff, verified visitor entry, and supervised transport.',
    },
    {
      q: `What makes ${w.brand_name} stand out?`,
      a: `${w.years_excellence || 'Years of proven excellence'}, experienced faculty, smart classrooms, and personalized mentorship.`,
    },
    {
      q: `How can parents apply for admission?`,
      a: `Fill the online enquiry form on this website for Session ${w.admission_session || '2026–27'} to schedule a campus tour.`,
    },
  ];

  const initials = (name) =>
    (name || 'S')
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((p) => p[0].toUpperCase())
      .join('');

  const shortBrand = (w.brand_name || 'SCHOOL').split(' ').slice(0, 2).join(' ').toUpperCase();

  return (
    <div className="min-h-screen flex flex-col bg-white text-neutral-800 relative">
      {/* 1. Deep Prussian Navy Top Info Bar */}
      {sectionOn(controls, 'header_bar') && (
      <div style={{ backgroundColor: pal.s600 }} className="text-white text-[11px] py-2">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-4">
            {w.email && (
              <a href={`mailto:${w.email}`} className="inline-flex items-center gap-1.5 hover:underline">
                <Mail className="w-3.5 h-3.5" />
                {w.email}
              </a>
            )}
            {w.phone && (
              <a href={`tel:${w.phone}`} className="inline-flex items-center gap-1.5 hover:underline">
                <Phone className="w-3.5 h-3.5" />
                {w.phone}
              </a>
            )}
          </div>
          <div className="flex items-center gap-4">
            {!isSample && (
              <Link to="/login" className="font-bold text-white/95 hover:underline">
                ERP Login
              </Link>
            )}
            {waHref && (
              <a href={waHref} target="_blank" rel="noreferrer" className="hover:opacity-80" aria-label="WhatsApp">
                <MessageCircle className="w-3.5 h-3.5" />
              </a>
            )}
          </div>
        </div>
      </div>
      )}

      {/* 2. White Sticky Navbar with Signature Navy Crest Block */}
      <header className="sticky top-0 z-40 bg-white border-b border-neutral-200 shadow-sm">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 py-2.5 flex items-center justify-between gap-4">
          <Link to={`/school/${slug}${qs}`} className="shrink-0">
            {w.logo_url ? (
              <div className="flex items-center gap-2.5">
                <img src={resolveMediaUrl(w.logo_url)} alt={w.brand_name} className="h-12 w-auto object-contain" />
                <span className="font-extrabold text-xs uppercase text-[#0b3c63] max-w-[180px] leading-tight hidden sm:block">
                  {w.brand_name}
                </span>
              </div>
            ) : (
              <div
                className="px-3.5 py-2 text-white leading-tight shadow-sm"
                style={{ backgroundColor: pal.s600 }}
              >
                <span className="block font-black text-xs sm:text-sm uppercase tracking-wide max-w-[200px] truncate">
                  {w.brand_name}
                </span>
                <span className="block text-[9px] uppercase tracking-widest text-white/80 mt-0.5">
                  {w.city || w.board || 'Campus Portal'}
                </span>
              </div>
            )}
          </Link>

          <nav className="hidden lg:flex items-center gap-5">
            {nav.map((l) => {
              const active = activePage === l.id;
              return (
                <Link
                  key={l.id}
                  to={l.to}
                  className="text-[11px] font-bold uppercase tracking-wider whitespace-nowrap transition"
                  style={active ? { color: '#b91c1c' } : { color: pal.s600 }}
                >
                  {l.label}
                </Link>
              );
            })}
            {!isSample && (
              <Link
                to="/login"
                className="text-[11px] font-bold uppercase tracking-wider whitespace-nowrap text-[#b91c1c] hover:underline"
              >
                ERP
              </Link>
            )}
          </nav>

          <button
            type="button"
            onClick={() => setMobileMenu(true)}
            className="lg:hidden p-2 border border-neutral-200 text-[#0b3c63]"
            aria-label="Open menu"
          >
            <Menu className="w-5 h-5" />
          </button>
        </div>
      </header>

      {/* Mobile Drawer */}
      {mobileMenu && (
        <div className="fixed inset-0 z-50 lg:hidden bg-black/50 flex justify-end">
          <div className="w-72 bg-white h-full p-5 flex flex-col justify-between shadow-2xl">
            <div className="space-y-4">
              <div className="flex items-center justify-between pb-3 border-b border-neutral-100">
                <span className="font-bold text-xs uppercase text-[#0b3c63] truncate">{w.brand_name}</span>
                <button type="button" onClick={() => setMobileMenu(false)} className="p-1 text-neutral-500">
                  <X className="w-5 h-5" />
                </button>
              </div>
              <div className="flex flex-col space-y-1">
                {nav.map((l) => (
                  <Link key={l.id} to={l.to} onClick={() => setMobileMenu(false)} className="px-3 py-2 text-xs font-bold uppercase text-neutral-700">
                    {l.label}
                  </Link>
                ))}
                {!isSample && (
                  <Link to="/login" onClick={() => setMobileMenu(false)} className="px-3 py-2 text-xs font-bold uppercase text-[#b91c1c]">
                    ERP Login
                  </Link>
                )}
              </div>
            </div>
            <Link
              to={`/school/${slug}/admissions${qs}`}
              onClick={() => setMobileMenu(false)}
              className="w-full py-2.5 text-center text-white text-xs font-bold uppercase"
              style={{ backgroundColor: pal.s600 }}
            >
              Enquire Now
            </Link>
          </div>
        </div>
      )}

      {/* ================= PAGE BODY ================= */}
      <main className="flex-1">
        {activePage === 'home' && (
          <>
            {/* 1. HERO CAMPUS SLIDER + FLOATING "ENQUIRY NOW" CARD (Screenshot 1) */}
            {sectionOn(controls, 'hero') && (
            <section className="relative w-full min-h-[470px] lg:min-h-[520px] bg-neutral-900 overflow-hidden flex items-center">
              <img
                src={HERO_SLIDES[heroIdx % HERO_SLIDES.length]}
                alt={w.brand_name}
                className="absolute inset-0 w-full h-full object-cover"
              />
              <div className="absolute inset-0 bg-gradient-to-r from-black/70 via-black/45 to-black/35" />

              <button
                type="button"
                aria-label="Previous slide"
                onClick={() => setHeroIdx((i) => (i - 1 + HERO_SLIDES.length) % HERO_SLIDES.length)}
                className="hidden sm:flex absolute left-4 top-1/2 -translate-y-1/2 z-20 w-9 h-9 rounded-full border border-white/60 text-white items-center justify-center hover:bg-white/15"
              >
                <ChevronLeft className="w-5 h-5" />
              </button>
              <button
                type="button"
                aria-label="Next slide"
                onClick={() => setHeroIdx((i) => (i + 1) % HERO_SLIDES.length)}
                className="hidden sm:flex absolute right-4 top-1/2 -translate-y-1/2 z-20 w-9 h-9 rounded-full border border-white/60 text-white items-center justify-center hover:bg-white/15"
              >
                <ChevronRight className="w-5 h-5" />
              </button>

              <div className="relative z-10 max-w-7xl mx-auto w-full px-5 sm:px-14 py-10 grid grid-cols-1 lg:grid-cols-12 gap-8 items-center">
                <div className="lg:col-span-7 text-white space-y-3">
                  <p className="text-xl sm:text-3xl font-extrabold uppercase tracking-tight">{txt(controls, 'welcome_kicker', 'WELCOME TO')}</p>
                  <h1 className="text-3xl sm:text-5xl font-black uppercase leading-tight tracking-tight text-[#ef4444] drop-shadow">
                    {w.brand_name}
                  </h1>
                  {w.city && (
                    <p className="text-xl sm:text-3xl font-black uppercase tracking-tight text-white">
                      {w.city}
                    </p>
                  )}
                  <p className="text-xs sm:text-sm text-white/90 max-w-xl leading-relaxed pt-1">
                    {w.hero_subtitle || w.tagline}
                  </p>
                </div>

                {/* Right Floating White "Enquiry Now" Card with Navy Header */}
                <div className="lg:col-span-5">
                  <div className="bg-white shadow-2xl overflow-hidden max-w-md ml-auto">
                    <div className="py-3 px-5 text-center text-white font-bold text-sm" style={{ backgroundColor: pal.s600 }}>
                      {txt(controls, 'enquiry_form_title', 'Enquiry Now')}
                    </div>
                    <div className="p-5">
                      {enqDone ? (
                        <div className="bg-emerald-50 border border-emerald-200 p-4 space-y-1.5 text-center">
                          <CheckCircle2 className="w-6 h-6 text-emerald-600 mx-auto" />
                          <p className="text-xs font-bold text-emerald-900">{txt(controls, 'adm_success_title', 'Enquiry Submitted')}</p>
                          <button type="button" onClick={() => setEnqDone(false)} className="text-[11px] font-bold underline text-[#0b3c63]">
                            {txt(controls, 'btn_submit_another', 'New Enquiry')}
                          </button>
                        </div>
                      ) : (
                        <form onSubmit={submitHeroEnquiry} className="space-y-3">
                          <input
                            required
                            placeholder={txt(controls, 'form_name', 'Your Name *')}
                            value={admInquiry?.name || ''}
                            onChange={(e) => setAdmInquiry?.({ ...admInquiry, name: e.target.value })}
                            className="w-full px-3 py-2 text-xs border border-neutral-200 focus:outline-none focus:border-[#0b3c63]"
                          />
                          <input
                            required
                            type="tel"
                            placeholder={txt(controls, 'form_phone', 'Phone / Mobile Number *')}
                            value={admInquiry?.phone || ''}
                            onChange={(e) => setAdmInquiry?.({ ...admInquiry, phone: e.target.value })}
                            className="w-full px-3 py-2 text-xs border border-neutral-200 focus:outline-none focus:border-[#0b3c63]"
                          />
                          <textarea
                            rows={3}
                            placeholder={txt(controls, 'form_inquiry_placeholder', 'Your inquiry — class, session, fees…')}
                            value={admInquiry?.message || ''}
                            onChange={(e) => setAdmInquiry?.({ ...admInquiry, message: e.target.value })}
                            className="w-full px-3 py-2 text-xs border border-neutral-200 focus:outline-none focus:border-[#0b3c63]"
                          />
                          <button
                            type="submit"
                            disabled={sendingEnq}
                            className="w-full py-2.5 text-white text-xs font-bold uppercase tracking-wider disabled:opacity-50"
                            style={{ backgroundColor: pal.s600 }}
                          >
                            {sendingEnq ? txt(controls, 'btn_sending', 'Submitting...') : txt(controls, 'btn_submit_inquiry', 'Submit Inquiry')}
                          </button>
                        </form>
                      )}
                    </div>
                  </div>
                </div>
              </div>
            </section>
            )}

            {/* 2. PRINCIPAL MESSAGE + VISION & MISSION STACK + SESSION TOPPER (Screenshot 2) */}
            {sectionOn(controls, 'principal_message') && (
            <section className="max-w-7xl mx-auto px-5 py-14 grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
              {/* Left: Principal's Message */}
              <div className="lg:col-span-4 border border-neutral-200 p-6 flex flex-col justify-between bg-white">
                <div className="space-y-3">
                  <span className="text-5xl font-serif leading-none text-[#7f1d1d] block">“</span>
                  <p className="text-xs italic text-neutral-600 leading-relaxed">
                    {w.principal_message || 'Fostering and celebrating our students’ talents and achievements is at the core of everything we do.'}
                  </p>
                  <h2 className="text-lg font-extrabold leading-snug pt-1" style={{ color: pal.s600 }}>
                    Designing the Future with Unwavering Grit
                  </h2>
                  <div className="w-10 h-0.5 bg-[#b91c1c]" />
                  <div>
                    <p className="text-xs font-extrabold uppercase text-[#b91c1c]">
                      {w.principal_name || 'Principal'}
                    </p>
                    <p className="text-[11px] font-semibold text-[#b91c1c]">{txt(controls, 'principal_label', 'Principal')}</p>
                  </div>
                </div>
                <Link
                  to={`/school/${slug}/about${qs}`}
                  className="mt-5 inline-flex items-center justify-center w-10 h-8 bg-neutral-200/80 hover:bg-neutral-300 text-neutral-800 transition"
                  aria-label="Read Principal Message"
                >
                  <ArrowRight className="w-4 h-4" />
                </Link>
              </div>

              {/* Center: Stacked Navy Vision & Mission Cards */}
              <div className="lg:col-span-5 flex flex-col gap-5">
                <div className="flex-1 rounded-md p-6 text-white flex flex-col justify-between" style={{ backgroundColor: pal.s600 }}>
                  <div className="space-y-2.5">
                    <h2 className="text-2xl font-extrabold">{txt(controls, 'vision_title', 'Vision')}</h2>
                    <p className="text-xs text-white/85 leading-relaxed">
                      In our vision for the school, each and every student develops curiosity, character, and moulds their ambitions toward excellence.
                    </p>
                  </div>
                  <Link
                    to={`/school/${slug}/about${qs}`}
                    className="self-end mt-4 w-9 h-8 bg-white/10 hover:bg-white/20 flex items-center justify-center text-white"
                  >
                    <ArrowRight className="w-4 h-4" />
                  </Link>
                </div>

                <div className="flex-1 rounded-md p-6 text-white flex flex-col justify-between" style={{ backgroundColor: pal.s600 }}>
                  <div className="space-y-2.5">
                    <h2 className="text-2xl font-extrabold">{txt(controls, 'mission_title', 'Mission')}</h2>
                    <p className="text-xs text-white/85 leading-relaxed">
                      Our school motto <strong className="text-white uppercase">HIGHER STRONGER BRIGHTER</strong> inspires a lifelong quest for knowledge, discipline, and global readiness.
                    </p>
                  </div>
                  <Link
                    to={`/school/${slug}/academics${qs}`}
                    className="self-start mt-4 w-9 h-8 bg-white/10 hover:bg-white/20 flex items-center justify-center text-white"
                  >
                    <ArrowRight className="w-4 h-4" />
                  </Link>
                </div>
              </div>

              {/* Right: Session Topper / Achiever Card */}
              <div className="lg:col-span-3 border border-neutral-200 bg-white flex flex-col overflow-hidden">
                <div className="py-5 px-4 text-center text-white font-extrabold uppercase tracking-wide text-sm" style={{ backgroundColor: pal.s600 }}>
                  SESSION
                  <br />
                  {w.admission_session || '2026–27'}
                </div>
                <div className="p-5 flex-1 flex flex-col items-center justify-center text-center space-y-2.5">
                  <span className="text-[11px] font-bold uppercase tracking-wider text-[#b91c1c]">
                    Board Results Highlight
                  </span>
                  <div className="w-20 h-20 rounded-full border-4 border-[#facc15] flex items-center justify-center font-black text-xl text-white" style={{ backgroundColor: pal.s600 }}>
                    {topAchiever ? initials(topAchiever.student_name) : '100%'}
                  </div>
                  <p className="text-xs font-extrabold uppercase text-neutral-900">
                    {topAchiever?.student_name || 'Board Toppers'}
                  </p>
                  <p className="text-[11px] font-bold px-2.5 py-1 bg-[#b91c1c] text-white">
                    {topAchiever?.achievement || '100% Board Result'}
                  </p>
                </div>
              </div>
            </section>
            )}

            {/* 3. ABOUT US SPLIT SECTION WITH GEOMETRIC ACCENT (Screenshot 3) */}
            {sectionOn(controls, 'intro_block') && (
            <section className="max-w-7xl mx-auto px-5 py-12 grid grid-cols-1 lg:grid-cols-12 gap-10 items-center">
              <div className="lg:col-span-6 space-y-4">
                <h2 className="text-3xl font-extrabold" style={{ color: pal.s600 }}>{txt(controls, 'about_heading', 'About Us')}</h2>
                <p className="text-xs sm:text-sm text-neutral-600 leading-7">
                  {w.about_description}
                </p>
                <div className="pt-2">
                  <Link
                    to={`/school/${slug}/about${qs}`}
                    className="inline-block px-6 py-2.5 rounded text-white text-xs font-bold hover:opacity-90"
                    style={{ backgroundColor: pal.s600 }}
                  >
                    Explore More
                  </Link>
                </div>
              </div>
              <div className="lg:col-span-6 relative">
                <div className="hidden sm:block absolute -left-5 -top-4 w-12 h-12 rounded-full bg-neutral-700 z-10" />
                <div className="hidden sm:block absolute -left-4 bottom-6 w-0 h-0 border-t-[28px] border-t-transparent border-b-[28px] border-b-transparent border-l-[42px] border-l-[#7f1d1d] z-10" />
                <div className="rounded-lg overflow-hidden shadow-lg border border-neutral-200 relative z-0">
                  <img src={imgs.hero_campus} onError={onMediaError('hero_campus')} alt="Campus" className="w-full h-72 object-cover" />
                </div>
              </div>
            </section>
            )}

            {/* 4. SPLIT DARK BLUE "WHY [SCHOOL]" BANNER (Screenshot 4) */}
            <section className="grid grid-cols-1 lg:grid-cols-12 overflow-hidden">
              <div className="lg:col-span-6 relative min-h-[280px] sm:min-h-[360px] bg-neutral-900 flex items-center justify-center">
                <img src={imgs.stats_banner} onError={onMediaError('stats_banner')} alt="Campus Tour" className="absolute inset-0 w-full h-full object-cover opacity-55" />
                <Link
                  to={`/school/${slug}/gallery${qs}`}
                  aria-label="Explore Campus"
                  className="relative z-10 w-16 h-16 rounded-full bg-[#dc2626] hover:bg-[#b91c1c] text-white flex items-center justify-center shadow-2xl ring-8 ring-white/20 transition"
                >
                  <Play className="w-6 h-6 fill-white ml-0.5" />
                </Link>
              </div>
              <div className="lg:col-span-6 text-white px-6 sm:px-12 py-12 space-y-6" style={{ backgroundColor: pal.s600 }}>
                <h2 className="text-2xl sm:text-3xl font-extrabold">Why {shortBrand}</h2>
                <div className="space-y-5">
                  {whyPoints.map(({ icon: Icon, title, desc }) => (
                    <div key={title} className="flex items-start gap-4">
                      <div className="w-11 h-11 rounded-lg border border-white/25 flex items-center justify-center shrink-0">
                        <Icon className="w-5 h-5 text-white" />
                      </div>
                      <div>
                        <h3 className="text-sm font-bold text-white">{title}</h3>
                        <p className="text-xs text-white/80 mt-1 leading-relaxed">{desc}</p>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </section>

            {/* 5. SCHOOL CIRCULARS ACCORDION (Screenshot 5) */}
            {sectionOn(controls, 'notices') && notices.length > 0 && (
              <section className="max-w-5xl mx-auto px-5 py-14 space-y-6">
                <h2 className="text-2xl sm:text-3xl font-black uppercase text-center tracking-tight">
                  <span className="text-[#b91c1c] border-b-2 border-[#b91c1c] pb-0.5">{shortBrand}</span>{' '}
                  <span style={{ color: pal.s600 }}>- {txt(controls, 'circular_label', 'CIRCULAR')}</span>
                </h2>
                <div className="border border-neutral-200 divide-y divide-neutral-200 bg-white">
                  {notices.map((n, idx) => {
                    const isOpen = openCircular === idx;
                    return (
                      <div key={n.id}>
                        <button
                          type="button"
                          onClick={() => setOpenCircular(isOpen ? -1 : idx)}
                          className="w-full px-5 py-3.5 bg-neutral-50 hover:bg-neutral-100/70 flex items-center gap-3 text-left transition"
                        >
                          {isOpen ? (
                            <Minus className="w-4 h-4 shrink-0" style={{ color: pal.s600 }} />
                          ) : (
                            <ChevronDown className="w-4 h-4 shrink-0 text-neutral-500" />
                          )}
                          <span className="text-xs sm:text-sm font-semibold" style={{ color: isOpen ? pal.s600 : '#404040' }}>
                            {n.title}
                          </span>
                        </button>
                        {isOpen && n.body && (
                          <div className="px-8 py-4 text-xs text-[#991b1b] bg-white">
                            • {n.body}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              </section>
            )}

            {/* 6. SCHOOL INTEGRATED PROGRAMME & ACHIEVERS (Screenshots 6 & 7) */}
            {sectionOn(controls, 'academics') && (
            <section className="max-w-6xl mx-auto px-5 pb-14 space-y-12">
              <div className="text-center space-y-2">
                <h2 className="text-xl sm:text-2xl font-extrabold uppercase text-neutral-900">
                  {txt(controls, 'sip_title', 'SCHOOL INTEGRATED PROGRAMME (SIP)')}
                </h2>
                <p className="text-xs sm:text-sm font-bold" style={{ color: pal.s600 }}>
                  {txt(controls, 'sip_sub', 'IIT-JEE | NEET | CUET | OLYMPIADS | BOARDS')} · {w.classes_offered}
                </p>
                <div className="pt-4 grid grid-cols-2 md:grid-cols-4 gap-3">
                  {SIP_PHOTOS.map((src, i) => (
                    <div key={i} className="aspect-[4/3] overflow-hidden border border-neutral-200 bg-neutral-100">
                      <img src={src} alt="Integrated Programme" className="w-full h-full object-cover" />
                    </div>
                  ))}
                </div>
              </div>

              {achieverHighlights.length > 0 && (
                <div className="space-y-4">
                  <div className="text-center">
                    <h2 className="text-lg sm:text-xl font-extrabold" style={{ color: pal.s600 }}>
                      {txt(controls, 'achievers_title', 'Achievement Highlights & Student Achievers')}
                    </h2>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                    {achieverHighlights.map((a, idx) => (
                      <div key={idx} className="border-2 border-[#d4af37]/70 bg-white p-4 text-center space-y-2 shadow-sm">
                        <div className="py-1.5 px-2 text-white text-[10px] font-bold uppercase" style={{ backgroundColor: pal.s600 }}>
                          {a.category || 'Achiever'}
                        </div>
                        <div className="w-16 h-16 mx-auto rounded-full border-2 border-[#d4af37] flex items-center justify-center font-extrabold text-sm text-white" style={{ backgroundColor: pal.s600 }}>
                          {initials(a.student_name)}
                        </div>
                        <h3 className="text-xs font-extrabold text-neutral-900">{a.student_name}</h3>
                        <p className="text-[11px] font-bold text-[#b91c1c]">{a.achievement}</p>
                        <p className="text-[10px] text-neutral-500">{a.class_or_batch}</p>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </section>
            )}

            {/* 7. DARK NAVY "WHAT PARENTS SAY" OVERLAY BANNER (Screenshot 8) */}
            {sectionOn(controls, 'reviews') && parentReviews.length > 0 && (
              <section className="relative text-white py-14 px-5 overflow-hidden" style={{ backgroundColor: pal.s600 }}>
                <img src={imgs.enquiry_banner} onError={onMediaError('enquiry_banner')} alt="" className="absolute inset-0 w-full h-full object-cover opacity-15" />
                <div className="relative z-10 max-w-6xl mx-auto space-y-8">
                  <div className="space-y-1.5">
                    <p className="text-xs font-bold uppercase tracking-wider text-white/80">{txt(controls, 'reviews_kicker', 'Feedback')}</p>
                    <div className="w-8 h-0.5 bg-[#dc2626]" />
                    <h2 className="text-2xl sm:text-3xl font-extrabold">{sectionTitle(controls, 'reviews_title', txt(controls, 'reviews_heading', 'What Parents Say'))}</h2>
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-2 gap-8">
                    {parentReviews.map((r, idx) => (
                      <div key={idx} className="flex items-start gap-5">
                        <div className="relative shrink-0">
                          <div className="w-16 h-16 rounded-md bg-white text-[#0b3c63] flex items-center justify-center font-extrabold text-base shadow">
                            {initials(r.student_name)}
                          </div>
                          <span className="absolute -top-2 -right-2 w-7 h-7 rounded-full bg-[#b91c1c] text-white flex items-center justify-center font-serif text-lg leading-none">
                            ”
                          </span>
                        </div>
                        <div className="space-y-2">
                          <p className="text-xs text-white/90 leading-relaxed">{r.quote}</p>
                          <div>
                            <p className="text-xs font-extrabold text-white">{r.student_name}</p>
                            <p className="text-[11px] text-white/70">{r.class_or_batch}</p>
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              </section>
            )}

            {/* 8. 2-COLUMN BOXED FAQ ACCORDION (Screenshot 9) */}
            {sectionOn(controls, 'faq') && (
            <section className="max-w-6xl mx-auto px-5 py-14 space-y-6">
              <h2 className="text-2xl font-extrabold text-neutral-900">{txt(controls, 'faq_title', 'Frequently asked questions (FAQ)')}</h2>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-6 items-start">
                {[
                  { items: faqsLeft, open: openFaqLeft, setOpen: setOpenFaqLeft },
                  { items: faqsRight, open: openFaqRight, setOpen: setOpenFaqRight },
                ].map((col, colIdx) => (
                  <div key={colIdx} className="border border-neutral-200 divide-y divide-neutral-200 bg-white">
                    {col.items.map((item, idx) => {
                      const isOpen = col.open === idx;
                      return (
                        <div key={idx}>
                          <button
                            type="button"
                            onClick={() => col.setOpen(isOpen ? -1 : idx)}
                            className="w-full px-4 py-3.5 bg-neutral-50/70 flex items-start gap-2.5 text-left"
                          >
                            {isOpen ? (
                              <Minus className="w-4 h-4 text-[#b91c1c] shrink-0 mt-0.5" />
                            ) : (
                              <ChevronDown className="w-4 h-4 text-neutral-600 shrink-0 mt-0.5" />
                            )}
                            <span className={`text-xs font-semibold ${isOpen ? 'text-[#b91c1c]' : 'text-neutral-800'}`}>
                              {item.q}
                            </span>
                          </button>
                          {isOpen && (
                            <p className="px-5 py-4 text-xs text-neutral-600 leading-relaxed bg-white">
                              {item.a}
                            </p>
                          )}
                        </div>
                      );
                    })}
                  </div>
                ))}
              </div>
            </section>
            )}
          </>
        )}

        {/* -------- SUBPAGE: ADMISSIONS -------- */}
        {activePage === 'admissions' && (
          <section className="max-w-4xl mx-auto px-5 py-12 space-y-6">
            <div className="p-7 text-white" style={{ backgroundColor: pal.s600 }}>
              <p className="text-xs font-bold uppercase text-[#facc15]">Session {w.admission_session}</p>
              <h1 className="text-2xl sm:text-3xl font-extrabold mt-1">{txt(controls, 'admissions_page_title', 'Online Admission Form')}</h1>
              {w.classes_offered && <p className="text-xs text-white/80 mt-1">{w.classes_offered}</p>}
            </div>

            {w.admissions_open && sectionOn(controls, 'admission_form') ? (
              <form onSubmit={handleAdmissionInquirySubmit} className="bg-white border border-neutral-200 p-6 sm:p-8 space-y-4">
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-xs font-semibold text-neutral-600 mb-1">{txt(controls, 'form_name', 'Your Name *')}</label>
                    <input
                      required
                      value={admInquiry.name}
                      onChange={(e) => setAdmInquiry({ ...admInquiry, name: e.target.value })}
                      className="w-full px-3 py-2.5 text-sm border border-neutral-300"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-neutral-600 mb-1">{txt(controls, 'form_phone', 'Phone / Mobile Number *')}</label>
                    <input
                      required
                      type="tel"
                      value={admInquiry.phone}
                      onChange={(e) => setAdmInquiry({ ...admInquiry, phone: e.target.value })}
                      className="w-full px-3 py-2.5 text-sm border border-neutral-300"
                    />
                  </div>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-neutral-600 mb-1">{txt(controls, 'form_inquiry', 'Your Inquiry')}</label>
                  <textarea
                    rows={4}
                    value={admInquiry.message}
                    onChange={(e) => setAdmInquiry({ ...admInquiry, message: e.target.value })}
                    placeholder={txt(controls, 'form_inquiry_placeholder', 'Class, session, fee structure or anything you want to ask…')}
                    className="w-full px-3 py-2.5 text-sm border border-neutral-300"
                  />
                </div>
                <button
                  type="submit"
                  disabled={sendingAdmInquiry}
                  className="inline-flex items-center gap-2 px-6 py-3 text-white text-xs font-bold uppercase disabled:opacity-50"
                  style={{ backgroundColor: pal.s600 }}
                >
                  <Send className="w-4 h-4" />
                  {sendingAdmInquiry ? txt(controls, 'btn_sending', 'Submitting...') : txt(controls, 'btn_submit_inquiry', 'Submit Inquiry')}
                </button>
              </form>
            ) : (
              <div className="border border-neutral-200 p-8 text-center text-sm text-neutral-600">
                {txt(controls, 'adm_closed_note', 'Admissions are currently closed.')} {w.phone && <strong>{w.phone}</strong>}
              </div>
            )}
          </section>
        )}

        {/* -------- SUBPAGE: ACADEMICS -------- */}
        {activePage === 'academics' && (
          <section className="max-w-6xl mx-auto px-5 py-12 space-y-6">
            <div className="p-7 text-white" style={{ backgroundColor: pal.s600 }}>
              <h1 className="text-2xl sm:text-3xl font-extrabold">{txt(controls, 'academics_facilities_title', 'Academics & Facilities')}</h1>
              {w.classes_offered && <p className="text-xs text-white/80 mt-1">{w.classes_offered}</p>}
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
              {(w.programs || []).map((p, idx) => (
                <div key={idx} className="border border-neutral-200 p-6 bg-white space-y-2">
                  <span className="text-xs font-extrabold text-[#b91c1c]">0{idx + 1}</span>
                  <h2 className="text-base font-bold" style={{ color: pal.s600 }}>{p.title}</h2>
                  <p className="text-xs text-neutral-600 leading-relaxed">{p.description}</p>
                </div>
              ))}
            </div>
          </section>
        )}

        {/* -------- SUBPAGE: GALLERY -------- */}
        {activePage === 'gallery' && (
          <section className="max-w-6xl mx-auto px-5 py-12 space-y-6">
            <div className="p-7 text-white" style={{ backgroundColor: pal.s600 }}>
              <h1 className="text-2xl sm:text-3xl font-extrabold">{sectionTitle(controls, 'site_gallery_title', 'Student Gallery & Achievers')}</h1>
            </div>

            {sectionOn(controls, 'site_gallery') && (
            <GalleryShowcase
              photos={w.photos}
              videos={w.videos}
              pal={pal}
              accent={pal.s400}
              brand={w.brand_name}
              heading="Campus Photo Gallery"
              videoHeading="Campus Video Gallery"
            />
            )}
            {!isPlainGallery && galleryCategories.length > 1 && (
              <div className="flex flex-wrap gap-2">
                {galleryCategories.map((cat) => (
                  <button
                    key={cat}
                    type="button"
                    onClick={() => setGalleryCat(cat)}
                    className="px-4 py-1.5 text-xs font-bold border transition"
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
            {sectionOn(controls, 'achievers') && (
            <div className={isPlainGallery ? 'grid grid-cols-1 gap-4' : 'grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5'}>
              {filteredGallery.map((g, idx) => (
                <article key={idx} className="border border-neutral-200 bg-white overflow-hidden">
                  <div className="h-48 flex items-center justify-center bg-neutral-100 overflow-hidden">
                    {g.photo_url ? (
                      <img src={resolveMediaUrl(g.photo_url)} onError={onMediaError('campus_life')} alt={g.student_name} className="w-full h-full object-cover object-top" />
                    ) : (
                      <div className="w-16 h-16 rounded-full flex items-center justify-center text-white font-bold" style={{ backgroundColor: pal.s600 }}>
                        {initials(g.student_name)}
                      </div>
                    )}
                  </div>
                  <div className="p-5 space-y-1">
                    <span className="text-[10px] font-bold uppercase text-[#b91c1c]">{g.category}</span>
                    <h2 className="text-sm font-bold" style={{ color: pal.s600 }}>{g.student_name}</h2>
                    {g.achievement && <p className="text-xs font-semibold text-neutral-800">{g.achievement}</p>}
                    {g.quote && <p className="text-xs text-neutral-600 italic pt-1">"{g.quote}"</p>}
                  </div>
                </article>
              ))}
            </div>
            )}
          </section>
        )}

        {/* -------- SUBPAGE: ABOUT -------- */}
        {activePage === 'about' && (
          <section className="max-w-4xl mx-auto px-5 py-12 space-y-6">
            <div className="p-7 text-white" style={{ backgroundColor: pal.s600 }}>
              <h1 className="text-2xl sm:text-3xl font-extrabold">{w.about_title || `About ${w.brand_name}`}</h1>
            </div>
            <p className="text-sm text-neutral-700 leading-7">{w.about_description}</p>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 text-xs">
              <div className="p-4 border border-neutral-200"><span className="text-neutral-500 block">{txt(controls, 'board_label', 'Board')}</span><strong className="mt-1 block">{w.board || txt(controls, 'board_label_fallback', 'CBSE')}</strong></div>
              <div className="p-4 border border-neutral-200"><span className="text-neutral-500 block">{txt(controls, 'affiliation_label', 'Affiliation No.')}</span><strong className="mt-1 block">{w.affiliation_no || txt(controls, 'verified_label', 'Verified')}</strong></div>
              <div className="p-4 border border-neutral-200"><span className="text-neutral-500 block">{txt(controls, 'school_code_label', 'School Code')}</span><strong className="mt-1 block">{w.school_code || txt(controls, 'verified_label', 'Verified')}</strong></div>
            </div>
          </section>
        )}

        {/* -------- SUBPAGE: CONTACT (details + map only, no form) -------- */}
        {activePage === 'contact' && (
          <section className="max-w-5xl mx-auto px-5 py-12 space-y-6">
            <div className="p-7 text-white" style={{ backgroundColor: pal.s600 }}>
              <h1 className="text-2xl sm:text-3xl font-extrabold">{txt(controls, 'contact_title', 'Contact Campus')}</h1>
              <p className="text-xs text-white/80 mt-1">{txt(controls, 'contact_subtitle', 'Reach out to our campus office for visits, admissions or general queries.')}</p>
            </div>

            {sectionOn(controls, 'contact_page') && (
            <div className="border border-neutral-200 p-6 space-y-3 text-sm text-neutral-700">
              {w.address && <p className="flex items-start gap-2"><MapPin className="w-4 h-4 shrink-0 mt-0.5 text-[#b91c1c]" /> <span>{w.address}</span></p>}
              {w.phone && <p className="flex items-center gap-2"><Phone className="w-4 h-4 shrink-0 text-[#b91c1c]" /> <a href={`tel:${w.phone}`} className="hover:underline">{w.phone}</a></p>}
              {w.whatsapp && <p className="flex items-center gap-2"><MessageCircle className="w-4 h-4 shrink-0 text-[#b91c1c]" /> <a href={waHref} target="_blank" rel="noreferrer" className="hover:underline">{w.whatsapp}</a></p>}
              {w.email && <p className="flex items-center gap-2"><Mail className="w-4 h-4 shrink-0 text-[#b91c1c]" /> <a href={`mailto:${w.email}`} className="hover:underline">{w.email}</a></p>}
              {w.school_hours && <p className="flex items-center gap-2"><Clock className="w-4 h-4 shrink-0 text-[#b91c1c]" /> <span>{w.school_hours}</span></p>}
            </div>
            )}

            {mapUrl && sectionOn(controls, 'map') && (
              <div className="border border-neutral-200 overflow-hidden">
                <iframe
                  title={`${w.brand_name} location map`}
                  src={mapUrl}
                  className="w-full h-[360px]"
                  loading="lazy"
                  referrerPolicy="no-referrer-when-downgrade"
                  allowFullScreen
                />
              </div>
            )}
          </section>
        )}
      </main>

      {/* DEEP PRUSSIAN NAVY FOOTER (GD Goenka Style - Screenshot 10) */}
      {sectionOn(controls, 'footer') && (
      <footer className="text-slate-300 text-xs" style={{ backgroundColor: pal.s700 }}>
        <div className="max-w-7xl mx-auto px-5 sm:px-8 py-12 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-12 gap-8">
          <div className="lg:col-span-4 space-y-4">
            <div className="flex items-center gap-2.5">
              <div className="w-10 h-10 rounded-full bg-white flex items-center justify-center shrink-0 overflow-hidden">
                {w.logo_url ? (
                  <img src={resolveMediaUrl(w.logo_url)} alt={w.brand_name} className="w-full h-full object-contain p-1" />
                ) : (
                  <Award className="w-5 h-5 text-[#b91c1c]" />
                )}
              </div>
              <span className="font-black text-sm text-white uppercase">{w.brand_name}</span>
            </div>
            <p className="text-slate-300/90 leading-relaxed line-clamp-3">
              {w.about_description || w.tagline}
            </p>
            <div className="flex items-center gap-2 pt-1">
              {waHref && (
                <a href={waHref} target="_blank" rel="noreferrer" aria-label="WhatsApp" className="w-8 h-8 rounded-full bg-[#b91c1c] text-white flex items-center justify-center hover:opacity-90">
                  <MessageCircle className="w-4 h-4" />
                </a>
              )}
              {w.email && (
                <a href={`mailto:${w.email}`} aria-label="Email" className="w-8 h-8 rounded-full bg-[#b91c1c] text-white flex items-center justify-center hover:opacity-90">
                  <Mail className="w-4 h-4" />
                </a>
              )}
              {w.phone && (
                <a href={`tel:${w.phone}`} aria-label="Phone" className="w-8 h-8 rounded-full bg-[#b91c1c] text-white flex items-center justify-center hover:opacity-90">
                  <Phone className="w-4 h-4" />
                </a>
              )}
            </div>
          </div>

          <div className="lg:col-span-3 space-y-3">
            <h3 className="font-bold text-white text-sm">{txt(controls, 'footer_col1_title', 'Feature Links')}</h3>
            <ul className="grid grid-cols-2 gap-y-2 gap-x-4">
              {nav.map((l) => (
                <li key={l.id}>
                  <Link to={l.to} className="inline-flex items-center gap-1 hover:text-white">
                    <ChevronRight className="w-3 h-3 text-[#ef4444]" />
                    {l.label}
                  </Link>
                </li>
              ))}
            </ul>
          </div>

          <div className="lg:col-span-2 space-y-3">
            <h3 className="font-bold text-white text-sm">{txt(controls, 'footer_col2_title', 'Support')}</h3>
            <ul className="space-y-2">
              {!isSample && (
                <li><Link to="/login" className="inline-flex items-center gap-1 hover:text-white"><ChevronRight className="w-3 h-3 text-[#ef4444]" /> {txt(controls, 'footer_login_label', 'ERP Portal')}</Link></li>
              )}
              <li><Link to={`/school/${slug}/admissions${qs}`} className="inline-flex items-center gap-1 hover:text-white"><ChevronRight className="w-3 h-3 text-[#ef4444]" /> {txt(controls, 'footer_admission_label', 'Admissions')}</Link></li>
              <li><Link to={`/school/${slug}/contact${qs}`} className="inline-flex items-center gap-1 hover:text-white"><ChevronRight className="w-3 h-3 text-[#ef4444]" /> {txt(controls, 'footer_help_label', 'Helpdesk')}</Link></li>
            </ul>
          </div>

          <div className="lg:col-span-3 space-y-3">
            <h3 className="font-bold text-white text-sm">{txt(controls, 'footer_col3_title', 'Contact Us')}</h3>
            {w.address && <p className="text-slate-300 leading-relaxed">{w.address}</p>}
            {w.phone && <p className="flex items-center gap-2"><Phone className="w-3.5 h-3.5 text-white" /> {w.phone}</p>}
            {w.email && <p className="flex items-center gap-2"><Mail className="w-3.5 h-3.5 text-white" /> <span className="break-all">{w.email}</span></p>}
          </div>
        </div>

        <div className="py-4 text-center text-[11px] text-slate-400" style={{ backgroundColor: pal.s900 }}>
          © {new Date().getFullYear()} {w.brand_name}. {txt(controls, 'footer_rights', 'All rights reserved.')}
        </div>

        <button
          type="button"
          aria-label="Scroll to top"
          onClick={() => window.scrollTo({ top: 0, behavior: 'smooth' })}
          className="fixed right-5 bottom-5 z-30 w-10 h-10 rounded-full text-white shadow-lg flex items-center justify-center hover:opacity-90"
          style={{ backgroundColor: pal.s800 }}
        >
          <ArrowUp className="w-4 h-4" />
        </button>
      </footer>
      )}
    </div>
  );
}
