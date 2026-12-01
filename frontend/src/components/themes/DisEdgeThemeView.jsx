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
}) {
  const [mobileMenu, setMobileMenu] = useState(false);
  const [galleryCat, setGalleryCat] = useState('All');
  const imgs = getThemeImages(w);
  const CAMPUS_LIFE_CARDS = [
    { title: 'Community Events', image: imgs.classroom },
    { title: 'Cultural Events', image: imgs.campus_life },
    { title: 'Sports Arena', image: imgs.hero_campus },
  ];

  const navLinks = [
    { id: 'home', label: 'HOME', to: `/school/${slug}${qs}` },
    { id: 'about', label: 'ABOUT', to: `/school/${slug}/about${qs}` },
    { id: 'academics', label: 'ACADEMICS', to: `/school/${slug}/academics${qs}` },
    { id: 'gallery', label: 'CAMPUS LIFE', to: `/school/${slug}/gallery${qs}` },
    { id: 'admissions', label: 'ADMISSIONS', to: `/school/${slug}/admissions${qs}` },
    { id: 'contact', label: 'CONTACT', to: `/school/${slug}/contact${qs}` },
  ];

  const galleryItems = Array.isArray(w.gallery) ? w.gallery : [];
  const galleryCategories = ['All', ...Array.from(new Set(galleryItems.map((g) => g.category).filter(Boolean)))];
  const filteredGallery = galleryCat === 'All' ? galleryItems : galleryItems.filter((g) => g.category === galleryCat);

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
                Parent Login
              </Link>
            )}
            <Link
              to={`/school/${slug}/admissions${qs}`}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full bg-white/15 hover:bg-white/25 text-white text-[11px] font-semibold transition"
            >
              <Building2 className="w-3.5 h-3.5" />
              Admission
            </Link>
            <Link
              to={`/school/${slug}/admissions${qs}`}
              className="hidden sm:inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full bg-[#f5b82e] hover:bg-[#eab308] text-neutral-900 text-[11px] font-bold transition"
            >
              <CreditCard className="w-3.5 h-3.5" />
              Enquire Now
            </Link>
          </div>
        </div>
      </div>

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
            {navLinks.map((l) => {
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
                {navLinks.map((l) => (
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
            <section className="w-full h-[320px] sm:h-[420px] lg:h-[470px] bg-neutral-200 overflow-hidden">
              <img
                src={imgs.hero_campus}
                alt={w.brand_name}
                className="w-full h-full object-cover object-center"
              />
            </section>

            {/* SIGNATURE WARM AMBER-ORANGE VISION RIBBON (Screenshot 2) */}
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
                      Apply for {w.admission_session || '2026–27'} <ArrowUpRight className="w-4 h-4" />
                    </Link>
                    <Link
                      to={`/school/${slug}/about${qs}`}
                      className="inline-flex items-center gap-1 text-xs font-bold underline underline-offset-4 text-white"
                    >
                      Read About Us
                    </Link>
                  </div>
                </div>
              </div>
            </section>

            {/* WARM AMBER "CAMPUS LIFE" EDITORIAL SECTION (Screenshot 1) */}
            <section className="bg-[#ea9c46] text-white py-16 sm:py-20 px-4 sm:px-6 mt-4">
              <div className="max-w-6xl mx-auto space-y-10">
                <div className="flex flex-col sm:flex-row items-center justify-center gap-6 sm:gap-10">
                  <p className="text-xs sm:text-sm text-white/95 max-w-xs leading-relaxed text-center sm:text-left">
                    Building a vibrant community of creative and accomplished learners ready for the world.
                  </p>
                  <h2 className="font-serif text-4xl sm:text-6xl font-normal leading-[0.95] tracking-tight text-center sm:text-left">
                    Campus
                    <br />
                    Life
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

            {/* CLEAN WHITE ACADEMICS & LATEST UPDATES */}
            <section className="max-w-6xl mx-auto px-4 sm:px-6 py-16 space-y-12">
              {(w.programs || []).length > 0 && (
                <div className="space-y-6">
                  <div className="flex flex-wrap items-end justify-between gap-3">
                    <div>
                      <p className="text-xs font-bold uppercase tracking-widest text-[#ea8f37]">Academics</p>
                      <h2 className="font-serif text-2xl sm:text-3xl font-bold text-[#0d2d52] mt-1">
                        Academic Wings &amp; Facilities
                      </h2>
                    </div>
                    <Link to={`/school/${slug}/academics${qs}`} className="text-xs font-bold text-[#1c7c54] hover:underline">
                      Explore Academics →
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

              {notices.length > 0 && (
                <div className="rounded-2xl bg-[#f4f5f7] p-6 sm:p-8 space-y-4">
                  <h2 className="font-serif text-xl font-bold text-[#0d2d52]">Latest Campus Updates</h2>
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
              <h1 className="font-serif text-2xl sm:text-3xl font-bold mt-1">Online Admission Form</h1>
              {w.classes_offered && <p className="text-xs text-white/80 mt-1">{w.classes_offered}</p>}
            </div>

            {submittedRef && (
              <div className="bg-emerald-50 border border-emerald-200 rounded-xl p-5 flex items-start gap-3">
                <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0 mt-0.5" />
                <div>
                  <p className="text-sm font-bold text-emerald-900">Application Submitted · Ref: {submittedRef}</p>
                  <p className="text-xs text-emerald-800 mt-0.5">Our admissions team will contact you shortly.</p>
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
                <button type="submit" disabled={submittingAdm} className="inline-flex items-center gap-2 px-6 py-3 rounded-full text-white text-xs font-bold disabled:opacity-50" style={{ backgroundColor: pal.s600 }}>
                  <Send className="w-4 h-4" />
                  {submittingAdm ? 'Submitting...' : 'Submit Application'}
                </button>
              </form>
            ) : (
              <div className="rounded-2xl border border-neutral-200 p-8 text-center text-sm text-neutral-600">
                Admissions are currently closed. Contact <strong>{w.phone}</strong>.
              </div>
            )}
          </section>
        )}

        {/* -------- SUBPAGE: ACADEMICS -------- */}
        {activePage === 'academics' && (
          <section className="max-w-6xl mx-auto px-5 py-12 space-y-6">
            <div className="rounded-2xl text-white p-7" style={{ backgroundColor: pal.s600 }}>
              <h1 className="font-serif text-2xl sm:text-3xl font-bold">Academics</h1>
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
              <h1 className="font-serif text-2xl sm:text-3xl font-bold">Campus Life &amp; Student Achievers</h1>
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
                <article key={idx} className="rounded-xl border border-neutral-200 overflow-hidden bg-white flex flex-col">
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
                    <span className="text-[10px] font-bold uppercase text-[#ea8f37]">{g.category}</span>
                    <h2 className="text-sm font-bold text-[#0d2d52]">{g.student_name}</h2>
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
              <h1 className="font-serif text-2xl sm:text-3xl font-bold">{w.about_title || `About ${w.brand_name}`}</h1>
            </div>
            <p className="text-sm text-neutral-700 leading-7">{w.about_description}</p>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 text-xs">
              <div className="p-4 rounded-xl border border-neutral-200"><span className="text-neutral-500 block">Board</span><strong className="mt-1 block">{w.board || 'CBSE'}</strong></div>
              <div className="p-4 rounded-xl border border-neutral-200"><span className="text-neutral-500 block">Affiliation No.</span><strong className="mt-1 block">{w.affiliation_no || 'Verified'}</strong></div>
              <div className="p-4 rounded-xl border border-neutral-200"><span className="text-neutral-500 block">School Code</span><strong className="mt-1 block">{w.school_code || 'Verified'}</strong></div>
            </div>
            {w.principal_message && (
              <div className="rounded-2xl p-7 bg-[#ea9c46] text-white space-y-2">
                <p className="text-xs font-bold uppercase tracking-wider text-white/80">Principal's Message</p>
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
              <h1 className="font-serif text-xl font-bold text-[#0d2d52]">Contact Campus</h1>
              <div className="space-y-3 text-xs text-neutral-600">
                {w.address && <p className="flex items-start gap-2"><MapPin className="w-4 h-4 shrink-0 mt-0.5 text-[#1c7c54]" /> <span>{w.address}</span></p>}
                {w.phone && <p className="flex items-center gap-2"><Phone className="w-4 h-4 shrink-0 text-[#1c7c54]" /> <span>{w.phone}</span></p>}
                {w.email && <p className="flex items-center gap-2"><Mail className="w-4 h-4 shrink-0 text-[#1c7c54]" /> <span>{w.email}</span></p>}
                {w.school_hours && <p className="flex items-center gap-2"><Clock className="w-4 h-4 shrink-0 text-[#1c7c54]" /> <span>{w.school_hours}</span></p>}
              </div>
            </div>
            <form onSubmit={handleContactSubmit} className="lg:col-span-7 rounded-2xl border border-neutral-200 p-6 space-y-4">
              <h2 className="text-base font-bold text-[#0d2d52]">Send an Enquiry</h2>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <input required placeholder="Your Name *" value={contact.name} onChange={(e) => setContact({ ...contact, name: e.target.value })} className="px-3 py-2 text-sm border border-neutral-300 rounded-lg" />
                <input required placeholder="Phone Number *" value={contact.phone} onChange={(e) => setContact({ ...contact, phone: e.target.value })} className="px-3 py-2 text-sm border border-neutral-300 rounded-lg" />
              </div>
              <textarea rows={3} placeholder="Message" value={contact.message} onChange={(e) => setContact({ ...contact, message: e.target.value })} className="w-full px-3 py-2 text-sm border border-neutral-300 rounded-lg" />
              <button type="submit" disabled={sendingContact} className="px-6 py-2.5 rounded-full text-white text-xs font-bold" style={{ backgroundColor: pal.s600 }}>
                {sendingContact ? 'Sending...' : 'Send Message'}
              </button>
            </form>
          </section>
        )}
      </main>

      {/* CLEAN CRISP WHITE FOOTER (DIS Edge Style - Screenshot 3) */}
      <footer className="bg-white border-t border-neutral-200 relative overflow-hidden">
        <div className="max-w-7xl mx-auto px-5 sm:px-8 py-14 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-12 gap-8 text-xs">
          {/* Left Campus Visual Accent */}
          <div className="lg:col-span-3 flex flex-col justify-end space-y-3">
            <div className="rounded-xl overflow-hidden border border-neutral-200 shadow-sm max-w-[200px]">
              <img src={imgs.hero_campus} alt={w.brand_name} className="w-full h-28 object-cover" />
            </div>
            <p className="font-serif font-bold text-sm text-[#1c7c54]">{w.brand_name}</p>
          </div>

          {/* Quick Links */}
          <div className="lg:col-span-3 space-y-3 sm:text-center">
            <h3 className="inline-block font-bold text-sm text-[#1c7c54] border-b-2 border-[#1c7c54] pb-0.5">
              Quick Links
            </h3>
            <ul className="space-y-2 text-neutral-700">
              <li><Link to={`/school/${slug}${qs}`} className="hover:text-[#1c7c54]">Home</Link></li>
              <li><Link to={`/school/${slug}/about${qs}`} className="hover:text-[#1c7c54]">About</Link></li>
              <li><Link to={`/school/${slug}/academics${qs}`} className="hover:text-[#1c7c54]">Academics</Link></li>
              <li><Link to={`/school/${slug}/gallery${qs}`} className="hover:text-[#1c7c54]">Campus Life</Link></li>
              <li><Link to={`/school/${slug}/contact${qs}`} className="hover:text-[#1c7c54]">Contact</Link></li>
            </ul>
          </div>

          {/* Parent Section */}
          <div className="lg:col-span-3 space-y-3 sm:text-center">
            <h3 className="inline-block font-bold text-sm text-[#1c7c54] border-b-2 border-[#1c7c54] pb-0.5">
              Parent Section
            </h3>
            <ul className="space-y-2 text-neutral-700">
              {!isSample && (
                <li><Link to="/login" className="hover:text-[#1c7c54]">Parent Login</Link></li>
              )}
              <li><Link to={`/school/${slug}/admissions${qs}`} className="hover:text-[#1c7c54]">Admission</Link></li>
              <li><Link to={`/school/${slug}/gallery${qs}`} className="hover:text-[#1c7c54]">Achievers &amp; Alumni</Link></li>
              <li><Link to={`/school/${slug}/contact${qs}`} className="hover:text-[#1c7c54]">Helpdesk</Link></li>
            </ul>
          </div>

          {/* Information */}
          <div className="lg:col-span-3 space-y-3">
            <h3 className="inline-block font-bold text-sm text-[#1c7c54] border-b-2 border-[#1c7c54] pb-0.5">
              Information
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
    </div>
  );
}
