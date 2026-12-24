import GalleryShowcase from '../GalleryShowcase';
import NoticeBoard from './NoticeBoard';
import SiteFooter from './SiteFooter';
import SiteTopBar from './SiteTopBar';
import NavNoticePill from './NavNoticePill';
import NavLoginButton from './NavLoginButton';
import ReviewsSection from './ReviewsSection';
import { admissionSession } from '../../lib/session';
import { onMediaError } from '../../lib/mediaFallback';
import {
  getThemeControls,
  inquiryPlaceholder,
  plainGallery,
  requiredMark,
  sectionOn,
  sectionTitle,
  txt,
  visibleGallery,
} from '../../lib/themeControls';
import { siteNav } from '../../lib/siteNav';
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
import InlineEditLayer from './InlineEditLayer';
import CustomBlocks, { PageBlocks } from './CustomBlocks';
import CustomPageView from './CustomPageView';
import useSiteInlineEdit from './useSiteInlineEdit';
import { getThemeImages } from '../../lib/themeImages';
import EnquirySubmitSuccess, { EnquirySubmitErrorBanner } from './EnquiryFormFeedback';
import ContactLeadForm from './ContactLeadForm';
import { enquiryFieldAttrs, sanitizePhoneInput, validateEnquiryLead } from '../../lib/enquiryFormValidation';
import { showEnquiryReceivedToast } from '../../lib/enquiryUiCopy';

const CLASSES = [
  'Nursery', 'LKG', 'UKG', 'Class I', 'Class II', 'Class III', 'Class IV', 'Class V',
  'Class VI', 'Class VII', 'Class VIII', 'Class IX', 'Class X', 'Class XI (Science)',
  'Class XI (Commerce)', 'Class XI (Humanities)', 'Class XII',
];

