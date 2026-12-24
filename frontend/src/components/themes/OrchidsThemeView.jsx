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
  Award,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Clock,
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

export default function OrchidsThemeView({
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
  const [galleryCat, setGalleryCat] = useState('All');
  const [openFaq, setOpenFaq] = useState(0);
  const imgs = getThemeImages(w);
  const LAB_PHOTOS = [imgs.campus_life, imgs.classroom, imgs.admissions, imgs.enquiry_banner];

  // Hero quick enquiry (Name + Phone + Inquiry) — one shared lead flow.
  const [sendingQuick, setSendingQuick] = useState(false);
  const [quickDone, setQuickDone] = useState(false);
  const [quickDoneMessage, setQuickDoneMessage] = useState('');
  const [quickFormError, setQuickFormError] = useState('');

  async function submitQuickHeroForm(e) {
    e.preventDefault();
    if (isSample) {
      toast.info('This is a sample preview — demo enquiries are disabled.');
      return;
    }
    const check = validateEnquiryLead(admInquiry);
    if (!check.ok) {
      setQuickFormError(check.error);
      setQuickDone(false);
      return;
    }
    setQuickFormError('');
    setSendingQuick(true);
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
      setQuickDone(false);
      showEnquiryReceivedToast(toast, json, w?.brand_name);
    } catch (err) {
      setQuickFormError(err.message);
      setQuickDone(false);
    } finally {
      setSendingQuick(false);
    }
  }

  // Super Admin → Client Control → Content
  const controls = getThemeControls(w);
  const nav = siteNav(controls, slug, qs, sitePrefixKey, siteBase);
  const base = siteBase || (slug ? `/school/${slug}` : '');
  const { editMode, ed, edImg, edLogo, t, ts, tn, et, ets, icon, coll } = useSiteInlineEdit(w);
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

  const reviewCards = galleryItems.filter((g) => g.quote).slice(0, 3);
  const labCards = (w.programs || []).slice(0, 4);

  const boardShort = (w.board || 'CBSE').split(' ')[0];
  const faqDefaults = [
    {
      q: `What curriculum does ${w.brand_name} follow?`,
      a: `${w.brand_name} follows the ${w.board || txt(controls, 'board_label_fallback', 'CBSE')} curriculum covering ${w.classes_offered || 'Nursery to Class XII'} with focus on academics, STEM labs, sports, and arts.`,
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
      q: `What is the admission process for Session ${admissionSession(w)}?`,
      a: `Submit the online enquiry form on this website. Our admissions counsellor will schedule a campus visit and interaction.`,
    },
    {
      q: `How can parents stay connected and track student progress?`,
      a: `Parents receive regular attendance updates, campus notices, and term progress reports directly through the school portal.`,
    },
  ];
  // FAQs are a repeatable group: the client can add a question, remove one or
  // reorder them. Saved rows live in `theme_controls.collections.faqs`, which the
  // editor maps onto the theme's content.
  const faqsCol = coll({
    group: 'faqs',
    path: 'theme_controls.collections.faqs',
    defaults: faqDefaults.map((f) => ({ question: f.q, answer: f.a })),
  });
  const faqs = faqsCol.rows;

  const initials = (name) =>
    (name || 'S')
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((p) => p[0].toUpperCase())
      .join('');

  return (
    <div className="min-h-screen flex flex-col bg-white text-neutral-900 relative">
      <InlineEditLayer enabled={editMode} />
      {/* 1. Slim utility strip — phone + email + admission session (same on every theme) */}
      {sectionOn(controls, 'header_bar') && (
        <SiteTopBar w={w} slug={slug} siteBase={siteBase} qs={qs} pal={pal} />
      )}

      {/* 2. Clean White Sticky Navbar */}
      <header className="sticky top-0 z-50 bg-white/95 backdrop-blur border-b border-neutral-200 shadow-sm">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 h-14 flex items-center justify-between gap-4">
          <Link to={`${base}${qs}`} className="flex items-center gap-2.5 min-w-0 shrink-0">
            {w.logo_url ? (
              <img
                src={resolveMediaUrl(w.logo_url)}
                {...edImg('logo_url')}
                alt={w.brand_name}
                className="w-8 h-8 rounded-full object-contain"
              />
            ) : (
              <span
                {...edLogo()}
                className="w-8 h-8 rounded-full flex items-center justify-center text-white text-[10px] font-black shrink-0"
                style={{ backgroundColor: pal.s600 }}
              >
                {initials(w.brand_name)}
              </span>
            )}
            <span className="font-black text-xs sm:text-sm uppercase tracking-wide truncate max-w-[170px] sm:max-w-[260px]" style={{ color: pal.s700 }}>
              {ed('brand_name', w.brand_name)}
            </span>
          </Link>

          <nav className="hidden md:flex items-center gap-6">
            {nav.map((l) => {
              const active = activePage === l.id;
              return l.id === 'notices' ? (
                <NavNoticePill key={l.id} to={l.to} id={l.id} label={tn(controls, l.id, l.label)} active={active} color={pal.s600} />
              ) : (
                <Link
                  key={l.id}
                  to={l.to}
                  className="text-xs font-semibold whitespace-nowrap transition"
                  style={active ? { color: pal.s600, fontWeight: 700 } : { color: '#374151' }}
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
              className="md:hidden p-2 -mr-1 shrink-0"
              style={{ color: pal.s600 }}
              aria-label="Open menu"
            >
              <Menu className="w-5 h-5" />
            </button>
          </div>
        </div>
      </header>

      {/* Mobile Drawer */}
      {mobileMenu && (
        <div className="fixed inset-0 z-[60] md:hidden bg-black/50 flex justify-end">
          <div className="w-72 bg-white h-full p-5 flex flex-col justify-between shadow-2xl">
            <div className="space-y-4">
              <div className="flex items-center justify-between pb-3 border-b border-neutral-100">
                <span className="font-bold text-xs uppercase truncate" style={{ color: pal.s600 }}>{ed('brand_name', w.brand_name)}</span>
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
                  <Link
                    key={l.id}
                    to={l.to}
                    onClick={() => setMobileMenu(false)}
                    className="px-3 py-2 text-sm font-semibold text-neutral-700"
                    style={activePage === l.id ? { color: pal.s600 } : undefined}
                  >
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
                className="block w-full py-2.5 rounded-lg text-center text-white text-xs font-bold"
                style={{ backgroundColor: pal.s600 }}
              >
                {t(controls, 'btn_admission', 'Admissions')} {et(controls, 'admission_session', admissionSession(w))}
              </Link>
              <NavLoginButton
                to="/login"
                color={pal.s600}
                controls={controls}
                onClick={() => setMobileMenu(false)}
                className="w-full py-2.5 justify-center"
              />
            </div>
          </div>
        </div>
      )}

      {/* Right Sticky "Need Help!" Tab + Bottom WhatsApp Pill (Orchids Style) */}
      {activePage !== 'contact' && (
        <Link
          to={`${base}/contact${qs}`}
          className="fixed right-0 top-1/2 -translate-y-1/2 z-40 text-white text-[11px] font-bold px-2.5 py-4 rounded-l-lg shadow-lg hover:opacity-95"
          style={{ backgroundColor: pal.s600, writingMode: 'vertical-rl' }}
        >
          {t(controls, 'btn_need_help', 'Need Help!')}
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
          {t(controls, 'btn_chat_us', 'Chat with us')}
        </a>
      )}

      {/* ================= PAGE CONTENT ================= */}
      <main className="flex-1">
        {activePage === 'home' && (
          <>
            {/* HERO BANNER WITH INLINE LIVE ADMISSIONS CARD */}
            {sectionOn(controls, 'hero') && (
            <section className="bg-gradient-to-r from-[#fbf5ee] via-[#fdfaf6] to-[#f8efe6] border-b border-neutral-200/70">
              <div className="max-w-7xl mx-auto px-4 sm:px-6 py-10 lg:py-12 grid grid-cols-1 lg:grid-cols-12 gap-8 items-center">
                {/* Left Showcase & Highlight */}
                <div className="lg:col-span-7 grid grid-cols-1 sm:grid-cols-12 gap-6 items-center">
                  <div className="sm:col-span-6 rounded-2xl overflow-hidden shadow-md border border-white bg-white">
                    <img
                      src={imgs.admissions}
                      {...edImg('theme_images.admissions')}
                      onError={onMediaError('admissions')}
                      alt={w.brand_name}
                      className="w-full h-64 sm:h-72 object-cover"
                    />
                  </div>
                  <div className="sm:col-span-6 space-y-3 text-center sm:text-left">
                    <p className="text-xs font-extrabold uppercase tracking-widest" style={{ color: pal.s600 }}>
                      {t(controls, 'hero_kicker', 'The School of Champions')}
                    </p>
                    <h1 className="text-2xl sm:text-3xl font-black leading-tight text-neutral-900">
                      {ed('hero_title', w.hero_title || `Empowering Every Student at ${w.brand_name}`)}
                    </h1>
                    <p className="text-xs font-bold uppercase tracking-wide" style={{ color: pal.s700 }}>
                      {et(controls, 'hero_stats_line', `${w.years_excellence || '15+ Years of Academic Excellence'} · ${w.classes_offered || 'Nursery to Class XII'}`)}
                    </p>
                  </div>
                </div>

                {/* Right Soft Blush Admissions Open Quick Form */}
                <div className="lg:col-span-5">
                  <div className="rounded-2xl bg-[#fdecef] border border-[#f5c7d0] shadow-xl p-5 space-y-3.5">
                    <div className="flex items-center justify-between gap-2 flex-wrap">
                      <span className="text-sm font-extrabold" style={{ color: pal.s600 }}>
                        {t(controls, 'admission_form_kicker', 'Admissions Open for')}
                      </span>
                      <span
                        className="px-3 py-0.5 rounded-full bg-white text-xs font-bold border"
                        style={{ color: pal.s600, borderColor: pal.s600 }}
                      >
                        {et(controls, 'admission_session', admissionSession(w))}
                      </span>
                    </div>

                    {quickDone ? (
                      <EnquirySubmitSuccess
                        title={t(controls, 'adm_success_title', 'Enquiry received')}
                        message={quickDoneMessage}
                        note={t(controls, 'adm_success_note', 'Our team will reach out to you shortly.')}
                        primaryColor={pal.s600}
                        onSendAnother={() => {
                          setQuickDone(false);
                          setQuickDoneMessage('');
                        }}
                        sendAnotherLabel={t(controls, 'btn_submit_another', 'Submit another enquiry')}
                      />
                    ) : (
                      <form noValidate onSubmit={submitQuickHeroForm} className="lead-form-surface space-y-2.5 text-slate-900">
                        <EnquirySubmitErrorBanner message={quickFormError} />
                        <div>
                          <label className="block text-[11px] font-bold text-neutral-700 mb-0.5">{t(controls, 'form_name', 'Your Name *')}</label>
                          <input
                            {...enquiryFieldAttrs.name}
                            value={admInquiry?.name || ''}
                            onChange={(e) => setAdmInquiry?.({ ...admInquiry, name: e.target.value })}
                            className="w-full px-3 py-2 text-xs bg-white border border-neutral-200 rounded-lg focus:outline-none"
                          />
                        </div>
                        <div>
                          <label className="block text-[11px] font-bold text-neutral-700 mb-0.5">{t(controls, 'form_phone', 'Phone / Mobile Number *')}</label>
                          <input
                            {...enquiryFieldAttrs.phone}
                            value={admInquiry?.phone || ''}
                            onChange={(e) =>
                              setAdmInquiry?.({ ...admInquiry, phone: sanitizePhoneInput(e.target.value) })
                            }
                            className="w-full px-3 py-2 text-xs text-slate-900 bg-white border border-neutral-200 rounded-lg focus:outline-none"
                          />
                        </div>
                        <div>
                          <label className="block text-[11px] font-bold text-neutral-700 mb-0.5">{requiredMark(t(controls, 'form_email', 'Email *'))}</label>
                          <input
                            {...enquiryFieldAttrs.email}
                            value={admInquiry?.email || ''}
                            onChange={(e) => setAdmInquiry?.({ ...admInquiry, email: e.target.value })}
                            className="w-full px-3 py-2 text-xs text-slate-900 bg-white border border-neutral-200 rounded-lg focus:outline-none"
                          />
                        </div>
                        <div>
                          <label className="block text-[11px] font-bold text-neutral-700 mb-0.5">
                            {requiredMark(t(controls, 'form_inquiry', 'Your Inquiry'))}
                          </label>
                          <textarea
                            {...enquiryFieldAttrs.message}
                            rows={3}
                            value={admInquiry?.message || ''}
                            onChange={(e) => setAdmInquiry?.({ ...admInquiry, message: e.target.value })}
                            placeholder={requiredMark(
                              t(controls, 'form_inquiry_placeholder', inquiryPlaceholder(controls)),
                            )}
                            className="w-full px-3 py-2 text-xs bg-white border border-neutral-200 rounded-lg focus:outline-none"
                          />
                        </div>
                        <button
                          type="submit"
                          disabled={sendingQuick}
                          className="w-full py-2.5 rounded-lg text-white text-xs font-extrabold tracking-wide shadow-sm disabled:opacity-50"
                          style={{ backgroundColor: pal.s600 }}
                        >
                          {sendingQuick ? t(controls, 'btn_sending', 'Submitting...') : t(controls, 'btn_submit_inquiry', 'Submit Inquiry')}
                        </button>
                      </form>
                    )}
                  </div>
                </div>
              </div>
            </section>
            )}

            {/* CENTERED INTRODUCTION BLOCK */}
            {sectionOn(controls, 'intro_block') && (
            <section className="max-w-5xl mx-auto px-5 py-12 text-center space-y-4">
              <h2 className="text-xl sm:text-2xl font-extrabold text-neutral-900">
                {et(controls, 'intro_title', `Best ${boardShort} School in ${w.city || 'India'} — ${w.brand_name}`)}
              </h2>
              <p className="text-xs sm:text-sm text-neutral-600 leading-7 text-left sm:text-center max-w-4xl mx-auto">
                {ed('about_description', w.about_description, 'longtext')}
              </p>
              {w.hero_subtitle && (
                <p className="text-xs sm:text-sm text-neutral-600 leading-7 text-left sm:text-center max-w-4xl mx-auto">
                  {ed('hero_subtitle', w.hero_subtitle, 'longtext')}
                </p>
              )}
            </section>
            )}

            {/* TRUSTED BY PARENTS — BOLD BLACK SPLIT BANNER */}
            {sectionOn(controls, 'trusted_banner') && (
            <section className="bg-black text-white">
              <div className="max-w-7xl mx-auto px-5 sm:px-8 grid grid-cols-1 lg:grid-cols-12 items-center gap-8">
                <div className="lg:col-span-5 py-12 space-y-4">
                  <h2 className="text-3xl sm:text-4xl font-black uppercase leading-tight tracking-tight">
                    {t(controls, 'trusted_title_1', 'TRUSTED BY PARENTS')}
                    <br />
                    {t(controls, 'trusted_title_2', 'NATIONWIDE')}
                  </h2>
                  <p className="text-xs sm:text-sm text-neutral-300 leading-relaxed">
                    {et(
                      controls,
                      'trusted_body',
                      `${w.brand_name} combines ${w.years_excellence || 'proven academic excellence'} with future-ready classrooms and holistic mentorship.`
                    )}
                  </p>
                  <Link
                    to={`${base}/admissions${qs}`}
                    className="inline-flex items-center gap-1.5 px-5 py-2.5 rounded-lg text-white text-xs font-bold hover:opacity-90"
                    style={{ backgroundColor: pal.s600 }}
                  >
                    {t(controls, 'hero_cta_secondary', 'Enquire Now')} <ChevronRight className="w-4 h-4" />
                  </Link>
                </div>
                <div className="lg:col-span-7 relative h-64 sm:h-80 overflow-hidden">
                  <img
                    src={imgs.classroom}
                    {...edImg('theme_images.classroom')}
                    onError={onMediaError('classroom')}
                    alt="Campus Experience"
                    className="w-full h-full object-cover"
                  />
                  <div
                    className="absolute bottom-5 left-5 px-5 py-3 text-white shadow-lg max-w-xs"
                    style={{ backgroundColor: `${pal.s600}e6` }}
                  >
                    <p className="text-xs sm:text-sm font-bold leading-snug">
                      {et(controls, 'trusted_visual_caption', `Explore the ${w.brand_name} Experience Designed to Create Champions`)}
                    </p>
                  </div>
                </div>
              </div>
            </section>
            )}

            {/* EXPLORE OUR CAMPUS CARD (Orchids Branch Card Style) */}
            {sectionOn(controls, 'campus_explore') && (
            <section className="max-w-5xl mx-auto px-5 py-14 space-y-6">
              <div className="text-center space-y-2">
                <h2 className="text-xl sm:text-2xl font-extrabold text-neutral-900">
                  {et(controls, 'campus_explore_title', `Explore Our Campus${w.city ? ` in ${w.city}` : ''}`)}
                </h2>
                <div className="inline-block px-6 py-1.5 rounded-md text-white text-xs font-bold" style={{ backgroundColor: pal.s600 }}>
                  {et(controls, 'campus_branch_badge', w.board || 'All Grades')}
                </div>
              </div>

              <div className="bg-white rounded-2xl border border-neutral-200 shadow-md overflow-hidden">
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-1.5 p-2 bg-neutral-50">
                  <img src={imgs.hero_campus} {...edImg('theme_images.hero_campus')} onError={onMediaError('hero_campus')} alt="Campus" className="w-full h-44 object-cover rounded-xl" />
                  <img src={imgs.stats_banner} {...edImg('theme_images.stats_banner')} onError={onMediaError('stats_banner')} alt="Academic Block" className="w-full h-44 object-cover rounded-xl" />
                  <img src={imgs.campus_life} {...edImg('theme_images.campus_life')} onError={onMediaError('campus_life')} alt="Learning Studio" className="w-full h-44 object-cover rounded-xl" />
                </div>

                <div className="p-6 space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <h3 className="text-base sm:text-lg font-extrabold" style={{ color: pal.s600 }}>
                        {et(controls, 'campus_branch_title', `${w.brand_name}${w.city ? `, ${w.city}` : ''}`)}
                      </h3>
                      {w.address && <p className="text-xs text-neutral-500 mt-0.5">{ed('address', w.address)}</p>}
                    </div>
                    <div className="flex items-center gap-2">
                      <Link
                        to={`${base}/admissions${qs}`}
                        className="px-5 py-2.5 rounded-lg text-white text-xs font-bold"
                        style={{ backgroundColor: pal.s600 }}
                      >
                        {t(controls, 'btn_apply_now', 'Apply now')}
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
                      <span className="block text-xs font-bold text-neutral-800">{t(controls, 'grades_label', 'Grades')}</span>
                      <span className="text-xs font-semibold" style={{ color: pal.s600 }}>
                        {et(controls, 'grades_value', w.classes_offered || 'Pre-Nursery – Grade XII')}
                      </span>
                    </div>
                    <div className="sm:border-l sm:border-neutral-200">
                      <span className="block text-xs font-bold text-neutral-800">{t(controls, 'timings_label', 'School Timings')}</span>
                      <span className="text-xs font-semibold" style={{ color: pal.s600 }}>
                        {et(controls, 'timings_value', w.school_hours || '08:00 AM – 02:30 PM')}
                      </span>
                    </div>
                  </div>
                </div>
              </div>
            </section>
            )}

            {/* INTERACTIVE LEARNING — 2x2 CRIMSON-BORDERED LAB CARDS */}
            {sectionOn(controls, 'labs') && labCards.length > 0 && (
              <section className="max-w-6xl mx-auto px-5 py-10 space-y-6">
                <div className="text-center max-w-3xl mx-auto space-y-2">
                  <h2 className="text-xl sm:text-2xl font-extrabold text-neutral-900">
                    {et(controls, 'labs_title', `Interactive Learning at ${w.brand_name}`)}
                  </h2>
                  <p className="text-xs sm:text-sm text-neutral-600 leading-relaxed">
                    {et(controls, 'labs_sub', 'Hands-on learning across modern classrooms, STEM labs, sports, and creative studios.')}
                  </p>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-5">
                  {labCards.map((prog, idx) => (
                    <Link
                      key={idx}
                      to={`${base}/academics${qs}`}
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
                        <span className="text-xs font-extrabold truncate">{ed(`programs.${idx}.title`, prog.title)}</span>
                      </div>
                    </Link>
                  ))}
                </div>
              </section>
            )}

            {/* PARENT & STUDENT REVIEWS — public reviews + write-a-review */}
            {sectionOn(controls, 'reviews') && (
              <ReviewsSection
                slug={slug}
                reviews={Array.isArray(w.reviews) && w.reviews.length ? w.reviews : reviewCards.map((r, i) => ({ id: `g-${i}`, name: r.student_name, role: r.class_or_batch, rating: 5, message: r.quote }))}
                summary={w.review_summary}
                reviewLabel={w.review_label || 'Parents & Students'}
                controls={controls}
                heading={`${w.brand_name} Reviews by Parents & Students`}
                subheading="Real stories from our school community."
                primary={pal.s600}
                accent={pal.s400 || '#f59e0b'}
                ink="#171717"
                radius="16px"
              />
            )}

            {/* FREQUENTLY ASKED QUESTIONS (CRIMSON DIVIDER ACCORDION) */}
            {sectionOn(controls, 'faq') && (
            <section className="max-w-5xl mx-auto px-5 py-12 space-y-6">
              <h2 className="text-xl sm:text-2xl font-extrabold text-neutral-900 text-center">
                {et(controls, 'faq_title', 'Frequently Asked Questions')}
              </h2>
              <div className="border-t" style={{ borderColor: `${pal.s600}40` }}>
                {faqs.map((item, idx) => ({ item, idx })).filter(({ idx }) => !faqsCol.isRowHidden(idx)).map(({ item, idx }) => {
                  const isOpen = openFaq === idx;
                  return (
                    <div key={idx} className="relative group border-b" style={{ borderColor: `${pal.s600}40` }}>
                      {faqsCol.tools(idx)}
                      <button
                        type="button"
                        onClick={() => setOpenFaq(isOpen ? -1 : idx)}
                        className="w-full py-4 flex items-center justify-between gap-4 text-left"
                      >
                        <span className="text-xs sm:text-sm font-semibold text-neutral-900">
                          {ed(`theme_controls.collections.faqs.${idx}.question`, item.question)}
                        </span>
                        <ChevronDown
                          className={`w-4 h-4 shrink-0 transition-transform ${isOpen ? 'rotate-180' : ''}`}
                          style={{ color: pal.s600 }}
                        />
                      </button>
                      {isOpen && (
                        <p className="pb-4 text-xs sm:text-sm text-neutral-600 leading-relaxed">
                          {ed(`theme_controls.collections.faqs.${idx}.answer`, item.answer, 'longtext')}
                        </p>
                      )}
                    </div>
                  );
                })}
                {faqsCol.addTile('w-full')}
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
            <div className="rounded-2xl text-white p-7" style={{ backgroundColor: pal.s600 }}>
              <p className="text-xs font-bold uppercase tracking-wider text-white/80">
                {et(controls, 'admissions_kicker', `Session ${admissionSession(w)} · ${w.admissions_open ? 'Admissions Open' : 'Closed'}`)}
              </p>
              <h1 className="text-2xl sm:text-3xl font-black mt-1">{t(controls, 'online_admission_application', 'Online Admission Application')}</h1>
              {w.classes_offered && <p className="text-xs text-white/85 mt-1">{et(controls, 'classes_offered', w.classes_offered)}</p>}
            </div>

            {w.admissions_open && sectionOn(controls, 'admission_form') ? (
              admInquiryDone ? (
                <div id="enquiry-form" className="bg-white rounded-2xl border border-neutral-200 p-6 sm:p-8">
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
              <form id="enquiry-form" onSubmit={handleAdmissionInquirySubmit} className="bg-white rounded-2xl border border-neutral-200 p-6 sm:p-8 space-y-4">
                <EnquirySubmitErrorBanner message={admInquiryFormError} />
                <div className="grid grid-cols-1 gap-4">
                  <div>
                    <label className="block text-xs font-semibold text-neutral-600 mb-1">{t(controls, 'form_name', 'Your Name *')}</label>
                    <input
                      {...enquiryFieldAttrs.name}
                      value={admInquiry.name}
                      onChange={(e) => setAdmInquiry({ ...admInquiry, name: e.target.value })}
                      className="w-full px-3 py-2.5 text-sm border border-neutral-300 rounded-lg"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-neutral-600 mb-1">{t(controls, 'form_phone', 'Phone / Mobile Number *')}</label>
                    <input
                      {...enquiryFieldAttrs.phone}
                      value={admInquiry.phone}
                      onChange={(e) => setAdmInquiry({ ...admInquiry, phone: e.target.value })}
                      className="w-full px-3 py-2.5 text-sm border border-neutral-300 rounded-lg"
                    />
                  </div>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-neutral-600 mb-1">{requiredMark(t(controls, 'form_email', 'Email *'))}</label>
                  <input
                    {...enquiryFieldAttrs.email}
                    value={admInquiry.email || ''}
                    onChange={(e) => setAdmInquiry({ ...admInquiry, email: e.target.value })}
                    className="w-full px-3 py-2.5 text-sm border border-neutral-300 rounded-lg"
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
                    className="w-full px-3 py-2.5 text-sm border border-neutral-300 rounded-lg"
                  />
                </div>
                <button
                  type="submit"
                  disabled={sendingAdmInquiry}
                  className="inline-flex items-center gap-2 px-6 py-3 rounded-lg text-white text-xs font-bold disabled:opacity-50"
                  style={{ backgroundColor: pal.s600 }}
                >
                  <Send className="w-4 h-4" />
                  {sendingAdmInquiry ? t(controls, 'btn_sending', 'Submitting...') : t(controls, 'btn_submit_inquiry', 'Submit Inquiry')}
                </button>
              </form>
              )
            ) : (
              <div className="rounded-2xl border border-neutral-200 p-8 text-center text-sm text-neutral-600">
                {t(controls, 'adm_closed_note', 'Admissions are currently closed.')} {w.phone && <strong>{w.phone}</strong>}
              </div>
            )}
          </section>
        )}

        {/* -------- SUBPAGE: ACADEMICS -------- */}
        {activePage === 'academics' && (
          <section className="max-w-6xl mx-auto px-5 py-12 space-y-6">
            <div className="rounded-2xl text-white p-7" style={{ backgroundColor: pal.s600 }}>
              <h1 className="text-2xl sm:text-3xl font-black">{t(controls, 'curriculum_page_title', 'Curriculum & Programs')}</h1>
              {w.classes_offered && <p className="text-xs text-white/85 mt-1">{w.classes_offered}</p>}
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
              {(w.programs || []).map((p, idx) => (
                <div key={idx} className="rounded-2xl border border-neutral-200 p-6 bg-white space-y-2">
                  <span className="text-xs font-black" style={{ color: pal.s600 }}>0{idx + 1}</span>
                  <h2 className="text-base font-bold text-neutral-900">{ed(`programs.${idx}.title`, p.title)}</h2>
                  <p className="text-xs text-neutral-600 leading-relaxed">{ed(`programs.${idx}.description`, p.description, 'longtext')}</p>
                </div>
              ))}
            </div>
          </section>
        )}

        {/* -------- SUBPAGE: GALLERY -------- */}
        {activePage === 'gallery' && (
          <section className="max-w-6xl mx-auto px-5 py-12 space-y-6">
            <div className="rounded-2xl text-white p-7" style={{ backgroundColor: pal.s600 }}>
              <h1 className="text-2xl sm:text-3xl font-black">{ts(controls, 'site_gallery_title', 'Campus Life & Achievers')}</h1>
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
              radius={16}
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
                <article key={idx} className="rounded-2xl border border-neutral-200 overflow-hidden bg-white flex flex-col">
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
                    <span className="text-[10px] font-bold uppercase" style={{ color: pal.s600 }}>{g.category}</span>
                    <h2 className="text-sm font-bold text-neutral-900">{g.student_name}</h2>
                    {g.achievement && <p className="text-xs font-semibold text-neutral-700">{g.achievement}</p>}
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
            <div className="rounded-2xl text-white p-7" style={{ backgroundColor: pal.s600 }}>
              <h1 className="text-2xl sm:text-3xl font-black">{ed('about_title', w.about_title || `About ${w.brand_name}`)}</h1>
            </div>
            <p className="text-sm text-neutral-700 leading-7">{ed('about_description', w.about_description, 'longtext')}</p>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 text-xs">
              <div className="p-4 rounded-xl border border-neutral-200"><span className="text-neutral-500 block">{t(controls, 'board_label', 'Board')}</span><strong className="mt-1 block">{w.board || txt(controls, 'board_label_fallback', 'CBSE')}</strong></div>
              <div className="p-4 rounded-xl border border-neutral-200"><span className="text-neutral-500 block">{t(controls, 'affiliation_label', 'Affiliation No.')}</span><strong className="mt-1 block">{w.affiliation_no || txt(controls, 'verified_label', 'Verified')}</strong></div>
              <div className="p-4 rounded-xl border border-neutral-200"><span className="text-neutral-500 block">{t(controls, 'school_code_label', 'School Code')}</span><strong className="mt-1 block">{w.school_code || txt(controls, 'verified_label', 'Verified')}</strong></div>
            </div>
            {(w.principal_message || w.leader_name) && (
              <div className="rounded-2xl p-7 bg-black text-white grid sm:grid-cols-[auto,1fr] gap-5 items-start">
                {w.leader_photo_url && (
                  <img
                    src={resolveMediaUrl(w.leader_photo_url)}
                    {...edImg('leader_photo_url')}
                    onError={onMediaError('leader')}
                    alt={w.leader_name || w.principal_name || 'Leader'}
                    className="w-24 h-24 rounded-full object-cover ring-2 ring-white/30"
                  />
                )}
                <div className="space-y-2">
                  <p className="text-xs font-bold uppercase tracking-wider text-neutral-400">
                    {w.leader_designation ? `${w.leader_designation}'s Message` : txt(controls, 'principal_message_title', "Principal's Message")}
                  </p>
                  {w.principal_message && <p className="text-base italic leading-relaxed">"{ed('principal_message', w.principal_message, 'longtext')}"</p>}
                  {w.leader_quote && <p className="text-xs font-semibold text-neutral-300">{ed('leader_quote', w.leader_quote)}</p>}
                  {(w.leader_name || w.principal_name) && (
                    <p className="text-xs font-bold pt-1">
                      — {ed('leader_name', w.leader_name || w.principal_name)}
                      {w.leader_experience ? ` · ${ed('leader_experience', w.leader_experience)}` : ''}
                    </p>
                  )}
                </div>
              </div>
            )}
          </section>
        )}

        {/* -------- SUBPAGE: CONTACT (details + map only, no form) -------- */}
        {activePage === 'contact' && (
          <section className="max-w-5xl mx-auto px-5 py-12 space-y-6">
            <div className="rounded-2xl text-white p-7" style={{ backgroundColor: pal.s600 }}>
              <h1 className="text-2xl sm:text-3xl font-black">{t(controls, 'contact_title', 'Contact Campus')}</h1>
              <p className="text-xs text-white/85 mt-1">{t(controls, 'contact_subtitle', 'Reach out to our campus office for visits, admissions or general queries.')}</p>
            </div>

            {sectionOn(controls, 'contact_page') && (
            <div className="rounded-2xl border border-neutral-200 p-6 space-y-3 text-sm text-neutral-700">
              {w.address && <p className="flex items-start gap-2"><MapPin className="w-4 h-4 shrink-0 mt-0.5" style={{ color: pal.s600 }} /> <span>{ed('address', w.address)}</span></p>}
              {w.phone && <p className="flex items-center gap-2"><Phone className="w-4 h-4 shrink-0" style={{ color: pal.s600 }} /> <a href={`tel:${w.phone}`} className="hover:underline">{ed('phone', w.phone)}</a></p>}
              {w.whatsapp && <p className="flex items-center gap-2"><MessageCircle className="w-4 h-4 shrink-0" style={{ color: pal.s600 }} /> <a href={waHref} target="_blank" rel="noreferrer" className="hover:underline">{ed('whatsapp', w.whatsapp)}</a></p>}
              {w.email && <p className="flex items-center gap-2"><Mail className="w-4 h-4 shrink-0" style={{ color: pal.s600 }} /> <a href={`mailto:${w.email}`} className="hover:underline">{ed('email', w.email)}</a></p>}
              {w.school_hours && <p className="flex items-center gap-2"><Clock className="w-4 h-4 shrink-0" style={{ color: pal.s600 }} /> <span>{ed('school_hours', w.school_hours)}</span></p>}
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

      {/* Client-added sections (Add → Section in the visual editor) */}
      {!customPage && <PageBlocks w={w} pal={pal} page={activePage} />}

      {/* Footer — same links & labels on every theme */}
      {sectionOn(controls, 'footer') && (
        <SiteFooter w={w} slug={slug} siteBase={siteBase} qs={qs} pal={pal} waHref={waHref} nav={nav} variant="dark" />
      )}
    </div>
  );
}

