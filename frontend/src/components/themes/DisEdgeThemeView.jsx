import GalleryShowcase from '../GalleryShowcase';
import NoticeBoard from './NoticeBoard';
import SiteFooter from './SiteFooter';
import SiteTopBar from './SiteTopBar';
import NavNoticePill from './NavNoticePill';
import NavLoginButton from './NavLoginButton';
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
import { readableOn, withAlpha } from '../../lib/colorSafe';
import { siteNav } from '../../lib/siteNav';
import { siteCopy } from '../../lib/siteCategoryCopy';
import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import {
  ArrowUp,
  ArrowUpRight,
  Building2,
  CheckCircle2,
  Clock,
  GraduationCap,
  Mail,
  MapPin,
  Menu,
  MessageCircle,
  Phone,
  Send,
  User,
  X,
} from 'lucide-react';
import { resolveMediaUrl } from '../../api/client';
import useSiteInlineEdit from './useSiteInlineEdit';
import InlineEditLayer from './InlineEditLayer';
import CustomBlocks, { PageBlocks } from './CustomBlocks';
import CustomPageView from './CustomPageView';
import { getThemeImages } from '../../lib/themeImages';
import SocialLinks from './SocialLinks';
import EnquirySubmitSuccess, { EnquirySubmitErrorBanner } from './EnquiryFormFeedback';
import ContactLeadForm from './ContactLeadForm';
import { enquiryFieldAttrs } from '../../lib/enquiryFormValidation';

const CLASSES = [
  'Nursery', 'LKG', 'UKG', 'Class I', 'Class II', 'Class III', 'Class IV', 'Class V',
  'Class VI', 'Class VII', 'Class VIII', 'Class IX', 'Class X', 'Class XI (Science)',
  'Class XI (Commerce)', 'Class XI (Humanities)', 'Class XII',
];

const AMBER_BG = '#ea9c46';
// The warm amber band is light: white copy on it disappears, so pick the ink
// that actually reads and keep the designed amber surface untouched.
const AMBER_INK = readableOn(AMBER_BG);
const AMBER_SOFT = withAlpha(AMBER_INK, 0.85);

