import GalleryShowcase from '../GalleryShowcase';
import { onMediaError } from '../../lib/mediaFallback';
import { getThemeControls, plainGallery, sectionOn, sectionTitle, themeNav, txt, visibleGallery } from '../../lib/themeControls';
import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import {
  ArrowUp,
  ArrowUpRight,
  Building2,
  CheckCircle2,
  Clock,
  CreditCard,
  GraduationCap,
  Mail,
  MapPin,
  Megaphone,
  Menu,
  MessageCircle,
  Phone,
  Send,
  User,
  X,
} from 'lucide-react';
import { resolveMediaUrl } from '../../api/client';
import { getThemeImages } from '../../lib/themeImages';
import SocialLinks from './SocialLinks';

const CLASSES = [
  'Nursery', 'LKG', 'UKG', 'Class I', 'Class II', 'Class III', 'Class IV', 'Class V',
  'Class VI', 'Class VII', 'Class VIII', 'Class IX', 'Class X', 'Class XI (Science)',
  'Class XI (Commerce)', 'Class XI (Humanities)', 'Class XII',
];

export default function DisEdgeThemeView({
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
  const [galleryCat, setGalleryCat] = useState('All');
  const imgs = getThemeImages(w);

  // Super Admin → Client Control → Edit Theme (content controls)
  const controls = getThemeControls(w);

  const CAMPUS_LIFE_CARDS = [
    { title: txt(controls, 'campus_card_1', 'Community Events'), image: imgs.classroom },
    { title: txt(controls, 'campus_card_2', 'Cultural Events'), image: imgs.campus_life },
    { title: txt(controls, 'campus_card_3', 'Sports Arena'), image: imgs.hero_campus },
  ];

  const navLinks = [
    { id: 'home', label: 'HOME', to: `/school/${slug}${qs}` },
    { id: 'about', label: 'ABOUT', to: `/school/${slug}/about${qs}` },
    { id: 'academics', label: 'ACADEMICS', to: `/school/${slug}/academics${qs}` },
    { id: 'gallery', label: 'CAMPUS LIFE', to: `/school/${slug}/gallery${qs}` },
    { id: 'admissions', label: 'ADMISSIONS', to: `/school/${slug}/admissions${qs}` },
    { id: 'contact', label: 'CONTACT', to: `/school/${slug}/contact${qs}` },
  ];

  // Super Admin → Client Control → Content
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

  const initials = (name) =>
    (name || 'S')
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((p) => p[0].toUpperCase())
      .join('');

  const topNews = notices.length > 0
    ? notices.slice(0, 2).map((n) => n.title)
    : [`Admissions Open ${w.admission_session || '2026–27'}`, 'Career Readiness & Holistic Academics'];

  return (
    <div className="min-h-screen flex flex-col bg-white text-neutral-800 relative">
      {/* 1. Deep Navy Top Utility Bar (DIS Edge Style) */}
      {sectionOn(controls, 'header_bar') && (
      <div style={{ backgroundColor: pal.s600 }} className="text-white text-xs">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 py-2.5 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-4 min-w-0 overflow-hidden">
            {topNews.map((item, i) => (
              <span key={i} className="inline-flex items-center gap-1.5 text-[11px] font-semibold truncate max-w-[260px]">
                <Megaphone className="w-3.5 h-3.5 text-[#f5b82e] shrink-0" />
                <span className="truncate">{item}</span>
              </span>
            ))}
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {!isSample && (
              <Link
                to="/login"
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full bg-white/15 hover:bg-white/25 text-white text-[11px] font-semibold transition"
              >
                <User className="w-3.5 h-3.5" />
                {txt(controls, 'btn_parent_login', 'Parent Login')}
              </Link>
            )}
            <Link
              to={`/school/${slug}/admissions${qs}`}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full bg-white/15 hover:bg-white/25 text-white text-[11px] font-semibold transition"
            >
              <Building2 className="w-3.5 h-3.5" />
              {txt(controls, 'btn_admission', 'Admission')}
            </Link>
            <Link
              to={`/school/${slug}/admissions${qs}`}
              className="hidden sm:inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full bg-[#f5b82e] hover:bg-[#eab308] text-neutral-900 text-[11px] font-bold transition"
            >
              <CreditCard className="w-3.5 h-3.5" />
              {txt(controls, 'btn_enquire_now', 'Enquire Now')}
            </Link>
          </div>
        </div>
      </div>
      )}

      {/* 2. Institutional Soft-White Sticky Navbar */}
      <header className="sticky top-0 z-40 bg-[#f4f5f7] border-b border-neutral-200">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 py-3 flex items-center justify-between gap-4">
          <Link to={`/school/${slug}${qs}`} className="flex items-center gap-3 min-w-0">
            <div className="w-11 h-11 rounded-full bg-white border-2 border-[#1c7c54] flex items-center justify-center shrink-0 overflow-hidden shadow-sm">
              {w.logo_url ? (
                <img src={resolveMediaUrl(w.logo_url)} alt={w.brand_name} className="w-full h-full object-contain p-1" />
              ) : (
                <GraduationCap className="w-5 h-5 text-[#1c7c54]" />
              )}
            </div>
            <div className="min-w-0">
              <span className="block font-serif font-bold text-base sm:text-lg text-[#1c7c54] leading-tight truncate max-w-[240px] sm:max-w-[340px]">
                {w.brand_name}
              </span>
              {w.tagline && (
                <span className="block text-[11px] italic text-[#1c7c54]/85 truncate max-w-[260px]">
                  {w.tagline}
                </span>
              )}
            </div>
          </Link>

          <nav className="hidden lg:flex items-center gap-6">
            {nav.map((l) => {
              const active = activePage === l.id;
              return (
                <Link
                  key={l.id}
                  to={l.to}
                  className="text-[11px] font-bold uppercase tracking-wider whitespace-nowrap transition"
                  style={active ? { color: '#1c7c54' } : { color: '#374151' }}
                >
                  {l.label}
                </Link>
              );
            })}
          </nav>

          <button
            type="button"
            onClick={() => setMobileMenu(true)}
            className="lg:hidden p-2 text-[#9b0c29]"
            aria-label="Open menu"
          >
            <Menu className="w-6 h-6" />
          </button>
        </div>
      </header>

      {/* Mobile Drawer */}
      {mobileMenu && (
        <div className="fixed inset-0 z-50 lg:hidden bg-black/50 flex justify-end">
          <div className="w-72 bg-white h-full p-5 flex flex-col justify-between shadow-2xl">
            <div className="space-y-4">
              <div className="flex items-center justify-between pb-3 border-b border-neutral-100">
                <span className="font-serif font-bold text-sm text-[#1c7c54] truncate">{w.brand_name}</span>
                <button type="button" onClick={() => setMobileMenu(false)} className="p-1 text-neutral-500">
                  <X className="w-5 h-5" />
                </button>
              </div>
              <div className="flex flex-col space-y-1">
                {nav.map((l) => (
                  <Link
                    key={l.id}
                    to={l.to}
                    onClick={() => setMobileMenu(false)}
                    className="px-3 py-2 text-xs font-bold uppercase tracking-wider text-neutral-700"
                  >
                    {l.label}
                  </Link>
                ))}
              </div>
            </div>
            <Link
              to={`/school/${slug}/admissions${qs}`}
              onClick={() => setMobileMenu(false)}
              className="w-full py-2.5 rounded-full bg-[#f5b82e] text-neutral-900 text-center text-xs font-bold"
            >
              Admissions {w.admission_session}
            </Link>
          </div>
        </div>
      )}

      {/* ================= PAGE CONTENT ================= */}
      <main className="flex-1">
        {activePage === 'home' && (
          <>
            {/* FULL-WIDTH HERO PHOTO BANNER */}
            {sectionOn(controls, 'hero') && (
            <section className="w-full h-[320px] sm:h-[420px] lg:h-[470px] bg-neutral-200 overflow-hidden">
              <img
                src={imgs.hero_campus}
                onError={onMediaError('hero_campus')}
                alt={w.brand_name}
                className="w-full h-full object-cover object-center"
              />
            </section>
            )}

            {/* SIGNATURE WARM AMBER-ORANGE VISION RIBBON (Screenshot 2) */}
            {sectionOn(controls, 'intro_block') && (
            <section className="max-w-7xl mx-auto px-4 sm:px-6 py-5">
              <div className="relative rounded-2xl overflow-hidden bg-gradient-to-r from-[#ea8f37] via-[#e6842c] to-[#d97724] text-white px-6 sm:px-12 py-10 sm:py-12">
                <div className="max-w-3xl space-y-3 relative z-10">
                  <p className="text-xs font-bold uppercase tracking-widest text-white/85">
                    {w.board || 'Global Education'} · {w.years_excellence || 'Academic Excellence'}
                  </p>
                  <h1 className="font-serif text-2xl sm:text-4xl font-bold leading-tight">
                    {w.hero_title || `Shaping Global Citizens at ${w.brand_name}`}
                  </h1>
                  <p className="text-xs sm:text-sm text-white/90 leading-relaxed max-w-2xl">
                    {w.about_description || w.hero_subtitle}
                  </p>
                  <div className="pt-2 flex flex-wrap items-center gap-3">
                    <Link
                      to={`/school/${slug}/admissions${qs}`}
                      className="inline-flex items-center gap-1.5 px-5 py-2.5 rounded-full bg-[#0d2d52] text-white text-xs font-bold hover:opacity-90"
                    >
                      {txt(controls, 'hero_cta_primary', `Apply for ${w.admission_session || '2026–27'}`)} <ArrowUpRight className="w-4 h-4" />
                    </Link>
                    <Link
                      to={`/school/${slug}/about${qs}`}
                      className="inline-flex items-center gap-1 text-xs font-bold underline underline-offset-4 text-white"
                    >
                      {txt(controls, 'hero_cta_secondary', 'Read About Us')}
                    </Link>
                  </div>
                </div>
              </div>
            </section>
            )}

            {/* WARM AMBER "CAMPUS LIFE" EDITORIAL SECTION (Screenshot 1) */}
            {sectionOn(controls, 'campus_life') && (
            <section className="bg-[#ea9c46] text-white py-16 sm:py-20 px-4 sm:px-6 mt-4">
              <div className="max-w-6xl mx-auto space-y-10">
                <div className="flex flex-col sm:flex-row items-center justify-center gap-6 sm:gap-10">
                  <p className="text-xs sm:text-sm text-white/95 max-w-xs leading-relaxed text-center sm:text-left">
                    {txt(controls, 'campus_life_intro', 'Building a vibrant community of creative and accomplished learners ready for the world.')}
                  </p>
                  <h2 className="font-serif text-4xl sm:text-6xl font-normal leading-[0.95] tracking-tight text-center sm:text-left">
                    {txt(controls, 'campus_life_heading_1', 'Campus')}
                    <br />
                    {txt(controls, 'campus_life_heading_2', 'Life')}
                  </h2>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-6">
                  {CAMPUS_LIFE_CARDS.map((card) => (
                    <Link
                      key={card.title}
                      to={`/school/${slug}/gallery${qs}`}
                      className="group block space-y-3"
                    >
                      <div className="aspect-[16/10] w-full overflow-hidden bg-white/15">
                        <img
                          src={card.image}
                          alt={card.title}
                          className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                        />
                      </div>
                      <span className="inline-flex items-center gap-1.5 font-serif text-base sm:text-lg text-white group-hover:underline underline-offset-4">
                        {card.title}
                        <ArrowUpRight className="w-4 h-4" />
                      </span>
                    </Link>
                  ))}
                </div>
              </div>
            </section>
            )}

            {/* CLEAN WHITE ACADEMICS & LATEST UPDATES */}
            <section className="max-w-6xl mx-auto px-4 sm:px-6 py-16 space-y-12">
              {sectionOn(controls, 'academics') && (w.programs || []).length > 0 && (
                <div className="space-y-6">
                  <div className="flex flex-wrap items-end justify-between gap-3">
                    <div>
                      <p className="text-xs font-bold uppercase tracking-widest text-[#ea8f37]">{txt(controls, 'academics_kicker', 'Academics')}</p>
                      <h2 className="font-serif text-2xl sm:text-3xl font-bold text-[#0d2d52] mt-1">
                        {sectionTitle(controls, 'academics_title', txt(controls, 'academics_heading', 'Academic Wings & Facilities'))}
                      </h2>
                    </div>
                    <Link to={`/school/${slug}/academics${qs}`} className="text-xs font-bold text-[#1c7c54] hover:underline">
                      {txt(controls, 'academics_cta', 'Explore Academics →')}
                    </Link>
                  </div>
                  <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
                    {(w.programs || []).slice(0, 6).map((p, idx) => (
                      <div key={idx} className="rounded-xl border border-neutral-200 p-5 bg-white space-y-2 hover:border-[#ea9c46] transition">
                        <span className="text-xs font-extrabold text-[#ea8f37]">0{idx + 1}</span>
                        <h3 className="text-sm font-bold text-[#0d2d52]">{p.title}</h3>
                        <p className="text-xs text-neutral-600 leading-relaxed">{p.description}</p>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {sectionOn(controls, 'notices') && notices.length > 0 && (
                <div className="rounded-2xl bg-[#f4f5f7] p-6 sm:p-8 space-y-4">
                  <h2 className="font-serif text-xl font-bold text-[#0d2d52]">{sectionTitle(controls, 'notices_title', 'Latest Campus Updates')}</h2>
                  <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                    {notices.slice(0, 3).map((n) => (
                      <div key={n.id} className="bg-white rounded-xl p-4 border border-neutral-200/80 space-y-1.5">
                        <span className="text-[10px] font-bold uppercase tracking-wider text-[#1c7c54]">{n.category}</span>
                        <h3 className="text-xs font-bold text-neutral-900 leading-snug">{n.title}</h3>
                        {n.body && <p className="text-[11px] text-neutral-600 line-clamp-2">{n.body}</p>}
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </section>
          </>
        )}

        {/* -------- SUBPAGE: ADMISSIONS -------- */}
        {activePage === 'admissions' && (
          <section className="max-w-4xl mx-auto px-5 py-12 space-y-6">
            <div className="rounded-2xl text-white p-7" style={{ backgroundColor: pal.s600 }}>
              <p className="text-xs font-bold uppercase tracking-wider text-[#f5b82e]">
                Session {w.admission_session} · {w.admissions_open ? 'Admissions Open' : 'Closed'}
              </p>
              <h1 className="font-serif text-2xl sm:text-3xl font-bold mt-1">{txt(controls, 'admissions_page_title', 'Online Admission Form')}</h1>
              {w.classes_offered && <p className="text-xs text-white/80 mt-1">{w.classes_offered}</p>}
            </div>

            {w.admissions_open && sectionOn(controls, 'admission_form') ? (
              <form onSubmit={handleAdmissionInquirySubmit} className="bg-white rounded-2xl border border-neutral-200 p-6 sm:p-8 space-y-4">
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-xs font-semibold text-neutral-600 mb-1">{txt(controls, 'form_name', 'Your Name *')}</label>
                    <input
                      required
                      value={admInquiry.name}
                      onChange={(e) => setAdmInquiry({ ...admInquiry, name: e.target.value })}
                      className="w-full px-3 py-2.5 text-sm border border-neutral-300 rounded-lg"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-neutral-600 mb-1">{txt(controls, 'form_phone', 'Phone / Mobile Number *')}</label>
                    <input
                      required
                      type="tel"
                      value={admInquiry.phone}
                      onChange={(e) => setAdmInquiry({ ...admInquiry, phone: e.target.value })}
                      className="w-full px-3 py-2.5 text-sm border border-neutral-300 rounded-lg"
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
                    className="w-full px-3 py-2.5 text-sm border border-neutral-300 rounded-lg"
                  />
                </div>
                <button
                  type="submit"
                  disabled={sendingAdmInquiry}
                  className="inline-flex items-center gap-2 px-6 py-3 rounded-full text-white text-xs font-bold disabled:opacity-50"
                  style={{ backgroundColor: pal.s600 }}
                >
                  <Send className="w-4 h-4" />
                  {sendingAdmInquiry ? txt(controls, 'btn_sending', 'Submitting...') : txt(controls, 'btn_submit_inquiry', 'Submit Inquiry')}
                </button>
              </form>
            ) : (
              <div className="rounded-2xl border border-neutral-200 p-8 text-center text-sm text-neutral-600">
                {txt(controls, 'adm_closed_note', 'Admissions are currently closed.')} {w.phone && <strong>{w.phone}</strong>}
              </div>
            )}
          </section>
        )}

        {/* -------- SUBPAGE: ACADEMICS -------- */}
        {activePage === 'academics' && (
          <section className="max-w-6xl mx-auto px-5 py-12 space-y-6">
            <div className="rounded-2xl text-white p-7" style={{ backgroundColor: pal.s600 }}>
              <h1 className="font-serif text-2xl sm:text-3xl font-bold">{txt(controls, 'academics_page_title', 'Academics')}</h1>
              {w.classes_offered && <p className="text-xs text-white/80 mt-1">{w.classes_offered}</p>}
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
              {(w.programs || []).map((p, idx) => (
                <div key={idx} className="rounded-xl border border-neutral-200 p-6 bg-white space-y-2">
                  <span className="text-xs font-extrabold text-[#ea8f37]">0{idx + 1}</span>
                  <h2 className="text-base font-bold text-[#0d2d52]">{p.title}</h2>
                  <p className="text-xs text-neutral-600 leading-relaxed">{p.description}</p>
                </div>
              ))}
            </div>
          </section>
        )}

        {/* -------- SUBPAGE: GALLERY / CAMPUS LIFE -------- */}
        {activePage === 'gallery' && (
          <section className="max-w-6xl mx-auto px-5 py-12 space-y-6">
            <div className="rounded-2xl bg-[#ea9c46] text-white p-7">
              <h1 className="font-serif text-2xl sm:text-3xl font-bold">
                {sectionTitle(controls, 'site_gallery_title', 'Campus Life & Student Achievers')}
              </h1>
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
              radius={14}
            />
            )}
            {!isPlainGallery && galleryCategories.length > 1 && (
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
            {sectionOn(controls, 'achievers') && (
            <div className={isPlainGallery ? 'grid grid-cols-1 gap-4' : 'grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5'}>
              {filteredGallery.map((g, idx) => (
                <article key={idx} className="rounded-xl border border-neutral-200 overflow-hidden bg-white flex flex-col">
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
                    <span className="text-[10px] font-bold uppercase text-[#ea8f37]">{g.category}</span>
                    <h2 className="text-sm font-bold text-[#0d2d52]">{g.student_name}</h2>
                    {g.achievement && <p className="text-xs font-semibold text-neutral-700">{g.achievement}</p>}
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
            <div className="rounded-2xl text-white p-7" style={{ backgroundColor: pal.s600 }}>
              <h1 className="font-serif text-2xl sm:text-3xl font-bold">{w.about_title || `About ${w.brand_name}`}</h1>
            </div>
            <p className="text-sm text-neutral-700 leading-7">{w.about_description}</p>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 text-xs">
              <div className="p-4 rounded-xl border border-neutral-200"><span className="text-neutral-500 block">{txt(controls, 'board_label', 'Board')}</span><strong className="mt-1 block">{w.board || txt(controls, 'board_label_fallback', 'CBSE')}</strong></div>
              <div className="p-4 rounded-xl border border-neutral-200"><span className="text-neutral-500 block">{txt(controls, 'affiliation_label', 'Affiliation No.')}</span><strong className="mt-1 block">{w.affiliation_no || txt(controls, 'verified_label', 'Verified')}</strong></div>
              <div className="p-4 rounded-xl border border-neutral-200"><span className="text-neutral-500 block">{txt(controls, 'school_code_label', 'School Code')}</span><strong className="mt-1 block">{w.school_code || txt(controls, 'verified_label', 'Verified')}</strong></div>
            </div>
            {w.principal_message && (
              <div className="rounded-2xl p-7 bg-[#ea9c46] text-white space-y-2">
                <p className="text-xs font-bold uppercase tracking-wider text-white/80">{txt(controls, 'principal_message_title', "Principal's Message")}</p>
                <p className="text-base italic leading-relaxed">"{w.principal_message}"</p>
                {w.principal_name && <p className="text-xs font-bold pt-1">— {w.principal_name}</p>}
              </div>
            )}
          </section>
        )}

        {/* -------- SUBPAGE: CONTACT (details + map only, no form) -------- */}
        {activePage === 'contact' && (
          <section className="max-w-5xl mx-auto px-5 py-12 space-y-6">
            <div className="rounded-2xl text-white p-7" style={{ backgroundColor: pal.s600 }}>
              <h1 className="font-serif text-2xl sm:text-3xl font-bold">{txt(controls, 'contact_title', 'Contact Campus')}</h1>
              <p className="text-xs text-white/80 mt-1">{txt(controls, 'contact_subtitle', 'Reach out to our campus office for visits, admissions or general queries.')}</p>
            </div>

            {sectionOn(controls, 'contact_page') && (
            <div className="rounded-2xl border border-neutral-200 p-6 space-y-3 text-sm text-neutral-700">
              {w.address && <p className="flex items-start gap-2"><MapPin className="w-4 h-4 shrink-0 mt-0.5 text-[#1c7c54]" /> <span>{w.address}</span></p>}
              {w.phone && <p className="flex items-center gap-2"><Phone className="w-4 h-4 shrink-0 text-[#1c7c54]" /> <a href={`tel:${w.phone}`} className="hover:underline">{w.phone}</a></p>}
              {w.whatsapp && <p className="flex items-center gap-2"><MessageCircle className="w-4 h-4 shrink-0 text-[#1c7c54]" /> <a href={waHref} target="_blank" rel="noreferrer" className="hover:underline">{w.whatsapp}</a></p>}
              {w.email && <p className="flex items-center gap-2"><Mail className="w-4 h-4 shrink-0 text-[#1c7c54]" /> <a href={`mailto:${w.email}`} className="hover:underline">{w.email}</a></p>}
              {w.school_hours && <p className="flex items-center gap-2"><Clock className="w-4 h-4 shrink-0 text-[#1c7c54]" /> <span>{w.school_hours}</span></p>}
            </div>
            )}

            {mapUrl && sectionOn(controls, 'map') && (
              <div className="rounded-2xl border border-neutral-200 overflow-hidden">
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

      {/* CLEAN CRISP WHITE FOOTER (DIS Edge Style - Screenshot 3) */}
      {sectionOn(controls, 'footer') && (
      <footer className="bg-white border-t border-neutral-200 relative overflow-hidden">
        <div className="max-w-7xl mx-auto px-5 sm:px-8 py-14 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-12 gap-8 text-xs">
          {/* Left Campus Visual Accent */}
          <div className="lg:col-span-3 flex flex-col justify-end space-y-3">
            <div className="rounded-xl overflow-hidden border border-neutral-200 shadow-sm max-w-[200px]">
              <img src={imgs.hero_campus} onError={onMediaError('hero_campus')} alt={w.brand_name} className="w-full h-28 object-cover" />
            </div>
            <p className="font-serif font-bold text-sm text-[#1c7c54]">{w.brand_name}</p>
          </div>

          {/* Quick Links */}
          <div className="lg:col-span-3 space-y-3 sm:text-center">
            <h3 className="inline-block font-bold text-sm text-[#1c7c54] border-b-2 border-[#1c7c54] pb-0.5">
              {txt(controls, 'footer_col1_title', 'Quick Links')}
            </h3>
            <ul className="space-y-2 text-neutral-700">
              {nav.map((l) => (
                <li key={l.id}>
                  <Link to={l.to} className="hover:text-[#1c7c54]">
                    {l.label.charAt(0) + l.label.slice(1).toLowerCase()}
                  </Link>
                </li>
              ))}
            </ul>
          </div>

          {/* Parent Section */}
          <div className="lg:col-span-3 space-y-3 sm:text-center">
            <h3 className="inline-block font-bold text-sm text-[#1c7c54] border-b-2 border-[#1c7c54] pb-0.5">
              {txt(controls, 'footer_col2_title', 'Parent Section')}
            </h3>
            <ul className="space-y-2 text-neutral-700">
              {!isSample && (
                <li><Link to="/login" className="hover:text-[#1c7c54]">{txt(controls, 'footer_login_label', 'Parent Login')}</Link></li>
              )}
              <li><Link to={`/school/${slug}/admissions${qs}`} className="hover:text-[#1c7c54]">{txt(controls, 'footer_admission_label', 'Admission')}</Link></li>
              <li><Link to={`/school/${slug}/gallery${qs}`} className="hover:text-[#1c7c54]">{txt(controls, 'footer_achievers_label', 'Achievers & Alumni')}</Link></li>
              <li><Link to={`/school/${slug}/contact${qs}`} className="hover:text-[#1c7c54]">{txt(controls, 'footer_help_label', 'Helpdesk')}</Link></li>
            </ul>
          </div>

          {/* Information */}
          <div className="lg:col-span-3 space-y-3">
            <h3 className="inline-block font-bold text-sm text-[#1c7c54] border-b-2 border-[#1c7c54] pb-0.5">
              {txt(controls, 'footer_col3_title', 'Information')}
            </h3>
            <div className="space-y-2.5 text-neutral-700">
              {w.address && (
                <p className="flex items-start gap-2">
                  <MapPin className="w-4 h-4 shrink-0 mt-0.5 text-neutral-500" />
                  <span>{w.address}</span>
                </p>
              )}
              {w.email && (
                <p className="flex items-center gap-2">
                  <Mail className="w-4 h-4 shrink-0 text-neutral-500" />
                  <a href={`mailto:${w.email}`} className="hover:text-[#1c7c54] break-all">{w.email}</a>
                </p>
              )}
              {w.phone && (
                <p className="flex items-center gap-2">
                  <Phone className="w-4 h-4 shrink-0 text-neutral-500" />
                  <a href={`tel:${w.phone}`} className="hover:text-[#1c7c54]">{w.phone}</a>
                </p>
              )}
              {w.school_hours && (
                <p className="flex items-center gap-2">
                  <Clock className="w-4 h-4 shrink-0 text-neutral-500" />
                  <span>{w.school_hours}</span>
                </p>
              )}
            </div>

            {waHref && (
              <div className="pt-2 flex items-center gap-2">
                <a
                  href={waHref}
                  target="_blank"
                  rel="noreferrer"
                  aria-label="WhatsApp"
                  className="w-8 h-8 rounded-full border border-[#1c7c54] text-[#ea8f37] flex items-center justify-center hover:bg-[#1c7c54]/5"
                >
                  <MessageCircle className="w-4 h-4" />
                </a>
                {w.email && (
                  <a
                    href={`mailto:${w.email}`}
                    aria-label="Email"
                    className="w-8 h-8 rounded-full border border-[#1c7c54] text-[#ea8f37] flex items-center justify-center hover:bg-[#1c7c54]/5"
                  >
                    <Mail className="w-4 h-4" />
                  </a>
                )}
                <SocialLinks w={w} style={{ borderColor: '#1c7c54', color: '#ea8f37' }} />
              </div>
            )}
          </div>
        </div>

        {/* Scroll to top button */}
        <button
          type="button"
          aria-label="Scroll to top"
          onClick={() => window.scrollTo({ top: 0, behavior: 'smooth' })}
          className="fixed right-5 bottom-5 z-30 w-10 h-10 rounded-full bg-white border border-neutral-200 shadow-md text-[#ea8f37] flex items-center justify-center hover:shadow-lg transition"
        >
          <ArrowUp className="w-4 h-4" />
        </button>
      </footer>
      )}
    </div>
  );
}