export default function GoenkaThemeView({
  slug,
  qs,
  siteBase = '',
  sitePrefixKey = 'school',
  activePage,
  customPage = null,
  w,
  notices,
  noticeMeta = null,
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
  contactDone = false,
  contactDoneMessage = '',
  contactFormError = '',
  resetContactForm,
  leadFormsEnabled = true,
  admInquiry,
  setAdmInquiry,
  handleAdmissionInquirySubmit,
  sendingAdmInquiry,
  admInquiryDone = false,
  admInquiryDoneMessage = '',
  admInquiryFormError = '',
  resetAdmInquiryForm,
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
  const [enqDoneMessage, setEnqDoneMessage] = useState('');
  const [enqFormError, setEnqFormError] = useState('');

  async function submitHeroEnquiry(e) {
    e.preventDefault();
    if (isSample) {
      toast.info('This is a sample preview — demo enquiries are disabled.');
      return;
    }
    const check = validateEnquiryLead(admInquiry);
    if (!check.ok) {
      setEnqFormError(check.error);
      setEnqDone(false);
      return;
    }
    setEnqFormError('');
    setSendingEnq(true);
    try {
      const res = await fetch(`/api/v1/public/school/${slug}/inquiry`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: admInquiry.name,
          phone: admInquiry.phone,
          email: admInquiry.email,
          message: admInquiry.message,
          source_page: 'admission',
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.detail || 'Submission failed');
      setAdmInquiry({ name: '', phone: '', email: '', message: '' });
      setEnqDone(false);
      showEnquiryReceivedToast(toast, json, w?.brand_name);
    } catch (err) {
      setEnqFormError(err.message);
      setEnqDone(false);
    } finally {
      setSendingEnq(false);
    }
  }

  // Super Admin → Client Control → Content
  const controls = getThemeControls(w);
  const nav = siteNav(controls, slug, qs, sitePrefixKey, siteBase);
  const base = siteBase || (slug ? `/school/${slug}` : '');
  const { editMode, ed, edImg, edLogo, t, ts, tn, et, icon, coll } = useSiteInlineEdit(w);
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
  const reviewItems = Array.isArray(w.reviews) && w.reviews.length
    ? w.reviews
    : galleryItems.filter((g) => g.quote).map((g, i) => ({
        id: `g-${i}`,
        name: g.student_name,
        role: g.class_or_batch || g.achievement,
        rating: 5,
        message: g.quote,
      }));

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
      a: `Fill the online enquiry form on this website for Session ${admissionSession(w)} to schedule a campus tour.`,
    },
  ];

  // FAQs are a repeatable group (add / remove / reorder). The two-column layout
  // is preserved by splitting the rows by parity, so a new question appends into
  // the shorter visual column without any per-column state.
  const faqsCol = coll({
    group: 'faqs',
    path: 'theme_controls.collections.faqs',
    defaults: [...faqsLeft, ...faqsRight].map((f) => ({ question: f.q, answer: f.a })),
  });
  const faqRows = faqsCol.rows;

  const initials = (name) =>
    (name || 'S')      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((p) => p[0].toUpperCase())
      .join('');

  const shortBrand = (w.brand_name || 'SCHOOL').split(' ').slice(0, 2).join(' ').toUpperCase();

  return (
    <div className="min-h-screen flex flex-col bg-white text-neutral-800 relative">
      <InlineEditLayer enabled={editMode} />
      {/* 1. Deep Prussian Navy Top Info Bar — same content on every theme */}
      {sectionOn(controls, 'header_bar') && (
        <SiteTopBar w={w} slug={slug} siteBase={siteBase} qs={qs} pal={pal} />
      )}

      {/* 2. White Sticky Navbar with Signature Navy Crest Block */}
      <header className="sticky top-0 z-50 bg-white/95 backdrop-blur border-b border-neutral-200 shadow-sm">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 py-2.5 flex items-center justify-between gap-4">
          <Link to={`${base}${qs}`} className="shrink-0 min-w-0">
            {w.logo_url ? (
              <div className="flex items-center gap-2.5">
                <img src={resolveMediaUrl(w.logo_url)} {...edImg('logo_url')} alt={w.brand_name} className="h-10 sm:h-11 w-auto object-contain" />
                <span className="font-extrabold text-xs uppercase text-[#0b3c63] max-w-[180px] leading-tight hidden sm:block truncate">
                  {ed('brand_name', w.brand_name)}
                </span>
              </div>
            ) : (
              <div
                {...edLogo()}
                className="px-3 py-2 text-white leading-tight shadow-sm"
                style={{ backgroundColor: pal.s600 }}
              >
                <span className="block font-black text-xs sm:text-sm uppercase tracking-wide max-w-[200px] truncate">
                  {ed('brand_name', w.brand_name)}
                </span>
              </div>
            )}
          </Link>

          <nav className="hidden lg:flex items-center gap-5">
            {nav.map((l) => {
              const active = activePage === l.id;
              return l.id === 'notices' ? (
                <NavNoticePill key={l.id} to={l.to} id={l.id} label={tn(controls, l.id, l.label)} active={active} color={pal.s600} />
              ) : (
                <Link
                  key={l.id}
                  to={l.to}
                  className="text-[11px] font-bold uppercase tracking-wider whitespace-nowrap transition"
                  style={active ? { color: '#b91c1c' } : { color: pal.s600 }}
                >
                  {tn(controls, l.id, l.label)}
                </Link>
              );
            })}
          </nav>

          <div className="flex items-center gap-1.5 shrink-0">
            <NavLoginButton
              to="/login"
              color={pal.s600}
              controls={controls}
              size="sm"
              className="hidden sm:inline-flex"
            />
            <button
              type="button"
              onClick={() => setMobileMenu(true)}
              className="lg:hidden p-2 border border-neutral-200 text-[#0b3c63]"
              aria-label="Open menu"
            >
              <Menu className="w-5 h-5" />
            </button>
          </div>
        </div>
      </header>

      {/* Mobile Drawer */}
      {mobileMenu && (
        <div className="fixed inset-0 z-50 lg:hidden bg-black/50 flex justify-end">
          <div className="w-72 bg-white h-full p-5 flex flex-col justify-between shadow-2xl">
            <div className="space-y-4">
              <div className="flex items-center justify-between pb-3 border-b border-neutral-100">
                <span className="font-bold text-xs uppercase text-[#0b3c63] truncate">{ed('brand_name', w.brand_name)}</span>
                <button type="button" onClick={() => setMobileMenu(false)} className="p-1 text-neutral-500">
                  <X className="w-5 h-5" />
                </button>
              </div>
              <div className="flex flex-col space-y-1">
                {nav.map((l) => (
                  l.id === 'notices' ? (
                    <NavNoticePill
                      key={l.id}
                      to={l.to}
                      id={l.id}
                      label={tn(controls, l.id, l.label)}
                      active={activePage === l.id}
                      color={pal.s600}
                      size="sm"
                      onClick={() => setMobileMenu(false)}
                      className="self-start mt-1"
                    />
                  ) : (
                  <Link key={l.id} to={l.to} onClick={() => setMobileMenu(false)} className="px-3 py-2 text-xs font-bold uppercase text-neutral-700">
                    {tn(controls, l.id, l.label)}
                  </Link>
                  )
                ))}
              </div>
            </div>
            <div className="space-y-2">
              <Link
                to={`${base}/admissions${qs}`}
                onClick={() => setMobileMenu(false)}
                className="block w-full py-2.5 text-center text-white text-xs font-bold uppercase"
                style={{ backgroundColor: pal.s600 }}
              >
                Enquire Now
              </Link>
              <NavLoginButton
                to="/login"
                color={pal.s600}
                onClick={() => setMobileMenu(false)}
                className="w-full py-2.5 justify-center"
              />
            </div>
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
                src={
                  imgs[['hero_campus', 'classroom', 'admissions'][heroIdx % 3]] ||
                  HERO_SLIDES[heroIdx % HERO_SLIDES.length]
                }
                {...edImg(`theme_images.${['hero_campus', 'classroom', 'admissions'][heroIdx % 3]}`)}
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
                  <p className="text-xl sm:text-3xl font-extrabold uppercase tracking-tight">{t(controls, 'welcome_kicker', 'WELCOME TO')}</p>
                  <h1 className="text-3xl sm:text-5xl font-black uppercase leading-tight tracking-tight text-[#ef4444] drop-shadow">
                    {ed('brand_name', w.brand_name)}
                  </h1>
                  {w.city && (
                    <p className="text-xl sm:text-3xl font-black uppercase tracking-tight text-white">
                      {ed('city', w.city)}
                    </p>
                  )}
                  <p className="text-xs sm:text-sm text-white/90 max-w-xl leading-relaxed pt-1">
                    {ed('hero_subtitle', w.hero_subtitle || w.tagline || '', 'longtext')}
                  </p>
                </div>

                {/* Right Floating White "Enquiry Now" Card with Navy Header */}
                <div className="lg:col-span-5">
                  <div className="bg-white shadow-2xl overflow-hidden max-w-md ml-auto">
                    <div className="py-3 px-5 text-center text-white font-bold text-sm" style={{ backgroundColor: pal.s600 }}>
                      {t(controls, 'enquiry_form_title', 'Enquiry Now')}
                    </div>
                    <div className="p-5">
                      {enqDone ? (
                        <EnquirySubmitSuccess
                          title={t(controls, 'adm_success_title', 'Enquiry received')}
                          message={enqDoneMessage}
                          note={t(controls, 'adm_success_note', 'Our team will reach out to you shortly.')}
                          primaryColor={pal.s600}
                          onSendAnother={() => {
                            setEnqDone(false);
                            setEnqDoneMessage('');
                          }}
                          sendAnotherLabel={t(controls, 'btn_submit_another', 'Submit another enquiry')}
                        />
                      ) : (
                        <form noValidate onSubmit={submitHeroEnquiry} className="lead-form-surface space-y-3 text-slate-900">
                          <EnquirySubmitErrorBanner message={enqFormError} />
                          <input
                            {...enquiryFieldAttrs.name}
                            placeholder={t(controls, 'form_name', 'Your Name *')}
                            value={admInquiry?.name || ''}
                            onChange={(e) => setAdmInquiry?.({ ...admInquiry, name: e.target.value })}
                            className="w-full px-3 py-2 text-xs border border-neutral-200 focus:outline-none focus:border-[#0b3c63]"
                          />
                          <input
                            {...enquiryFieldAttrs.phone}
                            placeholder={t(controls, 'form_phone', 'Phone / Mobile Number *')}
                            value={admInquiry?.phone || ''}
                            onChange={(e) =>
                              setAdmInquiry?.({ ...admInquiry, phone: sanitizePhoneInput(e.target.value) })
                            }
                            className="w-full px-3 py-2 text-xs text-slate-900 bg-white border border-neutral-200 focus:outline-none focus:border-[#0b3c63]"
                          />
                          <input
                            {...enquiryFieldAttrs.email}
                            placeholder={requiredMark(t(controls, 'form_email', 'Email *'))}
                            value={admInquiry?.email || ''}
                            onChange={(e) => setAdmInquiry?.({ ...admInquiry, email: e.target.value })}
                            className="w-full px-3 py-2 text-xs text-slate-900 bg-white border border-neutral-200 focus:outline-none focus:border-[#0b3c63]"
                          />
                          <textarea
                            {...enquiryFieldAttrs.message}
                            rows={3}
                            placeholder={requiredMark(
                              t(controls, 'form_inquiry_placeholder', inquiryPlaceholder(controls)),
                            )}
                            value={admInquiry?.message || ''}
                            onChange={(e) => setAdmInquiry?.({ ...admInquiry, message: e.target.value })}
                            className="w-full px-3 py-2 text-xs text-slate-900 bg-white border border-neutral-200 focus:outline-none focus:border-[#0b3c63]"
                          />
                          <button
                            type="submit"
                            disabled={sendingEnq}
                            className="w-full py-2.5 text-white text-xs font-bold uppercase tracking-wider disabled:opacity-50"
                            style={{ backgroundColor: pal.s600 }}
                          >
                            {sendingEnq ? t(controls, 'btn_sending', 'Submitting...') : t(controls, 'btn_submit_inquiry', 'Submit Inquiry')}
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
                  <div className="flex items-center gap-3">
                    {w.leader_photo_url ? (
                      <img
                        src={resolveMediaUrl(w.leader_photo_url)}
                        {...edImg('leader_photo_url')}
                        onError={onMediaError('leader')}
                        alt={w.leader_name || w.principal_name || 'Principal'}
                        className="w-14 h-14 rounded-full object-cover ring-2 ring-[#b91c1c]/30"
                      />
                    ) : (
                      <span className="w-14 h-14 rounded-full bg-[#7f1d1d] text-white flex items-center justify-center text-sm font-extrabold">
                        <span data-schema-skip>{initials(w.leader_name || w.principal_name || 'P')}</span>
                      </span>
                    )}
                    <span className="text-4xl font-serif leading-none text-[#7f1d1d]">“</span>
                  </div>
                  <p className="text-xs italic text-neutral-600 leading-relaxed">
                    {ed('principal_message', w.principal_message || 'Fostering and celebrating our students’ talents and achievements is at the core of everything we do.', 'longtext')}
                  </p>
                  {w.leader_quote && <p className="text-[11px] font-semibold text-neutral-700">{ed('leader_quote', w.leader_quote)}</p>}
                  <h2 className="text-lg font-extrabold leading-snug pt-1" style={{ color: pal.s600 }}>
                    {et(controls, 'leader_headline', 'Designing the Future with Unwavering Grit')}
                  </h2>
                  <div className="w-10 h-0.5 bg-[#b91c1c]" />
                  <div>
                    <p className="text-xs font-extrabold uppercase text-[#b91c1c]">
                      {ed('leader_name', w.leader_name || w.principal_name || 'Principal')}
                    </p>
                    <p className="text-[11px] font-semibold text-[#b91c1c]">{et(controls, 'principal_label', w.leader_designation || 'Principal')}</p>
                    {w.leader_experience && (
                      <p className="text-[10px] font-semibold text-neutral-500 mt-0.5">{ed('leader_experience', w.leader_experience)}</p>
                    )}
                  </div>
                </div>
                <Link
                  to={`${base}/about${qs}`}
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
                    <h2 className="text-2xl font-extrabold">{t(controls, 'vision_title', 'Vision')}</h2>
                    <p className="text-xs text-white/85 leading-relaxed">
                      {et(controls, 'vision_body', 'In our vision for the school, each and every student develops curiosity, character, and moulds their ambitions toward excellence.', 'longtext')}
                    </p>
                  </div>
                  <Link
                    to={`${base}/about${qs}`}
                    className="self-end mt-4 w-9 h-8 bg-white/10 hover:bg-white/20 flex items-center justify-center text-white"
                  >
                    <ArrowRight className="w-4 h-4" />
                  </Link>
                </div>

                <div className="flex-1 rounded-md p-6 text-white flex flex-col justify-between" style={{ backgroundColor: pal.s600 }}>
                  <div className="space-y-2.5">
                    <h2 className="text-2xl font-extrabold">{t(controls, 'mission_title', 'Mission')}</h2>
                    <p className="text-xs text-white/85 leading-relaxed">
                      {et(controls, 'mission_intro', 'Our school motto')}{' '}
                      <strong className="text-white uppercase">{et(controls, 'mission_motto', 'HIGHER STRONGER BRIGHTER')}</strong>{' '}
                      {et(controls, 'mission_outro', 'inspires a lifelong quest for knowledge, discipline, and global readiness.', 'longtext')}
                    </p>
                  </div>
                  <Link
                    to={`${base}/academics${qs}`}
                    className="self-start mt-4 w-9 h-8 bg-white/10 hover:bg-white/20 flex items-center justify-center text-white"
                  >
                    <ArrowRight className="w-4 h-4" />
                  </Link>
                </div>
              </div>

              {/* Right: Session Topper / Achiever Card */}
              <div className="lg:col-span-3 border border-neutral-200 bg-white flex flex-col overflow-hidden">
                <div className="py-5 px-4 text-center text-white font-extrabold uppercase tracking-wide text-sm" style={{ backgroundColor: pal.s600 }}>
                  {et(controls, 'session_label', 'SESSION')}
                  <br />
                  {et(controls, 'admission_session', admissionSession(w))}
                </div>
                <div className="p-5 flex-1 flex flex-col items-center justify-center text-center space-y-2.5">
                  <span className="text-[11px] font-bold uppercase tracking-wider text-[#b91c1c]">
                    {et(controls, 'topper_kicker', 'Board Results Highlight')}
                  </span>
                  <div className="w-20 h-20 rounded-full border-4 border-[#facc15] flex items-center justify-center font-black text-xl text-white" style={{ backgroundColor: pal.s600 }}>
                    {topAchiever ? <span data-schema-skip>{initials(topAchiever.student_name)}</span> : et(controls, 'topper_result_badge', '100%')}
                  </div>
                  <p className="text-xs font-extrabold uppercase text-neutral-900">
                    {et(controls, 'topper_name', topAchiever?.student_name || 'Board Toppers')}
                  </p>
                  <p className="text-[11px] font-bold px-2.5 py-1 bg-[#b91c1c] text-white">
                    {et(controls, 'topper_achievement', topAchiever?.achievement || '100% Board Result')}
                  </p>
                </div>
              </div>
            </section>
            )}

            {/* 3. ABOUT US SPLIT SECTION WITH GEOMETRIC ACCENT (Screenshot 3) */}
            {sectionOn(controls, 'intro_block') && (
            <section className="max-w-7xl mx-auto px-5 py-12 grid grid-cols-1 lg:grid-cols-12 gap-10 items-center">
              <div className="lg:col-span-6 space-y-4">
                <h2 className="text-3xl font-extrabold" style={{ color: pal.s600 }}>{t(controls, 'about_heading', 'About Us')}</h2>
                <p className="text-xs sm:text-sm text-neutral-600 leading-7">
                  {ed('about_description', w.about_description, 'longtext')}
                </p>
                <div className="pt-2">
                  <Link
                    to={`${base}/about${qs}`}
                    className="inline-block px-6 py-2.5 rounded text-white text-xs font-bold hover:opacity-90"
                    style={{ backgroundColor: pal.s600 }}
                  >
                    {et(controls, 'about_cta', 'Explore More')}
                  </Link>
                </div>
              </div>
              <div className="lg:col-span-6 relative">
                <div className="hidden sm:block absolute -left-5 -top-4 w-12 h-12 rounded-full bg-neutral-700 z-10" />
                <div className="hidden sm:block absolute -left-4 bottom-6 w-0 h-0 border-t-[28px] border-t-transparent border-b-[28px] border-b-transparent border-l-[42px] border-l-[#7f1d1d] z-10" />
                <div className="rounded-lg overflow-hidden shadow-lg border border-neutral-200 relative z-0">
                  <img src={imgs.hero_campus} {...edImg('theme_images.hero_campus')} onError={onMediaError('hero_campus')} alt="Campus" className="w-full h-72 object-cover" />
                </div>
              </div>
            </section>
            )}

            {/* 4. SPLIT DARK BLUE "WHY [SCHOOL]" BANNER (Screenshot 4) */}
            <section className="grid grid-cols-1 lg:grid-cols-12 overflow-hidden">
              <div className="lg:col-span-6 relative min-h-[280px] sm:min-h-[360px] bg-neutral-900 flex items-center justify-center">
                <img src={imgs.stats_banner} {...edImg('theme_images.stats_banner')} onError={onMediaError('stats_banner')} alt="Campus Tour" className="absolute inset-0 w-full h-full object-cover opacity-55" />
                <Link
                  to={`${base}/gallery${qs}`}
                  aria-label="Explore Campus"
                  className="relative z-10 w-16 h-16 rounded-full bg-[#dc2626] hover:bg-[#b91c1c] text-white flex items-center justify-center shadow-2xl ring-8 ring-white/20 transition"
                >
                  <Play className="w-6 h-6 fill-white ml-0.5" />
                </Link>
              </div>
              <div className="lg:col-span-6 text-white px-6 sm:px-12 py-12 space-y-6" style={{ backgroundColor: pal.s600 }}>
                <h2 className="text-2xl sm:text-3xl font-extrabold">{et(controls, 'why_title', `Why ${shortBrand}`)}</h2>
                <div className="space-y-5">
                  {whyPoints.map(({ icon: Icon, title, desc }, wi) => (
                    <div key={title} className="flex items-start gap-4">
                      <div className="w-11 h-11 rounded-lg border border-white/25 flex items-center justify-center shrink-0">
                        <Icon className="w-5 h-5 text-white" />
                      </div>
                      <div>
                        <h3 className="text-sm font-bold text-white">{et(controls, `why_${wi + 1}_title`, title)}</h3>
                        <p className="text-xs text-white/80 mt-1 leading-relaxed">{et(controls, `why_${wi + 1}_desc`, desc, 'longtext')}</p>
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
                  <span style={{ color: pal.s600 }}>- {t(controls, 'circular_label', 'CIRCULAR')}</span>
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
                  {t(controls, 'sip_title', 'SCHOOL INTEGRATED PROGRAMME (SIP)')}
                </h2>
                <p className="text-xs sm:text-sm font-bold" style={{ color: pal.s600 }}>
                  {et(controls, 'sip_sub_line', `${txt(controls, 'sip_sub', 'IIT-JEE | NEET | CUET | OLYMPIADS | BOARDS')} · ${w.classes_offered || ''}`)}
                </p>
                <div className="pt-4 grid grid-cols-2 md:grid-cols-4 gap-3">
                  {SIP_PHOTOS.map((src, i) => (
                    <div key={i} className="aspect-[4/3] overflow-hidden border border-neutral-200 bg-neutral-100">
                      <img
                        src={w.theme_images?.[`sip_${i + 1}`] ? resolveMediaUrl(w.theme_images[`sip_${i + 1}`]) : src}
                        {...edImg(`theme_images.sip_${i + 1}`)}
                        alt="Integrated Programme"
                        className="w-full h-full object-cover"
                      />
                    </div>
                  ))}
                </div>
              </div>

              {achieverHighlights.length > 0 && (
                <div className="space-y-4">
                  <div className="text-center">
                    <h2 className="text-lg sm:text-xl font-extrabold" style={{ color: pal.s600 }}>
                      {t(controls, 'achievers_title', 'Achievement Highlights & Student Achievers')}
                    </h2>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                    {achieverHighlights.map((a, idx) => (
                      <div key={idx} className="border-2 border-[#d4af37]/70 bg-white p-4 text-center space-y-2 shadow-sm">
                        <div className="py-1.5 px-2 text-white text-[10px] font-bold uppercase" style={{ backgroundColor: pal.s600 }}>
                          {et(controls, `achiever_${idx + 1}_category`, a.category || 'Achiever')}
                        </div>
                        <div className="w-16 h-16 mx-auto rounded-full border-2 border-[#d4af37] flex items-center justify-center font-extrabold text-sm text-white" style={{ backgroundColor: pal.s600 }}>
                          {initials(a.student_name)}
                        </div>
                        <h3 className="text-xs font-extrabold text-neutral-900">{et(controls, `achiever_${idx + 1}_name`, a.student_name)}</h3>
                        <p className="text-[11px] font-bold text-[#b91c1c]">{et(controls, `achiever_${idx + 1}_achievement`, a.achievement)}</p>
                        <p className="text-[10px] text-neutral-500">{et(controls, `achiever_${idx + 1}_batch`, a.class_or_batch)}</p>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </section>
            )}

            {/* 7. CUSTOMER REVIEWS — approved reviews (added from the client dashboard) */}
            {sectionOn(controls, 'reviews') && (
              <div className="text-white" style={{ backgroundColor: pal.s600 }}>
                <ReviewsSection
                  slug={slug}
                  reviews={reviewItems}
                  summary={w.review_summary}
                  reviewLabel={w.review_label || 'Parents & Students'}
                  controls={controls}
                  heading={txt(controls, 'reviews_heading', 'What Parents Say')}
                  primary="#b91c1c"
                  accent="#facc15"
                  ink="#ffffff"
                  radius="2px"
                />
              </div>
            )}

            {/* 8. 2-COLUMN BOXED FAQ ACCORDION (Screenshot 9) */}
            {sectionOn(controls, 'faq') && (
            <section className="max-w-6xl mx-auto px-5 py-14 space-y-6">
              <h2 className="text-2xl font-extrabold text-neutral-900">{et(controls, 'faq_title', 'Frequently asked questions (FAQ)')}</h2>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-6 items-start">
                {[0, 1].map((colIdx) => (
                  <div key={colIdx} className="border border-neutral-200 divide-y divide-neutral-200 bg-white">
                    {faqRows
                      .map((row, gi) => ({ row, gi }))
                      .filter(({ gi }) => gi % 2 === colIdx && !faqsCol.isRowHidden(gi))
                      .map(({ row, gi }) => {
                      const isOpen = (colIdx === 0 ? openFaqLeft : openFaqRight) === gi;
                      const setOpen = colIdx === 0 ? setOpenFaqLeft : setOpenFaqRight;
                      return (
                        <div key={gi} className="relative group">
                          {faqsCol.tools(gi)}
                          <button
                            type="button"
                            onClick={() => setOpen(isOpen ? -1 : gi)}
                            className="w-full px-4 py-3.5 bg-neutral-50/70 flex items-start gap-2.5 text-left"
                          >
                            {isOpen ? (
                              <Minus className="w-4 h-4 text-[#b91c1c] shrink-0 mt-0.5" />
                            ) : (
                              <ChevronDown className="w-4 h-4 text-neutral-600 shrink-0 mt-0.5" />
                            )}
                            <span className={`text-xs font-semibold ${isOpen ? 'text-[#b91c1c]' : 'text-neutral-800'}`}>
                              {ed(`theme_controls.collections.faqs.${gi}.question`, row.question)}
                            </span>
                          </button>
                          {isOpen && (
                            <p className="px-5 py-4 text-xs text-neutral-600 leading-relaxed bg-white">
                              {ed(`theme_controls.collections.faqs.${gi}.answer`, row.answer, 'longtext')}
                            </p>
                          )}
                        </div>
                      );
                    })}
                  </div>
                ))}
                {faqsCol.addTile('md:col-span-2')}
              </div>
            </section>
            )}

            {/* Home gallery + embedded videos — every uploaded item is shown */}
            {sectionOn(controls, 'site_gallery') && (
            <section className="max-w-6xl mx-auto px-5 py-12">
              <GalleryShowcase
                photos={w.photos}
                photoLimit={w.gallery_photo_limit || 50}
                videos={w.videos}
                pal={pal}
                accent={pal.s400}
                brand={w.brand_name}
                controls={controls}
                heading="Campus Photo Gallery"
                videoHeading="Campus Video Gallery"
                radius={14}
              />
            </section>
            )}
          </>
        )}

        {/* -------- SUBPAGE: ADMISSIONS -------- */}
        {activePage === 'admissions' && (
          <section className="max-w-4xl mx-auto px-5 py-12 space-y-6">
            <div className="p-7 text-white" style={{ backgroundColor: pal.s600 }}>
              <p className="text-xs font-bold uppercase text-[#facc15]">{et(controls, 'admissions_kicker', `Session ${admissionSession(w)}`)}</p>
              <h1 className="text-2xl sm:text-3xl font-extrabold mt-1">{t(controls, 'admissions_page_title', 'Online Admission Form')}</h1>
              {w.classes_offered && <p className="text-xs text-white/80 mt-1">{et(controls, 'classes_offered', w.classes_offered)}</p>}
            </div>

            {w.admissions_open && sectionOn(controls, 'admission_form') ? (
              admInquiryDone ? (
                <div id="enquiry-form" className="bg-white border border-neutral-200 p-6 sm:p-8">
                  <EnquirySubmitSuccess
                    title={t(controls, 'adm_success_title', 'Enquiry received')}
                    message={admInquiryDoneMessage}
                    note={t(controls, 'adm_success_note', 'Our team will reach out to you shortly.')}
                    primaryColor={pal.s600}
                    onSendAnother={resetAdmInquiryForm}
                    sendAnotherLabel={t(controls, 'btn_submit_another', 'Submit another enquiry')}
                  />
                </div>
              ) : (
              <form id="enquiry-form" onSubmit={handleAdmissionInquirySubmit} className="bg-white border border-neutral-200 p-6 sm:p-8 space-y-4">
                <EnquirySubmitErrorBanner message={admInquiryFormError} />
                <div className="grid grid-cols-1 gap-4">
                  <div>
                    <label className="block text-xs font-semibold text-neutral-600 mb-1">{t(controls, 'form_name', 'Your Name *')}</label>
                    <input
                      {...enquiryFieldAttrs.name}
                      value={admInquiry.name}
                      onChange={(e) => setAdmInquiry({ ...admInquiry, name: e.target.value })}
                      className="w-full px-3 py-2.5 text-sm border border-neutral-300"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-neutral-600 mb-1">{t(controls, 'form_phone', 'Phone / Mobile Number *')}</label>
                    <input
                      {...enquiryFieldAttrs.phone}
                      value={admInquiry.phone}
                      onChange={(e) => setAdmInquiry({ ...admInquiry, phone: e.target.value })}
                      className="w-full px-3 py-2.5 text-sm border border-neutral-300"
                    />
                  </div>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-neutral-600 mb-1">{requiredMark(t(controls, 'form_email', 'Email *'))}</label>
                  <input
                    {...enquiryFieldAttrs.email}
                    value={admInquiry.email || ''}
                    onChange={(e) => setAdmInquiry({ ...admInquiry, email: e.target.value })}
                    className="w-full px-3 py-2.5 text-sm border border-neutral-300"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-neutral-600 mb-1">
                    {requiredMark(t(controls, 'form_inquiry', 'Your Inquiry'))}
                  </label>
                  <textarea
                    {...enquiryFieldAttrs.message}
                    rows={4}
                    value={admInquiry.message}
                    onChange={(e) => setAdmInquiry({ ...admInquiry, message: e.target.value })}
                    placeholder={requiredMark(
                      t(controls, 'form_inquiry_placeholder', inquiryPlaceholder(controls)),
                    )}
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
                  {sendingAdmInquiry ? t(controls, 'btn_sending', 'Submitting...') : t(controls, 'btn_submit_inquiry', 'Submit Inquiry')}
                </button>
              </form>
              )
            ) : (
              <div className="border border-neutral-200 p-8 text-center text-sm text-neutral-600">
                {t(controls, 'adm_closed_note', 'Admissions are currently closed.')} {w.phone && <strong>{w.phone}</strong>}
              </div>
            )}
          </section>
        )}

        {/* -------- SUBPAGE: ACADEMICS -------- */}
        {activePage === 'academics' && (
          <section className="max-w-6xl mx-auto px-5 py-12 space-y-6">
            <div className="p-7 text-white" style={{ backgroundColor: pal.s600 }}>
              <h1 className="text-2xl sm:text-3xl font-extrabold">{t(controls, 'academics_facilities_title', 'Academics & Facilities')}</h1>
              {w.classes_offered && <p className="text-xs text-white/80 mt-1">{et(controls, 'academics_page_classes', w.classes_offered)}</p>}
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
              {(w.programs || []).map((p, idx) => (
                <div key={idx} className="border border-neutral-200 p-6 bg-white space-y-2">
                  <span className="text-xs font-extrabold text-[#b91c1c]">0{idx + 1}</span>
                  <h2 className="text-base font-bold" style={{ color: pal.s600 }}>{ed(`programs.${idx}.title`, p.title)}</h2>
                  <p className="text-xs text-neutral-600 leading-relaxed">{ed(`programs.${idx}.description`, p.description, 'longtext')}</p>
                </div>
              ))}
            </div>
          </section>
        )}

        {/* -------- SUBPAGE: GALLERY -------- */}
        {activePage === 'gallery' && (
          <section className="max-w-6xl mx-auto px-5 py-12 space-y-6">
            <div className="p-7 text-white" style={{ backgroundColor: pal.s600 }}>
              <h1 className="text-2xl sm:text-3xl font-extrabold">{ts(controls, 'site_gallery_title', 'Student Gallery & Achievers')}</h1>
            </div>

            {sectionOn(controls, 'site_gallery') && (
            <GalleryShowcase
              photos={w.photos}
              photoLimit={w.gallery_photo_limit || 50}
              videos={w.videos}
              pal={pal}
              accent={pal.s400}
              brand={w.brand_name}
              controls={controls}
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
                      <img
                        src={w.theme_images?.[`gallery_${idx}`] ? resolveMediaUrl(w.theme_images[`gallery_${idx}`]) : resolveMediaUrl(g.photo_url)}
                        {...edImg(`theme_images.gallery_${idx}`)}
                        onError={onMediaError('campus_life')}
                        alt={g.student_name}
                        className="w-full h-full object-cover object-top"
                      />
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

        {/* -------- SUBPAGE: NOTICES / UPDATES -------- */}
        {activePage === 'notices' && (
          <NoticeBoard
            notices={notices}
            pal={pal}
            brand={w.brand_name}
            site={w}
            controls={controls}
            copy={noticeMeta?.copy}
            category={noticeMeta?.category}
            sample={Boolean(isSample)}
          />
        )}

        {/* -------- SUBPAGE: ABOUT -------- */}
        {activePage === 'about' && (
          <section className="max-w-4xl mx-auto px-5 py-12 space-y-6">
            <div className="p-7 text-white" style={{ backgroundColor: pal.s600 }}>
              <h1 className="text-2xl sm:text-3xl font-extrabold">{ed('about_title', w.about_title || `About ${w.brand_name}`)}</h1>
            </div>
            <p className="text-sm text-neutral-700 leading-7">{ed('about_description', w.about_description, 'longtext')}</p>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 text-xs">
              <div className="p-4 border border-neutral-200"><span className="text-neutral-500 block">{t(controls, 'board_label', 'Board')}</span><strong className="mt-1 block">{et(controls, 'board_value', w.board || 'CBSE')}</strong></div>
              <div className="p-4 border border-neutral-200"><span className="text-neutral-500 block">{t(controls, 'affiliation_label', 'Affiliation No.')}</span><strong className="mt-1 block">{et(controls, 'affiliation_value', w.affiliation_no || 'Verified')}</strong></div>
              <div className="p-4 border border-neutral-200"><span className="text-neutral-500 block">{t(controls, 'school_code_label', 'School Code')}</span><strong className="mt-1 block">{et(controls, 'school_code_value', w.school_code || 'Verified')}</strong></div>
            </div>
          </section>
        )}

        {/* -------- SUBPAGE: CONTACT (details + map only, no form) -------- */}
        {activePage === 'contact' && (
          <section className="max-w-5xl mx-auto px-5 py-12 space-y-6">
            <div className="p-7 text-white" style={{ backgroundColor: pal.s600 }}>
              <h1 className="text-2xl sm:text-3xl font-extrabold">{t(controls, 'contact_title', 'Contact Campus')}</h1>
              <p className="text-xs text-white/80 mt-1">{t(controls, 'contact_subtitle', 'Reach out to our campus office for visits, admissions or general queries.')}</p>
            </div>

            {sectionOn(controls, 'contact_page') && (
            <div className="border border-neutral-200 p-6 space-y-3 text-sm text-neutral-700">
              {w.address && <p className="flex items-start gap-2"><MapPin className="w-4 h-4 shrink-0 mt-0.5 text-[#b91c1c]" /> <span>{ed('address', w.address)}</span></p>}
              {w.phone && <p className="flex items-center gap-2"><Phone className="w-4 h-4 shrink-0 text-[#b91c1c]" /> <a href={`tel:${w.phone}`} className="hover:underline">{ed('phone', w.phone)}</a></p>}
              {w.whatsapp && <p className="flex items-center gap-2"><MessageCircle className="w-4 h-4 shrink-0 text-[#b91c1c]" /> <a href={waHref} target="_blank" rel="noreferrer" className="hover:underline">{ed('whatsapp', w.whatsapp)}</a></p>}
              {w.email && <p className="flex items-center gap-2"><Mail className="w-4 h-4 shrink-0 text-[#b91c1c]" /> <a href={`mailto:${w.email}`} className="hover:underline">{ed('email', w.email)}</a></p>}
              {w.school_hours && <p className="flex items-center gap-2"><Clock className="w-4 h-4 shrink-0 text-[#b91c1c]" /> <span>{ed('school_hours', w.school_hours)}</span></p>}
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

            {leadFormsEnabled && handleContactSubmit ? (
              <ContactLeadForm
                contact={contact}
                setContact={setContact}
                onSubmit={handleContactSubmit}
                sending={sendingContact}
                done={contactDone}
                doneMessage={contactDoneMessage}
                formError={contactFormError}
                onReset={resetContactForm}
                primaryColor={pal.s600}
                brandName={w.brand_name}
                title={t(controls, 'contact_form_title', 'Send an enquiry')}
                subtitle={t(controls, 'contact_subtitle', 'Reach out to our campus office for visits, admissions or general queries.')}
                successTitle={t(controls, 'contact_success_title', 'Message received')}
                successNote={t(controls, 'contact_success_note', 'Our team will review your message and respond shortly.')}
                sendAnotherLabel={t(controls, 'btn_submit_another_contact', 'Send another message')}
                t={t}
                controls={controls}
                isSample={isSample}
              />
            ) : null}
          </section>
        )}
      </main>

      {customPage && (
        <CustomPageView page={customPage} controls={controls} category={w?.category || w?.business_category || w?.theme_category || 'school'} pal={pal} index={customPage.index} backHref={slug ? `${siteBase || `/school/${slug}`}${qs}` : ''} />
      )}

      {!customPage && <PageBlocks w={w} pal={pal} page={activePage} />}

      {/* Footer — same links & labels on every theme */}
      {sectionOn(controls, 'footer') && (
        <SiteFooter w={w} slug={slug} siteBase={siteBase} qs={qs} pal={pal} waHref={waHref} nav={nav} variant="blocks" />
      )}

      {sectionOn(controls, 'scroll_top') && (
        <button
          type="button"
          aria-label="Scroll to top"
          onClick={() => window.scrollTo({ top: 0, behavior: 'smooth' })}
          className="fixed right-5 bottom-5 z-30 w-10 h-10 rounded-full text-white shadow-lg flex items-center justify-center hover:opacity-90"
          style={{ backgroundColor: pal.s800 }}
        >
          <ArrowUp className="w-4 h-4" />
        </button>
      )}
    </div>
  );
}

