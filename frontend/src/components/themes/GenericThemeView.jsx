import GalleryShowcase from '../GalleryShowcase';
import { onMediaError } from '../../lib/mediaFallback';
import React, { useMemo, useState } from 'react';
import {
  ArrowRight,
  CheckCircle2,
  ChevronDown,
  Clock,
  GraduationCap,
  Mail,
  MapPin,
  Menu,
  Phone,
  Send,
  Star,
  X,
} from 'lucide-react';
import { resolveMediaUrl } from '../../api/client';
import { SLOT_KEYS, stockImageSlots } from '../../lib/themeStockImages';
import NoticeBoard from './NoticeBoard';
import SiteFooter from './SiteFooter';
import SiteTopBar from './SiteTopBar';
import NavNoticePill from './NavNoticePill';
import NavLoginButton from './NavLoginButton';
import { admissionSession } from '../../lib/session';
import { getThemeControls, plainGallery, sectionOn, sectionTitle, txt, visibleGallery } from '../../lib/themeControls';
import { siteAnchorNav } from '../../lib/siteNav';

// AI-generated theme renderer.
// Layout, section order, colour tokens and copy all come from the theme record
// (`design` + `content`), so Super Admin can ship brand-new designs with zero
// React changes.
const FONTS = {
  modern: "'Inter', system-ui, sans-serif",
  classic: "Georgia, 'Times New Roman', serif",
  editorial: "'Playfair Display', Georgia, serif",
  geometric: "'Poppins', 'Inter', sans-serif",
};

const DENSITY = {
  airy: 'py-20 sm:py-24',
  balanced: 'py-14 sm:py-16',
  compact: 'py-10 sm:py-12',
};

const RADIUS = { soft: '18px', sharp: '4px', glass: '24px' };

function sectionOrder(design) {
  const list = Array.isArray(design?.sections) ? design.sections : [];
  return list.length ? list : ['hero', 'about', 'programmes', 'gallery', 'faq', 'contact'];
}