export default function DisEdgeThemeView({
  slug,
  qs,
  siteBase,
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
  const imgs = getThemeImages(w);

  // Super Admin → Client Control → Edit Theme (content controls)
  const controls = getThemeControls(w);
  const { editMode, ed, edImg, edLogo, t, ts, tn, et, icon, coll } = useSiteInlineEdit(w);
  const copy = siteCopy(w?.category || w?.business_category || w?.theme_category || 'school');
  const home = siteBase || (slug ? `/${sitePrefixKey || 'school'}/${slug}` : '');

  const CAMPUS_LIFE_CARDS = [
    { title: t(controls, 'campus_card_1', copy.edu ? 'Community Events' : copy.galleryItemPlural), image: imgs.classroom, slot: 'classroom' },
    { title: t(controls, 'campus_card_2', copy.edu ? 'Cultural Events' : copy.servicesPlural), image: imgs.campus_life, slot: 'campus_life' },
    { title: t(controls, 'campus_card_3', copy.edu ? 'Sports Arena' : copy.gallery), image: imgs.hero_campus, slot: 'hero_campus' },
  ];

  const nav = siteNav(controls, slug, qs, sitePrefixKey, siteBase);
  const isPlainGallery = plainGallery(controls);
  // Programme cards are a repeatable group: add / remove / reorder from the
  // editor writes the tenant's own `programs` column.
  const programmesCol = coll({
    group: 'programmes',
    path: 'programs',
    defaults: Array.isArray(w.programs) ? w.programs : [],
  });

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

  return (
    <div className="min-h-screen flex flex-col bg-white text-neutral-800 relative">
      <InlineEditLayer enabled={editMode} />
      {/* 1. Deep Navy Top Utility Bar — same content on every theme */}
      {sectionOn(controls, 'header_bar') && (
        <SiteTopBar w={w} slug={slug} siteBase={home} qs={qs} pal={pal} />
      )}

      {/* 2. Institutional Soft-White Sticky Navbar */}
      <header className="sticky top-0 z-50 bg-[#f4f5f7]/95 backdrop-blur border-b border-neutral-200 shadow-sm">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 py-3 flex items-center justify-between gap-4">
          <Link to={`${home}${qs}`} className="flex items-center gap-3 min-w-0">
            <div className="w-11 h-11 rounded-full bg-white border-2 border-[#1c7c54] flex items-center justify-center shrink-0 overflow-hidden shadow-sm">
              {w.logo_url ? (
                <img src={resolveMediaUrl(w.logo_url)} {...edImg('logo_url')} alt={w.brand_name} className="w-full h-full object-contain p-1" />
              ) : (
                icon('logo_mark', GraduationCap, 'w-5 h-5 text-[#1c7c54]')
              )}
            </div>
            <div className="min-w-0">
              <span className="block font-serif font-bold text-base sm:text-lg text-[#1c7c54] leading-tight truncate max-w-[240px] sm:max-w-[340px]">
                {ed('brand_name', w.brand_name)}
              </span>
            </div>
          </Link>

          <nav className="hidden lg:flex items-center gap-6">
            {nav.map((l) => {
              const active = activePage === l.id;
              return l.id === 'notices' ? (
                <NavNoticePill key={l.id} to={l.to} id={l.id} label={tn(controls, l.id, l.label)} active={active} color="#1c7c54" />
              ) : (
                <Link
                  key={l.id}
                  to={l.to}
                  className="text-[11px] font-bold uppercase tracking-wider whitespace-nowrap transition"
                  style={active ? { color: '#1c7c54' } : { color: '#374151' }}
                >
                  {tn(controls, l.id, l.label)}
                </Link>
              );
            })}
          </nav>

          <div className="flex items-center gap-2">
            <NavLoginButton
              to="/login"
              color="#1c7c54"
              controls={controls}
              size="sm"
              className="hidden sm:inline-flex"
            />
            <button
              type="button"
              onClick={() => setMobileMenu(true)}
              className="lg:hidden p-2 text-[#9b0c29]"
              aria-label="Open menu"
            >
              <Menu className="w-6 h-6" />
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
                <span className="font-serif font-bold text-sm text-[#1c7c54] truncate">{ed('brand_name', w.brand_name)}</span>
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
                      color="#1c7c54"
                      size="sm"
                      onClick={() => setMobileMenu(false)}
                      className="self-start mt-1"
                    />
                  ) : (
                  <Link
                    key={l.id}
                    to={l.to}
                    onClick={() => setMobileMenu(false)}
                    className="px-3 py-2 text-xs font-bold uppercase tracking-wider text-neutral-700"
                  >
                    {tn(controls, l.id, l.label)}
                  </Link>
                  )
                ))}
              </div>
            </div>
            <div className="space-y-2">
              <Link
                to={`${home}/admissions${qs}`}
                onClick={() => setMobileMenu(false)}
                className="block w-full py-2.5 rounded-full bg-[#f5b82e] text-neutral-900 text-center text-xs font-bold"
              >
                {t(controls, 'btn_admission', 'Admissions')} {et(controls, 'admission_session', admissionSession(w))}
              </Link>
              <NavLoginButton
                to="/login"
                color="#1c7c54"
                controls={controls}
                onClick={() => setMobileMenu(false)}
                className="w-full py-2.5 justify-center"
              />
            </div>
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
                {...edImg('theme_images.hero_campus')}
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
                    {t(controls, 'hero_board_line', copy.edu ? `${w.board || 'Global Education'} · ${w.years_excellence || 'Academic Excellence'}` : (w.tagline || copy.heroPlaceholder))}
                  </p>
                  <h1 className="font-serif text-2xl sm:text-4xl font-bold leading-tight">
                    {ed('hero_title', w.hero_title || (copy.edu ? `Shaping Global Citizens at ${w.brand_name}` : copy.heroPlaceholder))}
                  </h1>
                  <p className="text-xs sm:text-sm text-white/90 leading-relaxed max-w-2xl">
                    {ed('about_description', w.about_description || w.hero_subtitle, 'longtext')}
                  </p>
                  <div className="pt-2 flex flex-wrap items-center gap-3">
                    <Link
                      to={`${home}/admissions${qs}`}
                      className="inline-flex items-center gap-1.5 px-5 py-2.5 rounded-full bg-[#0d2d52] text-white text-xs font-bold hover:opacity-90"
                    >
                      {t(controls, 'hero_cta_primary', copy.edu ? `Apply for ${admissionSession(w)}` : copy.admissions)} <ArrowUpRight className="w-4 h-4" />
                    </Link>
                    <Link
                      to={`${home}/about${qs}`}
                      className="inline-flex items-center gap-1 text-xs font-bold underline underline-offset-4 text-white"
                    >
                      {t(controls, 'hero_cta_secondary', 'Read About Us')}
                    </Link>
                  </div>
                </div>
              </div>
            </section>
            )}

            {/* WARM AMBER "CAMPUS LIFE" EDITORIAL SECTION (Screenshot 1) */}
            {sectionOn(controls, 'campus_life') && (
            <section className="bg-[#ea9c46] py-16 sm:py-20 px-4 sm:px-6 mt-4" style={{ color: AMBER_INK }}>
              <div className="max-w-6xl mx-auto space-y-10">
                <div className="flex flex-col sm:flex-row items-center justify-center gap-6 sm:gap-10">
                  <p className="text-xs sm:text-sm max-w-xs leading-relaxed text-center sm:text-left" style={{ color: AMBER_SOFT }}>
                    {t(controls, 'campus_life_intro', copy.edu ? 'Building a vibrant community of creative and accomplished learners ready for the world.' : copy.heroPlaceholder)}
                  </p>
                  <h2 className="font-serif text-4xl sm:text-6xl font-normal leading-[0.95] tracking-tight text-center sm:text-left">
                    {t(controls, 'campus_life_heading_1', 'Campus')}
                    <br />
                    {t(controls, 'campus_life_heading_2', 'Life')}
                  </h2>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-6">
                  {CAMPUS_LIFE_CARDS.map((card, ci) => (
                    <Link
                      key={card.title}
                      to={`${home}/gallery${qs}`}
                      className="group block space-y-3"
                    >
                      <div className="aspect-[16/10] w-full overflow-hidden bg-white/15">
                        <img
                          src={card.image}
                          {...edImg(`theme_images.${card.slot}`)}
                          alt={card.title}
                          className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                        />
                      </div>
                      <span className="inline-flex items-center gap-1.5 font-serif text-base sm:text-lg group-hover:underline underline-offset-4" style={{ color: AMBER_INK }}>
                        {et(controls, `campus_card_${ci + 1}`, card.title)}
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
                      <p className="text-xs font-bold uppercase tracking-widest text-[#ea8f37]">{t(controls, 'academics_kicker', 'Academics')}</p>
                      <h2 className="font-serif text-2xl sm:text-3xl font-bold text-[#0d2d52] mt-1">
                        {ts(controls, 'academics_title', txt(controls, 'academics_heading', 'Academic Wings & Facilities'))}
                      </h2>
                    </div>
                    <Link to={`${home}/academics${qs}`} className="text-xs font-bold text-[#1c7c54] hover:underline">
                      {t(controls, 'academics_cta', 'Explore Academics →')}
                    </Link>
                  </div>
                  <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
                    {(w.programs || []).slice(0, 6).map((p, idx) => (
                      <div key={idx} className="rounded-xl border border-neutral-200 p-5 bg-white space-y-2 hover:border-[#ea9c46] transition">
                        <span className="text-xs font-extrabold text-[#ea8f37]">0{idx + 1}</span>
                        <h3 className="text-sm font-bold text-[#0d2d52]">{ed(`programs.${idx}.title`, p.title)}</h3>
                        <p className="text-xs text-neutral-600 leading-relaxed">{ed(`programs.${idx}.description`, p.description, 'longtext')}</p>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {sectionOn(controls, 'notices') && notices.length > 0 && (
                <div className="rounded-2xl bg-[#f4f5f7] p-6 sm:p-8 space-y-4">
                  <h2 className="font-serif text-xl font-bold text-[#0d2d52]">{ts(controls, 'notices_title', 'Latest Campus Updates')}</h2>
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

              {/* Home gallery + embedded videos — every uploaded item is shown */}
              {sectionOn(controls, 'site_gallery') && (
                <div className="rounded-2xl border border-neutral-200 p-5 sm:p-7 bg-white">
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
                {et(controls, 'admissions_kicker', `Session ${admissionSession(w)} · ${w.admissions_open ? 'Admissions Open' : 'Closed'}`)}
              </p>
              <h1 className="font-serif text-2xl sm:text-3xl font-bold mt-1">{t(controls, 'admissions_page_title', 'Online Admission Form')}</h1>
              {w.classes_offered && <p className="text-xs text-white/80 mt-1">{et(controls, 'classes_offered', w.classes_offered)}</p>}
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
                  className="inline-flex items-center gap-2 px-6 py-3 rounded-full text-white text-xs font-bold disabled:opacity-50"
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
              <h1 className="font-serif text-2xl sm:text-3xl font-bold">{t(controls, 'academics_page_title', 'Academics')}</h1>
              {w.classes_offered && <p className="text-xs text-white/80 mt-1">{et(controls, 'academics_page_classes', w.classes_offered)}</p>}
            </div>
            <div {...programmesCol.attrs} className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
              {programmesCol.rows.map((p, idx) => ({ p, idx })).filter(({ idx }) => !programmesCol.isRowHidden(idx)).map(({ p, idx }) => (
                <div key={idx} className="relative group rounded-xl border border-neutral-200 p-6 bg-white space-y-2">
                  {programmesCol.tools(idx)}
                  <span className="text-xs font-extrabold text-[#ea8f37]">0{idx + 1}</span>
                  <h2 className="text-base font-bold text-[#0d2d52]">{ed(`programs.${idx}.title`, p.title)}</h2>
                  <p className="text-xs text-neutral-600 leading-relaxed">{ed(`programs.${idx}.description`, p.description, 'longtext')}</p>
                </div>
              ))}
              {programmesCol.addTile()}
            </div>
          </section>
        )}

        {/* -------- SUBPAGE: GALLERY / CAMPUS LIFE -------- */}
        {activePage === 'gallery' && (
          <section className="max-w-6xl mx-auto px-5 py-12 space-y-6">
            <div className="rounded-2xl bg-[#ea9c46] p-7" style={{ color: AMBER_INK }}>
              <h1 className="font-serif text-2xl sm:text-3xl font-bold">
                {ts(controls, 'site_gallery_title', 'Campus Life & Student Achievers')}
              </h1>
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
              <h1 className="font-serif text-2xl sm:text-3xl font-bold">{ed('about_title', w.about_title || `About ${w.brand_name}`)}</h1>
            </div>
            <p className="text-sm text-neutral-700 leading-7">{ed('about_description', w.about_description, 'longtext')}</p>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 text-xs">
              <div className="p-4 rounded-xl border border-neutral-200"><span className="text-neutral-500 block">{t(controls, 'board_label', 'Board')}</span><strong className="mt-1 block">{et(controls, 'board_value', w.board || 'CBSE')}</strong></div>
              <div className="p-4 rounded-xl border border-neutral-200"><span className="text-neutral-500 block">{t(controls, 'affiliation_label', 'Affiliation No.')}</span><strong className="mt-1 block">{et(controls, 'affiliation_value', w.affiliation_no || 'Verified')}</strong></div>
              <div className="p-4 rounded-xl border border-neutral-200"><span className="text-neutral-500 block">{t(controls, 'school_code_label', 'School Code')}</span><strong className="mt-1 block">{et(controls, 'school_code_value', w.school_code || 'Verified')}</strong></div>
            </div>
            {w.principal_message && (
              <div className="rounded-2xl p-7 bg-[#ea9c46] space-y-2" style={{ color: AMBER_INK }}>
                <p className="text-xs font-bold uppercase tracking-wider" style={{ color: AMBER_SOFT }}>{t(controls, 'principal_message_title', "Principal's Message")}</p>
                <p className="text-base italic leading-relaxed">"{ed('principal_message', w.principal_message, 'longtext')}"</p>
                {w.principal_name && <p className="text-xs font-bold pt-1">— {ed('leader_name', w.principal_name)}</p>}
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

        {/* -------- SUBPAGE: CONTACT (details + map only, no form) -------- */}
        {activePage === 'contact' && (
          <section className="max-w-5xl mx-auto px-5 py-12 space-y-6">
            <div className="rounded-2xl text-white p-7" style={{ backgroundColor: pal.s600 }}>
              <h1 className="font-serif text-2xl sm:text-3xl font-bold">{t(controls, 'contact_title', 'Contact Campus')}</h1>
              <p className="text-xs text-white/80 mt-1">{t(controls, 'contact_subtitle', 'Reach out to our campus office for visits, admissions or general queries.')}</p>
            </div>

            {sectionOn(controls, 'contact_page') && (
            <div className="rounded-2xl border border-neutral-200 p-6 space-y-3 text-sm text-neutral-700">
              {w.address && <p className="flex items-start gap-2"><MapPin className="w-4 h-4 shrink-0 mt-0.5 text-[#1c7c54]" /> <span>{ed('address', w.address)}</span></p>}
              {w.phone && <p className="flex items-center gap-2"><Phone className="w-4 h-4 shrink-0 text-[#1c7c54]" /> <a href={`tel:${w.phone}`} className="hover:underline">{ed('phone', w.phone)}</a></p>}
              {w.whatsapp && <p className="flex items-center gap-2"><MessageCircle className="w-4 h-4 shrink-0 text-[#1c7c54]" /> <a href={waHref} target="_blank" rel="noreferrer" className="hover:underline">{ed('whatsapp', w.whatsapp)}</a></p>}
              {w.email && <p className="flex items-center gap-2"><Mail className="w-4 h-4 shrink-0 text-[#1c7c54]" /> <a href={`mailto:${w.email}`} className="hover:underline">{ed('email', w.email)}</a></p>}
              {w.school_hours && <p className="flex items-center gap-2"><Clock className="w-4 h-4 shrink-0 text-[#1c7c54]" /> <span>{ed('school_hours', w.school_hours)}</span></p>}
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
        <CustomPageView page={customPage} controls={controls} category={w?.category || w?.business_category || w?.theme_category || 'school'} pal={pal} index={customPage.index} backHref={slug ? `${siteBase || home}${qs}` : ''} />
      )}

      {!customPage && <PageBlocks w={w} pal={pal} page={activePage} />}

      {/* Footer — same links & labels on every theme */}
      {sectionOn(controls, 'footer') && (
        <SiteFooter w={w} slug={slug} qs={qs} pal={pal} waHref={waHref} nav={nav} variant="light" image={imgs.hero_campus} />
      )}

      {sectionOn(controls, 'scroll_top') && (
        <button
          type="button"
          aria-label="Scroll to top"
          onClick={() => window.scrollTo({ top: 0, behavior: 'smooth' })}
          className="fixed right-5 bottom-5 z-30 w-10 h-10 rounded-full bg-white border border-neutral-200 shadow-md text-[#ea8f37] flex items-center justify-center hover:shadow-lg transition"
        >
          <ArrowUp className="w-4 h-4" />
        </button>
      )}
    </div>
  );
}