export default function GenericThemeView({
  slug,
  qs,
  activePage,
  w,
  notices,
  pal,
  waHref,
  isSample = false,
  contact,
  setContact,
  handleContactSubmit,
  sendingContact,
  admForm,
  setAdmForm,
  handleAdmissionSubmit,
  submittingAdm,
  submittedRef,
  admInquiry,
  setAdmInquiry,
  handleAdmissionInquirySubmit,
  sendingAdmInquiry,
  mapUrl,
  navItems,
}) {
  const design = w?.theme_design || {};
  const rawContent = w?.theme_content || {};
  // Sample previews show the theme's own demo copy; a real school that applies an
  // AI theme keeps its OWN brand/copy and only inherits layout + palette + sections.
  const content = isSample
    ? rawContent
    : {
        ...rawContent,
        brand_name: w?.brand_name || rawContent.brand_name,
        tagline: w?.tagline || rawContent.tagline,
        hero_title: w?.hero_title || rawContent.hero_title,
        hero_subtitle: w?.hero_subtitle || rawContent.hero_subtitle,
        about_title: w?.about_title || rawContent.about_title,
        about: w?.about_description || rawContent.about,
        programmes: Array.isArray(w?.programs) && w.programs.length ? w.programs : rawContent.programmes,
        faqs: Array.isArray(w?.faqs) && w.faqs.length ? w.faqs : rawContent.faqs,
      };
  const colors = design.colors || {};
  const primary = colors.primary || w?.theme_swatch || pal?.hex || '#0f766e';
  const accent = colors.accent || w?.theme_accent || '#f59e0b';
  const surface = colors.surface || '#ffffff';
  const ink = colors.ink || '#0f172a';
  const radius = RADIUS[design.card_style] || '18px';
  const font = FONTS[design.font_pair] || FONTS.modern;
  const pad = DENSITY[design.density] || DENSITY.balanced;
  const navStyle = design.nav_style || 'topbar';

  const [menu, setMenu] = useState(false);
  const [open, setOpen] = useState(0);

  const brand = content.brand_name || w?.brand_name || 'Your Institution';
  // Stock photos matched to the theme's category; school uploads always win.
  const stock = stockImageSlots(
    w?.theme_category || 'school',
    `${w?.theme_label || w?.theme_color || brand}#${design.image_variant || 0}`
  );
  const custom = w?.theme_images && typeof w.theme_images === 'object' ? w.theme_images : {};
  const imgs = {};
  SLOT_KEYS.forEach((key) => {
    imgs[key] = custom[key] ? resolveMediaUrl(custom[key]) : stock[key];
  });
  const hero = imgs.hero_campus;
  const stockGallery = SLOT_KEYS.slice(1).map((key) => imgs[key]);
  // Super Admin → Client Control → Content overrides
  const controls = getThemeControls(w);
  const isPlainGallery = plainGallery(controls);
  // Fixed public navigation: Home · About · Academics · Gallery · Admissions · Contact
  const pageNav = useMemo(
    () => (Array.isArray(navItems) && navItems.length ? navItems : siteAnchorNav(slug, qs)),
    [slug, qs, navItems]
  );
  const controlKeys = {
    hero: 'hero',
    about: 'intro_block',
    programmes: 'academics',
    academics: 'academics',
    gallery: 'site_gallery',
    testimonials: 'reviews',
    faq: 'faq',
    notices: 'notices',
    admissions: 'admission_form',
    contact: 'contact_page',
  };
  const stats = Array.isArray(content.stats) ? content.stats : [];
  const programmes = Array.isArray(content.programmes) ? content.programmes : (w?.programs || []);
  const highlights = Array.isArray(content.highlights) ? content.highlights : [];
  const faqs = Array.isArray(content.faqs) ? content.faqs : (w?.faqs || []);
  const gallery = Array.isArray(w?.gallery) ? visibleGallery(controls, w.gallery) : [];
  const titles = content.section_titles || {};
  const sampleTitle = (key, fallback) => (isSample ? titles[key] || fallback : '');
  const programmesHeading = isSample
    ? sampleTitle('programmes', titles.specialities || 'What we offer')
    : sectionTitle(controls, 'academics_title', txt(controls, 'programmes_title', titles.programmes || titles.specialities || 'Programmes'));
  const faqHeading = isSample ? sampleTitle('faq', 'Questions') : txt(controls, 'faq_title', titles.faq || 'Frequently asked questions');
  const galleryHeading = isSample ? sampleTitle('gallery', 'Gallery') : sectionTitle(controls, 'site_gallery_title', 'Campus life');
  const contactHeading = isSample ? sampleTitle('contact', 'Contact us') : txt(controls, 'contact_title', 'Contact Us');

  const shellStyle = {
    '--gc-primary': primary,
    '--gc-accent': accent,
    '--gc-surface': surface,
    '--gc-ink': ink,
    '--gc-radius': radius,
    fontFamily: font,
    color: ink,
    background: surface,
  };

  const primaryCta = isSample
    ? content.primary_cta || 'Contact Us'
    : txt(controls, 'hero_cta_primary', content.primary_cta || 'Book a campus visit');
  const secondaryCta = isSample
    ? content.secondary_cta || 'Enquire Now'
    : txt(controls, 'hero_cta_secondary', content.secondary_cta || 'Apply online');
  const secondaryHref = isSample ? '#contact' : `/school/${slug}/admissions${qs}`;
  const topBarCta = isSample ? content.primary_cta || content.secondary_cta || '' : '';

  const anchor = (label, i) => {
    const id = sectionOrder(design)[Math.min(i + 1, sectionOrder(design).length - 1)];
    return `#${id}`;
  };

  function renderHero() {
    const variant = design.hero_style || 'split';
    const title = content.hero_title || w?.hero_title || brand;
    const subtitle = content.hero_subtitle || w?.hero_subtitle || content.tagline || '';
    if (variant === 'minimal') {
      return (
        <section id="hero" className="px-5 sm:px-10 pt-16 pb-12" style={{ background: `linear-gradient(180deg, ${surface}, #fff)` }}>
          <div className="max-w-4xl mx-auto text-center">
            <h1 className="text-3xl sm:text-5xl font-black leading-tight" style={{ color: ink }}>{title}</h1>
            <p className="mt-4 text-sm sm:text-base opacity-70 max-w-2xl mx-auto">{subtitle}</p>
            <div className="mt-7 flex flex-wrap items-center justify-center gap-3">
              <a href={waHref || `#contact`} className="px-6 py-3 text-sm font-bold text-white" style={{ background: primary, borderRadius: radius }}>
                {primaryCta}
              </a>
              <a href={secondaryHref} className="px-6 py-3 text-sm font-bold border" style={{ borderColor: primary, color: primary, borderRadius: radius }}>
                {secondaryCta}
              </a>
            </div>
          </div>
        </section>
      );
    }

    if (variant === 'full-image') {
      return (
        <section id="hero" className="relative min-h-[460px] flex items-center">
          <img src={hero} alt="" className="absolute inset-0 w-full h-full object-cover" />
          <div className="absolute inset-0" style={{ background: `linear-gradient(90deg, ${primary}f2, ${primary}99 55%, transparent)` }} />
          <div className="relative max-w-3xl px-6 sm:px-12 py-20 text-white">
            <span className="inline-flex items-center gap-2 text-[11px] font-bold uppercase tracking-widest px-3 py-1 rounded-full" style={{ background: accent, color: '#111' }}>
              {content.tagline || 'Admissions open'}
            </span>
            <h1 className="mt-4 text-3xl sm:text-5xl font-black leading-tight">{title}</h1>
            <p className="mt-4 text-sm sm:text-base text-white/85 max-w-xl">{subtitle}</p>
            <div className="mt-7 flex flex-wrap gap-3">
              <a href="#contact" className="px-6 py-3 text-sm font-bold" style={{ background: accent, color: '#111', borderRadius: radius }}>{primaryCta}</a>
              <a href={secondaryHref} className="px-6 py-3 text-sm font-bold border border-white/60 text-white" style={{ borderRadius: radius }}>{secondaryCta}</a>
            </div>
          </div>
        </section>
      );
    }

    if (variant === 'gradient') {
      return (
        <section id="hero" className="px-5 sm:px-10 pt-14 pb-16" style={{ background: `linear-gradient(135deg, ${primary}, ${accent})` }}>
          <div className="max-w-6xl mx-auto text-white">
            <h1 className="text-3xl sm:text-5xl font-black leading-tight max-w-3xl">{title}</h1>
            <p className="mt-4 text-sm sm:text-base text-white/85 max-w-2xl">{subtitle}</p>
            <div className="mt-7 flex flex-wrap gap-3">
              <a href="#contact" className="px-6 py-3 text-sm font-bold" style={{ background: '#fff', color: primary, borderRadius: radius }}>{primaryCta}</a>
              <a href={secondaryHref} className="px-6 py-3 text-sm font-bold border border-white/70 text-white" style={{ borderRadius: radius }}>{secondaryCta}</a>
            </div>
            <div className="mt-9 grid grid-cols-3 gap-2 sm:gap-3">
              {[imgs.classroom, imgs.admissions, imgs.campus_life].map((src, i) => (
                <img
                  key={i}
                  src={src}
                  alt={`${brand} campus`}
                  loading="lazy"
                  className="w-full h-24 sm:h-40 object-cover ring-1 ring-white/25"
                  style={{ borderRadius: radius }}
                />
              ))}
            </div>
          </div>
        </section>
      );
    }

    // split (default)
    return (
      <section id="hero" className="px-5 sm:px-10 pt-12 pb-14">
        <div className="max-w-6xl mx-auto grid lg:grid-cols-2 gap-8 items-center">
          <div>
            <span className="inline-flex items-center gap-2 text-[11px] font-bold uppercase tracking-widest px-3 py-1 rounded-full" style={{ background: `${accent}22`, color: primary }}>
              {content.tagline || 'Admissions open'}
            </span>
            <h1 className="mt-4 text-3xl sm:text-5xl font-black leading-tight" style={{ color: ink }}>{title}</h1>
            <p className="mt-4 text-sm sm:text-base opacity-70">{subtitle}</p>
            <div className="mt-7 flex flex-wrap gap-3">
              <a href="#contact" className="px-6 py-3 text-sm font-bold text-white" style={{ background: primary, borderRadius: radius }}>{primaryCta}</a>
              <a href={secondaryHref} className="px-6 py-3 text-sm font-bold border" style={{ borderColor: primary, color: primary, borderRadius: radius }}>{secondaryCta}</a>
            </div>
            {highlights.length > 0 && (
              <ul className="mt-6 grid sm:grid-cols-2 gap-2 text-xs">
                {highlights.slice(0, 4).map((h) => (
                  <li key={h} className="flex items-start gap-1.5 opacity-75">
                    <CheckCircle2 className="w-3.5 h-3.5 mt-0.5 shrink-0" style={{ color: primary }} />
                    {h}
                  </li>
                ))}
              </ul>
            )}
          </div>
          <div className="overflow-hidden" style={{ borderRadius: radius }}>
            <img src={hero} alt={`${brand} campus`} className="w-full h-[320px] sm:h-[380px] object-cover" />
          </div>
        </div>
      </section>
    );
  }

  function renderSection(id) {
    const ctlKey = controlKeys[id];
    if (ctlKey && !sectionOn(controls, ctlKey)) return null;
    switch (id) {
      case 'hero':
        return renderHero();
      case 'trust-stats':
      case 'stats':
        return stats.length ? (
          <section key={id} className="px-5 sm:px-10 py-8" style={{ background: `${primary}0d` }}>
            <div className="max-w-6xl mx-auto grid grid-cols-2 md:grid-cols-4 gap-4">
              {stats.slice(0, 4).map((s) => (
                <div key={s.label} className="text-center">
                  <div className="text-2xl font-black" style={{ color: primary }}>{s.value}</div>
                  <div className="text-[11px] font-semibold opacity-60 uppercase tracking-wide">{s.label}</div>
                </div>
              ))}
            </div>
          </section>
        ) : null;
      case 'about':
        return (
          <section key={id} id="about" className={`px-5 sm:px-10 ${pad}`}>
            <div className="max-w-6xl mx-auto grid lg:grid-cols-2 gap-8 items-center">
              <div>
                <h2 className="text-2xl sm:text-3xl font-black" style={{ color: ink }}>
                  {titles.about || content.about_title || `About ${brand}`}
                </h2>
                <p className="mt-3 text-sm leading-relaxed opacity-70">
                  {content.about || w?.about_description || w?.tagline || ''}
                </p>
                {content.footer_note && <p className="mt-4 text-xs font-semibold" style={{ color: primary }}>{content.footer_note}</p>}
              </div>
              <div className="grid grid-cols-2 gap-3">
                <img
                  src={imgs.stats_banner}
                  onError={onMediaError('stats_banner')}
                  alt={`${brand} campus`}
                  loading="lazy"
                  className="col-span-2 w-full h-36 sm:h-44 object-cover"
                  style={{ borderRadius: radius }}
                />
                {(highlights.length ? highlights : ['Modern campus', 'Experienced faculty', 'Safe & secure', 'Holistic growth']).slice(0, 4).map((h) => (
                  <div key={h} className="p-4 text-xs font-bold flex items-center gap-2" style={{ background: `${primary}0f`, borderRadius: radius }}>
                    <Star className="w-3.5 h-3.5" style={{ color: accent }} /> {h}
                  </div>
                ))}
              </div>
            </div>
          </section>
        );
      case 'programmes':
      case 'courses':
      case 'specialities':
      case 'results':
        return programmes.length ? (
          <section key={id} id="programmes" className={`px-5 sm:px-10 ${pad}`} style={{ background: surface === '#ffffff' ? '#fbfbfd' : surface }}>
            <div className="max-w-6xl mx-auto">
              <h2 className="text-2xl sm:text-3xl font-black" style={{ color: ink }}>
                {programmesHeading}
              </h2>
              <div className="mt-6 grid sm:grid-cols-2 lg:grid-cols-3 gap-4">
                {programmes.slice(0, 6).map((p, i) => (
                  <div key={p.title || i} className="bg-white p-5 border" style={{ borderRadius: radius, borderColor: `${primary}22` }}>
                    <div className="w-9 h-9 rounded-full flex items-center justify-center" style={{ background: `${primary}14`, color: primary }}>
                      <GraduationCap className="w-4 h-4" />
                    </div>
                    <h3 className="mt-3 text-sm font-bold" style={{ color: ink }}>{p.title}</h3>
                    <p className="mt-1 text-[12px] leading-relaxed opacity-65">{p.description}</p>
                    {p.meta && <div className="mt-2 text-[10px] font-bold uppercase tracking-wide" style={{ color: primary }}>{p.meta}</div>}
                  </div>
                ))}
              </div>
            </div>
          </section>
        ) : null;
      case 'gallery': {
        const photos = gallery.length
          ? gallery.map((g) => ({ src: resolveMediaUrl(g.photo_url), alt: g.student_name || 'Campus' }))
          : stockGallery.map((src, i) => ({ src, alt: `${brand} campus ${i + 1}` }));
        return (
          <section key={id} id="gallery" className={`px-5 sm:px-10 ${pad}`}>
            <div className="max-w-6xl mx-auto">
              <h2 className="text-2xl sm:text-3xl font-black" style={{ color: ink }}>{galleryHeading}</h2>
              {titles.gallery_sub && <p className="mt-2 text-sm opacity-65">{titles.gallery_sub}</p>}
              <div className={`mt-6 grid gap-3 ${isPlainGallery ? 'grid-cols-1' : 'grid-cols-2 md:grid-cols-3'}`}>
                {photos.map((p, i) => (
                  <div key={i} className="overflow-hidden group" style={{ borderRadius: radius }}>
                    <img
                      src={p.src}
                      alt={p.alt}
                      loading="lazy"
                      className="w-full h-40 sm:h-48 object-cover transition duration-500 group-hover:scale-105"
                    />
                  </div>
                ))}
              </div>

              <div className="mt-8">
                <GalleryShowcase
                  photos={w?.photos}
                  videos={w?.videos}
                  pal={{ s600: primary, s700: ink, s50: `${primary}08`, s400: accent }}
                  accent={accent}
                  brand={brand}
                  heading="Photo Gallery"
                  videoHeading="Video Gallery"
                  radius={radius}
                />
              </div>
            </div>
          </section>
        );
      }
      case 'faq':
        return faqs.length ? (
          <section key={id} id="faq" className={`px-5 sm:px-10 ${pad}`} style={{ background: `${primary}08` }}>
            <div className="max-w-3xl mx-auto">
              <h2 className="text-2xl sm:text-3xl font-black" style={{ color: ink }}>{faqHeading}</h2>
              <div className="mt-5 space-y-2">
                {faqs.slice(0, 6).map((f, i) => (
                  <div key={f.question || i} className="bg-white border" style={{ borderRadius: radius, borderColor: `${primary}1f` }}>
                    <button type="button" onClick={() => setOpen(open === i ? -1 : i)} className="w-full flex items-center justify-between gap-3 px-4 py-3 text-left">
                      <span className="text-xs sm:text-sm font-bold" style={{ color: ink }}>{f.question}</span>
                      <ChevronDown className={`w-4 h-4 shrink-0 transition ${open === i ? 'rotate-180' : ''}`} style={{ color: primary }} />
                    </button>
                    {open === i && <p className="px-4 pb-3 text-[12px] leading-relaxed opacity-65">{f.answer}</p>}
                  </div>
                ))}
              </div>
            </div>
          </section>
        ) : null;
      case 'testimonials': {
        const reviews = sectionOn(controls, 'reviews') && Array.isArray(w?.photos) ? w.photos.slice(0, 3) : [];
        if (!reviews.length) return null;
        return (
          <section key={id} className={`px-5 sm:px-10 ${pad}`}>
            <div className="max-w-6xl mx-auto grid md:grid-cols-3 gap-4">
              {reviews.map((r, i) => (
                <div key={i} className="p-5 border" style={{ borderRadius: radius, borderColor: `${primary}22` }}>
                  <div className="flex gap-0.5">{[0, 1, 2, 3, 4].map((s) => <Star key={s} className="w-3 h-3" style={{ color: accent, fill: accent }} />)}</div>
                  <p className="mt-3 text-[12px] leading-relaxed opacity-70">{r.caption || content.tagline || ''}</p>
                  <div className="mt-3 text-[11px] font-bold" style={{ color: primary }}>{r.caption || 'Parent'}</div>
                </div>
              ))}
            </div>
          </section>
        );
      }
      case 'admissions':
        // Short admission enquiry (Name + Phone + Inquiry) — lands in the school inbox.
        return (
          <section key={id} id="admissions" className={`px-5 sm:px-10 ${pad}`} style={{ background: `${primary}0a` }}>
            <div className="max-w-3xl mx-auto">
              <h2 className="text-2xl sm:text-3xl font-black" style={{ color: ink }}>
                {isSample
                  ? sampleTitle('admissions', content.primary_cta || 'Enquire now')
                  : titles.admissions || `Admissions open ${admissionSession(w)}`}
              </h2>
              <p className="mt-2 text-sm opacity-65">
                {isSample
                  ? 'Share your details and our team will call you back.'
                  : w?.classes_offered
                    ? `Classes offered: ${w.classes_offered}`
                    : txt(controls, 'adm_intro', 'Share your details and our admissions desk will call you back.')}
              </p>
              <form
                onSubmit={handleAdmissionInquirySubmit}
                className="mt-5 bg-white p-5 grid grid-cols-1 gap-3 border"
                style={{ borderRadius: radius, borderColor: `${primary}22` }}
              >
                <input
                  required
                  value={admInquiry?.name || ''}
                  onChange={(e) => setAdmInquiry?.({ ...admInquiry, name: e.target.value })}
                  placeholder={txt(controls, 'form_name', 'Your name *')}
                  className="px-3 py-2 text-xs border border-slate-200 rounded-lg"
                />
                <input
                  required
                  type="tel"
                  value={admInquiry?.phone || ''}
                  onChange={(e) => setAdmInquiry?.({ ...admInquiry, phone: e.target.value })}
                  placeholder={txt(controls, 'form_phone', 'Phone number *')}
                  className="px-3 py-2 text-xs border border-slate-200 rounded-lg"
                />
                <textarea
                  rows={4}
                  value={admInquiry?.message || ''}
                  onChange={(e) => setAdmInquiry?.({ ...admInquiry, message: e.target.value })}
                  placeholder={isSample ? 'Tell us what you need — service, package or pricing…' : txt(controls, 'form_inquiry_placeholder', 'Your inquiry — class, session, fees…')}
                  className="px-3 py-2 text-xs border border-slate-200 rounded-lg"
                />
                <button
                  type="submit"
                  disabled={sendingAdmInquiry}
                  className="py-2.5 text-xs font-bold text-white disabled:opacity-60"
                  style={{ background: primary, borderRadius: radius }}
                >
                  {sendingAdmInquiry ? txt(controls, 'btn_sending', 'Sending…') : txt(controls, 'btn_submit_inquiry', 'Submit inquiry')}
                </button>
                {isSample && <p className="text-[10px] text-slate-400 text-center">{txt(controls, 'demo_form_note', 'Demo preview — form submission is disabled.')}</p>}
              </form>
            </div>
          </section>
        );
      case 'contact':
        return (
          <section key={id} id="contact" className={`px-5 sm:px-10 ${pad}`} style={{ background: ink }}>
            <div className="max-w-4xl mx-auto text-white">
              <h2 className="text-2xl sm:text-3xl font-black">{contactHeading}</h2>
              <p className="mt-2 text-sm text-white/70">{isSample ? 'Reach out for bookings, pricing or a quick consultation.' : txt(controls, 'contact_subtitle', 'Reach out to our campus office for visits, admissions or general queries.')}</p>
              <div className="mt-5 grid sm:grid-cols-2 gap-3 text-xs text-white/85">
                {w?.phone && (
                  <a href={`tel:${w.phone}`} className="flex items-center gap-2 hover:underline">
                    <Phone className="w-3.5 h-3.5" /> {w.phone}
                  </a>
                )}
                {w?.email && (
                  <a href={`mailto:${w.email}`} className="flex items-center gap-2 hover:underline">
                    <Mail className="w-3.5 h-3.5" /> {w.email}
                  </a>
                )}
                {(w?.address || w?.city) && (
                  <div className="flex items-start gap-2 sm:col-span-2">
                    <MapPin className="w-3.5 h-3.5 mt-0.5 shrink-0" /> {w.address || w.city}
                  </div>
                )}
                {w?.school_hours && (
                  <div className="flex items-center gap-2">
                    <Clock className="w-3.5 h-3.5" /> {w.school_hours}
                  </div>
                )}
              </div>

              {mapUrl && sectionOn(controls, 'map') && (
                <div className="mt-5 bg-white overflow-hidden" style={{ borderRadius: radius }}>
                  <iframe
                    title={`${brand} location map`}
                    src={mapUrl}
                    className="w-full h-[340px]"
                    loading="lazy"
                    referrerPolicy="no-referrer-when-downgrade"
                    allowFullScreen
                  />
                </div>
              )}
            </div>
          </section>
        );
      default:
        return null;
    }
  }

  return (
    <div style={shellStyle}>
      <SiteTopBar w={w || {}} slug={slug} qs={qs} pal={pal} ctaLabel={topBarCta} />
      <header className="sticky top-0 z-50 border-b backdrop-blur shadow-sm" style={{ background: '#ffffffdd', borderColor: `${primary}1f` }}>
        <div className="max-w-6xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-3">
          <a href={slug ? `/school/${slug}${qs}` : '#top'} className="flex items-center gap-2 min-w-0">
            {w?.logo_url ? (
              <img src={resolveMediaUrl(w.logo_url)} alt={brand} className="h-9 w-9 object-contain" />
            ) : (
              <span className="h-9 w-9 rounded-full flex items-center justify-center text-white text-xs font-black" style={{ background: primary }}>
                {brand.slice(0, 2).toUpperCase()}
              </span>
            )}
            <span className="font-black text-sm sm:text-base truncate" style={{ color: ink }}>{brand}</span>
          </a>

          <nav className={`hidden lg:flex items-center gap-5 ${navStyle === 'pill' ? 'px-4 py-1.5 rounded-full' : ''}`} style={navStyle === 'pill' ? { background: `${primary}0f` } : undefined}>
            {pageNav.map((l) => (
              l.id === 'notices' ? (
                <NavNoticePill key={l.id} to={l.to} id={l.id} label={l.label} active={activePage === l.id} color={primary} />
              ) : (
                <a key={l.id} href={l.to} className="text-[11px] font-bold uppercase tracking-wide opacity-70 hover:opacity-100">
                  {l.label}
                </a>
              )
            ))}
          </nav>

          <div className="flex items-center gap-2">
            <a href={waHref || `#contact`} className="hidden sm:inline-flex items-center gap-1.5 px-4 py-2 text-xs font-bold text-white" style={{ background: primary, borderRadius: radius }}>
              {primaryCta} <ArrowRight className="w-3.5 h-3.5" />
            </a>
            <NavLoginButton to="/login" color={primary} size="sm" className="hidden sm:inline-flex" />
            <button type="button" onClick={() => setMenu((v) => !v)} className="lg:hidden p-2 rounded-lg border" style={{ borderColor: `${primary}33`, color: primary }}>
              {menu ? <X className="w-4 h-4" /> : <Menu className="w-4 h-4" />}
            </button>
          </div>
        </div>
        {menu && (
          <div className="lg:hidden border-t px-4 py-3 space-y-2" style={{ borderColor: `${primary}1f` }}>
            {pageNav.map((l) => (
              l.id === 'notices' ? (
                <NavNoticePill
                  key={l.id}
                  to={l.to}
                  id={l.id}
                  label={l.label}
                  active={activePage === l.id}
                  color={primary}
                  size="sm"
                  onClick={() => setMenu(false)}
                  className="mt-1"
                />
              ) : (
                <a key={l.id} href={l.to} onClick={() => setMenu(false)} className="block text-xs font-bold py-1.5" style={{ color: ink }}>
                  {l.label}
                </a>
              )
            ))}
            <NavLoginButton
              to="/login"
              color={primary}
              size="sm"
              onClick={() => setMenu(false)}
              className="mt-1"
            />
          </div>
        )}
      </header>

      {notices?.length > 0 && (
        <div className="text-[11px] font-semibold py-2 px-4 text-center text-white truncate" style={{ background: accent, color: '#111' }}>
          {notices[0]?.title}
        </div>
      )}

      {activePage === 'notices' ? (
        <NoticeBoard notices={notices} pal={pal} brand={brand} site={w} />
      ) : (() => {
        // Duplicate-capable ids (programmes/specialities/offers) render at most once
        // even if the AI lists more than one. Admissions + contact are the two CORE
        // lead features and must ALWAYS be present in every theme.
        const seen = new Set();
        const order = [];
        sectionOrder(design).forEach((id) => {
          const family = ['programmes', 'courses', 'specialities', 'results', 'offers'].includes(id)
            ? 'programmes'
            : id;
          if (seen.has(family)) return;
          seen.add(family);
          order.push(family === 'programmes' ? id : family);
        });
        if (!order.includes('admissions')) order.push('admissions');
        if (!order.includes('contact')) order.push('contact');
        return order.map((id) => renderSection(id)).filter(Boolean);
      })()}

      {sectionOn(controls, 'footer') && (
        <SiteFooter w={w || {}} slug={slug} qs={qs} pal={pal} waHref={waHref} nav={pageNav} variant="minimal" sampleNote={isSample ? (content.footer_note || '') : ''} />
      )}
    </div>
  );
}
