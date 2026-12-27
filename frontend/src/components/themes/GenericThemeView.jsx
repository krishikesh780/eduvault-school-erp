import GalleryShowcase from '../GalleryShowcase';
import EnquirySubmitSuccess, { EnquirySubmitErrorBanner } from './EnquiryFormFeedback';
import ContactLeadForm from './ContactLeadForm';
import { enquiryFieldAttrs, sanitizePhoneInput } from '../../lib/enquiryFormValidation';
import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowRight,
  Calculator,
  CheckCircle2,
  ChevronDown,
  Clock,
  Cpu,
  Dumbbell,
  FlaskConical,
  GraduationCap,
  Home,
  Mail,
  MapPin,
  Megaphone,
  Menu,
  MessageCircle,
  Pill,
  Phone,
  Send,
  Star,
  Stethoscope,
  Store,
  X,
} from 'lucide-react';
import { resolveMediaUrl } from '../../api/client';
import { SLOT_KEYS, stockImageSlots } from '../../lib/themeStockImages';
import { brandColorOverride, resolveFontChoice } from '../../lib/siteFonts';
import { bandColor, ensureText, readableOn, withAlpha } from '../../lib/colorSafe';
import { siteCopy } from '../../lib/siteCategoryCopy';
import NoticeBoard from './NoticeBoard';
import SiteFooter from './SiteFooter';
import SiteTopBar from './SiteTopBar';
import NavNoticePill from './NavNoticePill';
import NavLoginButton from './NavLoginButton';
import LeaderMessage from './LeaderMessage';
import ReviewsSection from './ReviewsSection';
import InlineEditLayer from './InlineEditLayer';
import CustomPageView from './CustomPageView';
import CustomBlocks, { InsertSlot, PageBlocks } from './CustomBlocks';

// Plain names for the "Add section here" rail, so a client reads "above FAQs"
// rather than "above faq".
const SECTION_PLAIN = {
  home: 'hero', hero: 'hero', about: 'about', programmes: 'programmes',
  courses: 'programmes', specialities: 'programmes', offers: 'programmes',
  gallery: 'gallery', faq: 'FAQs', testimonials: 'reviews', reviews: 'reviews',
  admissions: 'admissions', contact: 'contact', pricing: 'pricing', services: 'services',
  team: 'team', process: 'process', stats: 'numbers', notices: 'notices',
};
const sectionPlainName = (id) =>
  SECTION_PLAIN[id] ||
  String(id || '')
    .replace(/[-_]+/g, ' ')
    .replace(/^\w/, (c) => c.toUpperCase());

import { isInlineEditContext, fieldLabel, postToParent } from '../../lib/inlineEditor';
import SectionSkin, { SECTION_SKIN_CSS, skinHex } from './SectionSkin';
import AnnouncementBar from './AnnouncementBar';
import useSiteInlineEdit from './useSiteInlineEdit';
import Repeatable from './Repeatable';
import {
  getThemeControls,
  inquiryPlaceholder,
  isPathHidden,
  plainGallery,
  requiredMark,
  sectionOn,
  txt,
  visibleGallery,
} from '../../lib/themeControls';
import { anchorSlug, siteAnchorNav } from '../../lib/siteNav';
import { categoryIconName, getIcon } from '../../lib/siteIcons';
import SiteIconPicker from './SiteIconPicker';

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

// Every category gets its own iconography — a tax firm must never show a
// graduation cap, and a clinic must never show a school building.
const CATEGORY_ICONS = {
  school: GraduationCap,
  coaching: GraduationCap,
  university: GraduationCap,
  tax: Calculator,
  digital_marketing: Megaphone,
  real_estate: Home,
  pharmacy: Pill,
  pathology: FlaskConical,
  gym: Dumbbell,
  hospital: Stethoscope,
  factory: Store,
  local_service: Store,
  pg: Home,
  food: Store,
  professional: Store,
  it_consultancy: Cpu,
  local: Store,
  saas: Megaphone,
};

function categoryIcon(key) {
  return CATEGORY_ICONS[String(key || '').toLowerCase()] || GraduationCap;
}

function sectionOrder(design) {
  const list = Array.isArray(design?.sections) ? design.sections : [];
  return list.length ? list : ['hero', 'about', 'programmes', 'gallery', 'faq', 'contact'];
}

export default function GenericThemeView({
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
  contact,
  setContact,
  handleContactSubmit,
  sendingContact,
  contactDone = false,
  contactDoneMessage = '',
  contactFormError = '',
  resetContactForm,
  leadFormsEnabled = true,
  admForm,
  setAdmForm,
  handleAdmissionSubmit,
  submittingAdm,
  submittedRef,
  admInquiry,
  setAdmInquiry,
  handleAdmissionInquirySubmit,
  sendingAdmInquiry,
  admInquiryDone = false,
  admInquiryDoneMessage = '',
  admInquiryFormError = '',
  resetAdmInquiryForm,
  mapUrl,
  navItems,
}) {
  const design = w?.theme_design || {};
  const bookingSlots = Boolean(design.booking_slots);
  const leadFields = Array.isArray(design.lead_fields) ? design.lead_fields : [];
  const stickyContact = Boolean(design.sticky_contact);
  const rawContent = w?.theme_content || {};
  // Sample previews show the theme's own demo copy; a live site NEVER inherits
  // demo copy — every string comes from the tenant's own website record.
  //
  // Theme switching must not create blanks either: a design's own stat strip,
  // highlight row and leadership block are filled from the client's saved data,
  // so moving Theme 1 → Theme 2 keeps every number and paragraph on the page.
  const liveContent = () => {
    const copy = siteCopy(w?.category || w?.business_category || w?.theme_category || 'school');
    const programs = Array.isArray(w?.programs) ? w.programs : [];
    const photos = [...(Array.isArray(w?.photos) ? w.photos : []), ...(Array.isArray(w?.gallery) ? w.gallery : [])];
    // Real numbers only — a missing figure hides its cell instead of inventing one.
    const stats = [];
    const years = String(w?.years_excellence || '').trim();
    if (years) stats.push({ value: years, label: 'Years of experience' });
    if (programs.length) stats.push({ value: `${programs.length}`, label: copy.servicesPlural || 'Services' });
    if (photos.length) stats.push({ value: `${photos.length}`, label: copy.galleryItemPlural || 'Gallery' });
    if (String(w?.city || '').trim()) stats.push({ value: String(w.city).trim(), label: 'Serving' });
    return {
      brand_name: w?.brand_name || '',
      tagline: w?.tagline || '',
      hero_title: w?.hero_title || '',
      hero_subtitle: w?.hero_subtitle || '',
      about_title: w?.about_title || '',
      about: w?.about_description || '',
      programmes: programs,
      faqs: Array.isArray(w?.faqs) ? w.faqs : [],
      // Auto-filled from the tenant row so every design stays populated.
      stats,
      highlights: programs
        .map((p) => String(p?.title || '').trim())
        .filter(Boolean)
        .slice(0, 4),
      primary_cta: w?.admissions_open === false ? 'Contact us' : '',
      secondary_cta: '',
    };
  };
  const live = liveContent();
  const content = isSample
    ? rawContent
    : {
        ...live,
        hero_badge: rawContent.hero_badge || live.hero_badge,
        hero_tag: rawContent.hero_tag || live.hero_tag,
      };
  const colors = design.colors || {};
  const primary = colors.primary || w?.theme_swatch || pal?.hex || '#0f766e';
  const accent = colors.accent || w?.theme_accent || '#f59e0b';
  const surface = colors.surface || '#ffffff';
  // Body text must read on the theme paper. A pale/white `ink` on a white
  // surface is the classic "invisible theme" bug — resolve it at render time.
  const ink = ensureText(colors.ink || '#0f172a', surface);
  // Dark bands (contact, footer-style blocks) are darkened just enough to carry
  // white text instead of asking every section to guess.
  const band = bandColor(colors.ink || '#0f172a');
  const onBand = readableOn(band);
  const bandSoft = withAlpha(onBand, 0.72);
  const bandSofter = withAlpha(onBand, 0.85);
  // Solid brand buttons/badges carry white text: darken a pale brand just enough.
  const solid = bandColor(primary);
  const onSolid = readableOn(solid);
  // Brand-coloured text/icons sitting on the page paper.
  const primaryInk = ensureText(primary, surface, 3.2);
  // Gradient heros carry white copy, so both stops must be deep enough.
  const accentSolid = bandColor(accent);
  const radius = RADIUS[design.card_style] || '18px';
  const fontChoice = resolveFontChoice(w);
  const font = FONTS[design.font_pair] || FONTS.modern;
  // A client-chosen font is applied by <WebsiteFontScope>; keep the theme font as
  // the fallback so "reset to default" always restores the original design.
  const themeFontInline = fontChoice.isDefault || fontChoice.scope === 'heading' ? font : undefined;
  const pad = DENSITY[design.density] || DENSITY.balanced;
  const navStyle = design.nav_style || 'topbar';
  const statsStyle = design.stats_style === 'band' || design.stats_style === 'inline' ? design.stats_style : 'strip';
  const programmeLayout = design.programme_layout === 'list' || design.programme_layout === 'rows' ? design.programme_layout : 'cards';
  const catalogueCols = [2, 3, 4].includes(Number(design.columns)) ? Number(design.columns) : 3;
  const galleryCols = [2, 3, 4].includes(Number(design.gallery_columns)) ? Number(design.gallery_columns) : 3;
  const catalogueGrid =
    catalogueCols === 2
      ? 'grid sm:grid-cols-2 gap-4'
      : catalogueCols === 4
        ? 'grid sm:grid-cols-2 lg:grid-cols-4 gap-4'
        : 'grid sm:grid-cols-2 lg:grid-cols-3 gap-4';
  const galleryGrid =
    galleryCols === 2
      ? 'grid-cols-1 sm:grid-cols-2'
      : galleryCols === 4
        ? 'grid-cols-2 md:grid-cols-4'
        : 'grid-cols-2 md:grid-cols-3';

  const [menu, setMenu] = useState(false);
  const [open, setOpen] = useState(0);
  const [programmeTab, setProgrammeTab] = useState('');

  const brand = content.brand_name || w?.brand_name || 'Your Institution';
  // Stock photos matched to this client's own industry; uploads always win.
  const stock = stockImageSlots(
    w?.category || w?.business_category || w?.theme_category || 'school',
    `${w?.theme_label || w?.theme_color || brand}#${design.image_variant || 0}`
  );
  const custom = w?.theme_images && typeof w.theme_images === 'object' ? w.theme_images : {};
  const fromContent = content.images && typeof content.images === 'object' ? content.images : {};
  const imgs = {};
  SLOT_KEYS.forEach((key) => {
    imgs[key] = custom[key]
      ? resolveMediaUrl(custom[key])
      : fromContent[key]
        ? resolveMediaUrl(fromContent[key])
        : stock[key];
  });
  const hero = imgs.hero_campus;
  const stockGallery = SLOT_KEYS.slice(1).map((key) => imgs[key]);
  // Super Admin → Client Control → Content overrides
  const controls = getThemeControls(w);
  const siteCat = String(w?.category || w?.business_category || w?.theme_category || 'school').toLowerCase();
  const isEduSite = ['school', 'coaching', 'university'].includes(siteCat);
  // Home scroll order (deduped families + required blocks). Contact details and
  // the enquiry form are separate sections (`contact` then `admissions`).
  const homeSectionOrder = useMemo(() => {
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
    if (!order.includes('about')) order.splice(Math.min(2, order.length), 0, 'about');
    if (!order.includes('testimonials')) {
      const faqAt = order.indexOf('faq');
      order.splice(faqAt > 0 ? faqAt : Math.max(order.length - 1, 1), 0, 'testimonials');
    }
    // Contact details section always precedes the standalone enquiry form block.
    const ai = order.indexOf('admissions');
    const ci = order.indexOf('contact');
    if (ai >= 0 && ci >= 0 && ai < ci) {
      order[ai] = 'contact';
      order[ci] = 'admissions';
    }
    return order;
  }, [design]);
  const showEnquiryFormSection = Boolean(
    leadFormsEnabled &&
      homeSectionOrder.includes('admissions') &&
      sectionOn(controls, 'admission_form') &&
      (handleContactSubmit || handleAdmissionInquirySubmit),
  );
  const enquiryScrollTarget = showEnquiryFormSection ? '#enquiry-form' : '#contact';
  // Per-section look overrides, keyed by rendered section id.
  const skins = controls?.section_style && typeof controls.section_style === 'object' ? controls.section_style : {};
  const isPlainGallery = plainGallery(controls);
  // Non-education clients (tax, gym, hospital…) must never inherit school-only
  // catalog defaults such as "Apply for 2026–27" or "Programmes".
  const siteCopyForSite = siteCopy(siteCat);
  // Inline editing (console → Edit Theme → Visual Editor). Read-only on the open web.
  const { editMode, ed, edImg, edLogo, t, ts, tn, ec, icon, iconUrl, el, coll, photoAdd, photoGallery } = useSiteInlineEdit(w);
  // The in-frame editor reads the removal ledger from <body> (the classic page
  // publishes it there). AI themes need the same bridge, otherwise "Removed →
  // Restore" has nothing to list once a bar or element is hidden here.
  useEffect(() => {
    if (!editMode) return undefined;
    document.body.dataset.sitePage = String(activePage || 'home');
    const removedJson = JSON.stringify(
      Array.isArray(controls?.removed_items) ? controls.removed_items : []
    );
    if (document.body.dataset.siteRemoved !== removedJson) {
      document.body.dataset.siteRemoved = removedJson;
    }
    return undefined;
  }, [editMode, activePage, controls?.removed_items]);
  const customText = (key) => {
    const v = controls?.texts?.[key];
    return v && String(v).trim() ? String(v) : '';
  };
  const customLabel = (key) => {
    const v = controls?.labels?.[key];
    return v && String(v).trim() ? String(v) : '';
  };
  const textOr = (key, fallback) => customText(key) || fallback;
  // Theme-safe variant of `t`: a saved override wins, otherwise the theme's own
  // copy is kept (never the school catalog default) so every category preview
  // and live site keeps the exact wording it shipped with.
  const et = (key, fallback, kind = 'text') => ed(`theme_controls.texts.${key}`, textOr(key, fallback), kind);
  // Fixed public navigation: Home · About · Academics · Gallery · Admissions · Contact
  const pageNav = useMemo(
    () => (Array.isArray(navItems) && navItems.length ? navItems : siteAnchorNav(slug, qs, sitePrefixKey, controls, siteBase)),
    [slug, qs, navItems, sitePrefixKey, controls, siteBase]
  );
  const navLinks = useMemo(() => {
    if (!showEnquiryFormSection) return pageNav;
    return pageNav.map((l) => (l.id === 'admissions' ? { ...l, to: enquiryScrollTarget } : l));
  }, [pageNav, showEnquiryFormSection, enquiryScrollTarget]);
  // Rows the visual editor shows in "Navbar menu": everything the menu renders
  // plus any link the client hid, so a hidden link can be brought back.
  const navEditRows = useMemo(() => {
    const rendered = navLinks.map((l, i) => ({
      id: l.id,
      label: String(l.label || l.id || ''),
      href: String(l.to || ''),
      visible: true,
      custom: Boolean(l.custom),
      order: i,
    }));
    const seen = new Set(rendered.map((r) => r.id));
    const hidden = (Array.isArray(controls?.nav) ? controls.nav : [])
      .filter((r) => r && r.visible === false && r.id && !seen.has(r.id))
      .map((r) => ({ id: r.id, label: String(r.label || r.id), href: '', visible: false, custom: Boolean(r.custom) }));
    return [...rendered, ...hidden];
  }, [navLinks, controls]);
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
  const baseStats = Array.isArray(content.stats) ? content.stats : [];
  // A live client's own tenure beats the theme's demo number.
  const stats =
    !isSample && (w?.years_excellence || '').trim()
      ? [
          ...baseStats.filter((s) => !/experience|yrs|years/i.test(String(s?.label || ''))),
          { value: String(w.years_excellence).trim(), label: 'Years of experience' },
        ].slice(0, 4)
      : baseStats;
  const programmes = Array.isArray(content.programmes) ? content.programmes : (w?.programs || []);
  // Repeatable groups. `path` is the store that owns the rows: a theme template
  // keeps them in `content`, a live site in its real tenant columns (`programs`,
  // `faqs`) or in `theme_controls.collections` when no column exists.
  const programmesCol = coll({ group: 'programmes', path: isSample ? 'programmes' : 'programs', defaults: programmes });
  const statsCol = coll({
    group: 'stats',
    path: isSample ? 'stats' : 'theme_controls.collections.stats',
    defaults: stats,
  });
  // Services can be grouped under categories (Add Category → Add Services).
  const programmeGroups = useMemo(() => {
    const rows = Array.isArray(programmes) ? programmes : [];
    const hasCategories = rows.some((p) => String(p?.category || '').trim());
    if (!hasCategories) return null;
    const order = [];
    const map = new Map();
    rows.forEach((p) => {
      const key = String(p?.category || '').trim() || 'Other services';
      if (!map.has(key)) {
        map.set(key, []);
        order.push(key);
      }
      map.get(key).push(p);
    });
    return order.map((name) => ({ name, items: map.get(name) }));
  }, [programmes]);
  const tabbedGroups = Boolean(design.programme_tabs) && programmeGroups ? programmeGroups : null;
  const activeTab = tabbedGroups
    ? (tabbedGroups.some((group) => group.name === programmeTab) ? programmeTab : tabbedGroups[0].name)
    : '';
  const visibleProgrammeGroups = tabbedGroups
    ? tabbedGroups.filter((group) => group.name === activeTab)
    : programmeGroups;
  const ProgrammeIcon = categoryIcon(siteCat);

  /**
   * Programme / service card icon. A saved NAME wins (so the client can change
   * it any time from the dropdown), otherwise the category's own icon set gives
   * each card a different glyph instead of repeating one four times.
   */
  const programmeIconBadge = (i) => {
    const slot = `programme_${i}`;
    const saved = String(controls?.icons?.[slot] || '');
    const name = saved || categoryIconName(siteCat, i);
    const C = getIcon(name) || ProgrammeIcon;
    const uploadKey = `icon_programme_${siteCat || 'default'}_${i}`;
    const legacy = iconUrl(`icon_programme_${siteCat || 'default'}`);
    return (
      <div className="flex items-center gap-2">
        <div
          className="w-9 h-9 rounded-full flex items-center justify-center"
          style={{ background: `${primary}14`, color: primaryInk }}
        >
          {legacy && !saved && !iconUrl(uploadKey) ? (
            <img src={legacy} alt="" className="w-4 h-4 object-contain" />
          ) : (
            icon(uploadKey, C, 'w-4 h-4')
          )}
        </div>
        {editMode ? (
          <SiteIconPicker
            value={name}
            title="Choose this card’s icon"
            onPick={(picked) => postToParent({ action: 'update', key: `theme_controls.icons.${slot}`, value: picked })}
          />
        ) : null}
      </div>
    );
  };
  const highlightsCol = coll({
    group: 'highlights',
    path: isSample ? 'highlights' : 'theme_controls.collections.highlights',
    defaults: Array.isArray(content.highlights) ? content.highlights : [],
  });
  const highlights = highlightsCol.rows;
  const faqsCol = coll({
    group: 'faqs',
    // A live site stores FAQs in its own `faqs` column; the template keeps them
    // in the theme's `content.faqs`. Both are the same array shape.
    path: 'faqs',
    defaults: Array.isArray(content.faqs) ? content.faqs : (w?.faqs || []),
  });
  const faqs = faqsCol.rows;
  const gallery = Array.isArray(w?.gallery) ? visibleGallery(controls, w.gallery) : [];

  // About → leader / leadership message + team (all categories).
  // Sample previews use the theme's demo leader; live sites use only their own data.
  const leaderContent = content.leader && typeof content.leader === 'object' ? content.leader : {};
  const leader = isSample
    ? {
        name: leaderContent.name || '',
        designation: leaderContent.designation || '',
        photo_url: '',
        experience: leaderContent.experience || '',
        message: leaderContent.message || '',
        quote: leaderContent.quote || '',
      }
    : {
        name: w?.leader_name || w?.principal_name || '',
        designation: w?.leader_designation || '',
        photo_url: w?.leader_photo_url || '',
        experience: w?.leader_experience || '',
        message: w?.principal_message || '',
        quote: w?.leader_quote || '',
      };
  const team = isSample
    ? (Array.isArray(leaderContent.team) ? leaderContent.team : [])
    : (Array.isArray(w?.team) ? w.team : []);

  // Reviews come from the client dashboard only (approved rows). Legacy gallery
  // quotes are never promoted into a review section — no dummy testimonials.
  const reviews = isSample
    ? (Array.isArray(content.reviews) ? content.reviews : [])
    : (Array.isArray(w?.reviews) ? w.reviews : []);
  const reviewLabel = (isSample ? content.review_label : '') || w?.review_label || content.review_label || 'Customers';
  const titles = isSample ? content.section_titles || {} : {};
  const sampleTitle = (key, fallback) => (isSample ? titles[key] || fallback : '');
  const programmesHeading = isSample
    ? sampleTitle('programmes', titles.specialities || 'What we offer')
    : customLabel('academics_title') || customText('programmes_title') || titles.programmes || titles.specialities || (isEduSite ? 'Programmes' : 'What we offer');
  const faqHeading = isSample
    ? sampleTitle('faq', 'Questions')
    : customText('faq_title') || titles.faq || 'Frequently asked questions';
  const galleryHeading = isSample
    ? sampleTitle('gallery', 'Gallery')
    : customLabel('site_gallery_title') ||
      titles.gallery ||
      (isEduSite ? 'Campus life' : `${siteCopyForSite.galleryItemPlural}`);
  const contactHeading = isSample
    ? sampleTitle('contact', 'Contact us')
    : customText('contact_title') || titles.contact || 'Contact us';

  const shellStyle = {
    '--gc-primary': primary,
    '--gc-accent': accent,
    '--gc-surface': surface,
    '--gc-ink': ink,
    '--gc-radius': radius,
    fontFamily: themeFontInline,
    color: ink,
    background: surface,
  };

  const primaryCta = isSample
    ? content.primary_cta || 'Contact Us'
    : customText('hero_cta_primary') || content.primary_cta || (isEduSite ? 'Book a campus visit' : 'Get in touch');
  const secondaryCta = isSample
    ? content.secondary_cta || 'Enquire Now'
    : customText('hero_cta_secondary') || content.secondary_cta || (isEduSite ? 'Apply online' : 'Contact us');
  // Sample previews keep the theme's own CTA and section title. Catalog defaults
  // such as "Apply for 2026–27" or "Programmes" apply only on a live client site.
  const sampleOrControl = (key, fallback) => {
    if (!isSample) return t(controls, key, fallback);
    const custom = controls?.texts?.[key];
    return custom && String(custom).trim() ? custom : fallback;
  };
  // Pharmacy sites have no admissions section: their secondary action opens the
  // public price list instead of scrolling to an anchor that never renders.
  const secondaryHref =
    siteCat === 'pharmacy' ? `/pharmacy/${slug}/catalog` : enquiryScrollTarget;
  const topBarCta = isSample
    ? content.primary_cta || content.secondary_cta || ''
    : isEduSite
      ? ''
      : content.primary_cta || 'Contact Us';

  const anchor = (label, i) => {
    const id = sectionOrder(design)[Math.min(i + 1, sectionOrder(design).length - 1)];
    return `#${id}`;
  };

  function renderHero() {
    const variant = design.hero_style || 'split';
    const title = content.hero_title || w?.hero_title || brand;
    const subtitle = content.hero_subtitle || w?.hero_subtitle || content.tagline || '';
    const heroBadge = String(content.hero_badge || '').trim();
    const heroTag = String(content.hero_tag || '').trim();
    const heroMarks = (tone) => (heroBadge || heroTag) ? (
      <div className={`mt-3 flex flex-wrap gap-2 ${tone === 'center' ? 'justify-center' : ''}`}>
        {heroBadge ? (
          <span className="inline-flex px-3 py-1 text-[11px] font-black uppercase tracking-wide" style={{ background: tone === 'dark' ? accent : `${accent}22`, color: tone === 'dark' ? '#111' : primaryInk, borderRadius: radius }}>
            {heroBadge}
          </span>
        ) : null}
        {heroTag ? (
          <span className="inline-flex px-3 py-1 text-[11px] font-bold uppercase tracking-wide border" style={{ borderColor: tone === 'dark' ? 'rgba(255,255,255,0.55)' : `${primary}33`, color: tone === 'dark' ? '#fff' : primaryInk, borderRadius: radius }}>
            {heroTag}
          </span>
        ) : null}
      </div>
    ) : null;
    if (variant === 'minimal') {
      return (
        <section id="hero" className="px-5 sm:px-10 pt-16 pb-12" style={{ background: `linear-gradient(180deg, ${surface}, #fff)` }}>
          <div className="max-w-4xl mx-auto text-center">
            <h1 className="text-3xl sm:text-5xl font-black leading-tight" style={{ color: ink }}>{et('hero_title', title)}</h1>
            {heroMarks('center')}
            <p className="mt-4 text-sm sm:text-base opacity-70 max-w-2xl mx-auto">{et('hero_subtitle', subtitle, 'longtext')}</p>
            <div className="mt-7 flex flex-wrap items-center justify-center gap-3">
              <a href={waHref || `#contact`} className="px-6 py-3 text-sm font-bold" style={{ background: solid, color: onSolid, borderRadius: radius }}>
                {sampleOrControl('hero_cta_primary', primaryCta)}
              </a>
              <a href={secondaryHref} className="px-6 py-3 text-sm font-bold border" style={{ borderColor: primaryInk, color: primaryInk, borderRadius: radius }}>
                {sampleOrControl('hero_cta_secondary', secondaryCta)}
              </a>
            </div>
          </div>
        </section>
      );
    }

    if (variant === 'full-image') {
      return (
        <section id="hero" className="relative min-h-[460px] flex items-center">
          <img src={hero} alt="" {...edImg('theme_images.hero_campus')} className="absolute inset-0 w-full h-full object-cover" />
          <div className="absolute inset-0" style={{ background: `linear-gradient(90deg, ${solid}f2, ${solid}99 55%, transparent)` }} />
          <div className="relative max-w-3xl px-6 sm:px-12 py-20 text-white">
            <span className="inline-flex items-center gap-2 text-[11px] font-bold uppercase tracking-widest px-3 py-1 rounded-full" style={{ background: accent, color: '#111' }}>
              {et('tagline', content.tagline || (isEduSite ? 'Welcome' : 'Talk to our team'))}
            </span>
            <h1 className="mt-4 text-3xl sm:text-5xl font-black leading-tight">{et('hero_title', title)}</h1>
            {heroMarks('dark')}
            <p className="mt-4 text-sm sm:text-base text-white/85 max-w-xl">{et('hero_subtitle', subtitle, 'longtext')}</p>
            <div className="mt-7 flex flex-wrap gap-3">
              <a href="#contact" className="px-6 py-3 text-sm font-bold" style={{ background: accent, color: '#111', borderRadius: radius }}>{sampleOrControl('hero_cta_primary', primaryCta)}</a>
              <a href={secondaryHref} className="px-6 py-3 text-sm font-bold border border-white/60 text-white" style={{ borderRadius: radius }}>{sampleOrControl('hero_cta_secondary', secondaryCta)}</a>
            </div>
          </div>
        </section>
      );
    }

    if (variant === 'gradient') {
      return (
        <section id="hero" className="px-5 sm:px-10 pt-14 pb-16" style={{ background: `linear-gradient(135deg, ${solid}, ${accentSolid})` }}>
          <div className="max-w-6xl mx-auto text-white">
            <h1 className="text-3xl sm:text-5xl font-black leading-tight max-w-3xl">{et('hero_title', title)}</h1>
            {heroMarks('dark')}
            <p className="mt-4 text-sm sm:text-base text-white/85 max-w-2xl">{et('hero_subtitle', subtitle, 'longtext')}</p>
            <div className="mt-7 flex flex-wrap gap-3">
              <a href="#contact" className="px-6 py-3 text-sm font-bold" style={{ background: '#fff', color: primaryInk, borderRadius: radius }}>{sampleOrControl('hero_cta_primary', primaryCta)}</a>
              <a href={secondaryHref} className="px-6 py-3 text-sm font-bold border border-white/70 text-white" style={{ borderRadius: radius }}>{sampleOrControl('hero_cta_secondary', secondaryCta)}</a>
            </div>
            <div className="mt-9 grid grid-cols-3 gap-2 sm:gap-3">
              {[imgs.classroom, imgs.admissions, imgs.campus_life].map((src, i) => (
                <img
                  key={i}
                  src={src}
                  {...edImg(`theme_images.${['classroom', 'admissions', 'campus_life'][i]}`)}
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
            <span className="inline-flex items-center gap-2 text-[11px] font-bold uppercase tracking-widest px-3 py-1 rounded-full" style={{ background: `${accent}22`, color: primaryInk }}>
              {et('tagline', content.tagline || (isEduSite ? 'Welcome' : 'Talk to our team'))}
            </span>
            <h1 className="mt-4 text-3xl sm:text-5xl font-black leading-tight" style={{ color: ink }}>{et('hero_title', title)}</h1>
            {heroMarks('left')}
            <p className="mt-4 text-sm sm:text-base opacity-70">{et('hero_subtitle', subtitle, 'longtext')}</p>
            <div className="mt-7 flex flex-wrap gap-3">
              <a href="#contact" className="px-6 py-3 text-sm font-bold" style={{ background: solid, color: onSolid, borderRadius: radius }}>{sampleOrControl('hero_cta_primary', primaryCta)}</a>
              <a href={secondaryHref} className="px-6 py-3 text-sm font-bold border" style={{ borderColor: primaryInk, color: primaryInk, borderRadius: radius }}>{sampleOrControl('hero_cta_secondary', secondaryCta)}</a>
            </div>
            {(highlights.length > 0 || editMode) && (() => {
              // Repeatable: the client can add / remove hero bullet points.
              const bullets = el(controls, 'hero_bullets', highlights.slice(0, 4));
              return (
                <ul className="mt-6 grid sm:grid-cols-2 gap-2 text-xs" {...bullets.attrs}>
                  {bullets.items.map((b) => (
                    <li key={b.key} className="flex items-start gap-1.5 opacity-75">
                      <CheckCircle2 className="w-3.5 h-3.5 mt-0.5 shrink-0" style={{ color: primaryInk }} />
                      {b.node}
                    </li>
                  ))}
                </ul>
              );
            })()}
          </div>
          <div className="overflow-hidden" style={{ borderRadius: radius }}>
            <img src={hero} {...edImg('theme_images.hero_campus')} alt={`${brand} campus`} className="w-full h-[320px] sm:h-[380px] object-cover" />
          </div>
        </div>
      </section>
    );
  }

  const programmeWrap = programmeLayout === 'cards' ? catalogueGrid : 'grid gap-2';
  const renderProgrammeItem = (p, pi) => {
    if (programmeLayout === 'list') {
      return (
        <div key={`${pi}-${p.title || pi}`} className="relative group flex items-start gap-3 bg-white px-4 py-3 border-b" style={{ borderColor: `${primary}22` }}>
          {programmesCol.tools(pi)}
          {programmeIconBadge(pi)}
          <div className="min-w-0">
            <h3 className="text-sm font-bold" style={{ color: ink }}>{ed(`programs.${pi}.title`, p.title)}</h3>
            <p className="mt-1 text-[12px] leading-relaxed opacity-65">{ed(`programs.${pi}.description`, p.description, 'longtext')}</p>
            {p.meta && <div className="mt-1 text-[10px] font-bold uppercase tracking-wide" style={{ color: primaryInk }}>{ed(`programs.${pi}.meta`, p.meta)}</div>}
          </div>
        </div>
      );
    }
    if (programmeLayout === 'rows') {
      return (
        <div key={`${pi}-${p.title || pi}`} className="relative group grid grid-cols-[1fr_auto] gap-3 items-start py-3 border-b" style={{ borderColor: `${primary}22` }}>
          {programmesCol.tools(pi)}
          <div className="min-w-0">
            <h3 className="text-sm font-bold" style={{ color: ink }}>{ed(`programs.${pi}.title`, p.title)}</h3>
            <p className="mt-1 text-[12px] leading-relaxed opacity-65">{ed(`programs.${pi}.description`, p.description, 'longtext')}</p>
          </div>
          {p.meta ? (
            <div className="text-xs font-black whitespace-nowrap" style={{ color: primaryInk }}>{ed(`programs.${pi}.meta`, p.meta)}</div>
          ) : <span />}
        </div>
      );
    }
    return (
      <div key={`${pi}-${p.title || pi}`} className="relative group bg-white p-5 border" style={{ borderRadius: radius, borderColor: `${primary}22` }}>
        {programmesCol.tools(pi)}
        {programmeIconBadge(pi)}
        <h3 className="mt-3 text-sm font-bold" style={{ color: ink }}>{ed(`programs.${pi}.title`, p.title)}</h3>
        <p className="mt-1 text-[12px] leading-relaxed opacity-65">{ed(`programs.${pi}.description`, p.description, 'longtext')}</p>
        {p.meta && <div className="mt-2 text-[10px] font-bold uppercase tracking-wide" style={{ color: primaryInk }}>{ed(`programs.${pi}.meta`, p.meta)}</div>}
      </div>
    );
  };

  function renderSection(id) {
    const ctlKey = controlKeys[id];
    if (ctlKey && !sectionOn(controls, ctlKey)) return null;
    switch (id) {
      case 'hero':
        return renderHero();
      case 'trust-stats':
      case 'stats': {
        const bandStats = statsStyle === 'band';
        const inlineStats = statsStyle === 'inline';
        return statsCol.rows.length ? (
          <section
            key={id}
            id={id}
            className={`px-5 sm:px-10 ${inlineStats ? 'py-5' : 'py-8'}`}
            style={{ background: bandStats ? solid : inlineStats ? 'transparent' : `${primary}0d` }}
          >
            <div
              {...statsCol.attrs}
              className={
                inlineStats
                  ? 'max-w-6xl mx-auto flex flex-wrap items-end gap-x-8 gap-y-3'
                  : 'max-w-6xl mx-auto grid grid-cols-2 md:grid-cols-4 gap-4'
              }
            >
              {statsCol.rows
                .map((s, si) => ({ s, si }))
                .filter(({ si }) => !isPathHidden(controls, `stats.${si}`))
                .map(({ s, si }) => (
                <div key={`${si}-${s.label}`} className={`relative group ${inlineStats ? 'text-left' : 'text-center'}`}>
                  {statsCol.tools(si)}
                  <div className="text-2xl font-black" style={{ color: bandStats ? onSolid : primaryInk }}>{ec(`stats.${si}.value`, s.value)}</div>
                  <div className={`text-[11px] font-semibold uppercase tracking-wide ${bandStats ? '' : 'opacity-60'}`} style={bandStats ? { color: onSolid, opacity: 0.82 } : undefined}>{ec(`stats.${si}.label`, s.label)}</div>
                </div>
              ))}
              {statsCol.addTile(inlineStats ? 'text-left' : 'text-center')}
            </div>
          </section>
        ) : null;
      }
      case 'about':
        return (
          <section key={id} id="about" className={`px-5 sm:px-10 ${pad}`}>
            <div className="max-w-6xl mx-auto">
              <LeaderMessage
                brand={brand}
                heading={et('about_title', titles.about || content.about_title || `About ${brand}`)}
                about={et('about_description', content.about || w?.about_description || w?.tagline || '', 'longtext')}
                leader={
                  custom.leader_photo
                    ? { ...leader, photo_url: resolveMediaUrl(custom.leader_photo) }
                    : leader
                }
                nodes={{
                  name: et('leader_name', leader.name),
                  role: et('leader_designation', leader.designation),
                  experience: et('leader_experience', leader.experience),
                  message: et('leader_message', leader.message, 'longtext'),
                  quote: et('leader_quote', leader.quote),
                }}
                photoProps={edImg('theme_images.leader_photo')}
                team={team}
                image={imgs.campus_life}
                primary={primary}
                accent={accent}
                ink={ink}
                surface={surface}
                radius={radius}
                quoteLabel={et('leader_quote_label', leader.designation ? `Message from our ${leader.designation}` : 'Message from our leader')}
              />
              {(highlights.length > 0 || highlightsCol.canAdd) && (
                <Repeatable coll={highlightsCol} className="mt-7 grid grid-cols-2 md:grid-cols-4 gap-3">
                  {(h, hi) => (
                    <div className="p-4 text-xs font-bold flex items-center gap-2" style={{ background: `${primary}0f`, borderRadius: radius }}>
                      <Star className="w-3.5 h-3.5" style={{ color: accent }} /> {ec(`highlights.${hi}`, h)}
                    </div>
                  )}
                </Repeatable>
              )}
            </div>
          </section>
        );
      case 'programmes':
      case 'courses':
      case 'specialities':
      case 'results':
        return programmesCol.visibleRows.length ? (
          <section key={id} id="programmes" className={`px-5 sm:px-10 ${pad}`} style={{ background: surface === '#ffffff' ? '#fbfbfd' : surface }}>
            <div className="max-w-6xl mx-auto">
              <h2 className="text-2xl sm:text-3xl font-black" style={{ color: ink }}>
                {sampleOrControl('programmes_title', programmesHeading)}
              </h2>
              {visibleProgrammeGroups ? (
                <div className="mt-6 space-y-8">
                  {tabbedGroups ? (
                    <div className="flex flex-wrap gap-2">
                      {tabbedGroups.map((group) => (
                        <button
                          key={group.name}
                          type="button"
                          onClick={() => setProgrammeTab(group.name)}
                          className="px-3 py-1.5 text-[11px] font-bold uppercase tracking-wide border"
                          style={{
                            borderRadius: radius,
                            borderColor: activeTab === group.name ? primary : `${primary}33`,
                            background: activeTab === group.name ? solid : '#fff',
                            color: activeTab === group.name ? onSolid : primaryInk,
                          }}
                        >
                          {group.name}
                        </button>
                      ))}
                    </div>
                  ) : null}
                  {visibleProgrammeGroups.map((group) => (
                    <div key={group.name} id={`cat-${anchorSlug(group.name)}`} className="scroll-mt-28">
                      <div className="flex items-center gap-2 mb-3">
                        <span className="w-1.5 h-4 rounded-full" style={{ background: accent }} />
                        <h3 className="text-[12px] font-black uppercase tracking-widest" style={{ color: primaryInk }}>
                          {ed(`programs.${programmes.indexOf(group.items[0])}.category`, group.name)}
                        </h3>
                        <span className="text-[10px] font-bold opacity-40" aria-hidden="true">{group.items.length}</span>
                      </div>
                      <div className={programmeWrap}>
                        {group.items.map((p, i) => {
                          // Rows removed with the old element Remove button linger as
                          // hidden index paths — skip them, never render an empty card.
                          const pi = programmes.indexOf(p);
                          if (pi < 0 || programmesCol.isRowHidden(pi)) return null;
                          return renderProgrammeItem(p, pi);
                        })}
                      </div>
                    </div>
                  ))}
                  {programmesCol.addTile('w-full mt-2')}
                </div>
              ) : (
                <div {...programmesCol.attrs} className={`mt-6 ${programmeWrap}`}>
                  {programmes
                    .map((p, i) => ({ p, i }))
                    .filter(({ i }) => !programmesCol.isRowHidden(i))
                    .map(({ p, i }) => renderProgrammeItem(p, i))}
                  {programmesCol.addTile()}
                </div>
              )}
            </div>
          </section>
        ) : null;
      case 'gallery': {
        // Uploaded photos (WordPress-style list) win; a brand-new site falls back
        // to the category stock set so the grid is never empty or broken.
        // Stock tiles removed by the client stay removed (`hidden_tiles`).
        const ownPhotos = (Array.isArray(w?.photos) ? w.photos : [])
          .map((p) => ({ src: resolveMediaUrl(p?.url || ''), alt: p?.caption || brand }))
          .filter((p) => p.src);
        const photos = ownPhotos.length
          ? ownPhotos
          : gallery.length
          ? gallery.map((g, i) => {
              const own = String(g.photo_url || '').trim();
              return {
                src: own ? resolveMediaUrl(own) : stockGallery[i % stockGallery.length],
                alt: g.student_name || brand,
              };
            })
          : stockGallery.map((src, i) => ({ src, alt: `${brand} ${i + 1}` }));
        const hiddenTiles = new Set((controls?.hidden_tiles || []).map(Number));
        // Uploaded rows are deletable one by one; stock rows are hidden by index.
        const tiles = photos
          .map((p, i) => ({ ...p, i, own: ownPhotos.length > 0 }))
          .filter((p) => p.own || !hiddenTiles.has(p.i));
        const photoCap = Math.max(1, Number(w?.gallery_photo_limit) || 50);
        const canAdd = editMode && ownPhotos.length < photoCap;
        const photoAttrs = editMode
          ? photoGallery(w?.photos, { path: 'photos', label: 'Gallery photos', cap: photoCap }).attrs
          : {};
        const tileAttrs = editMode
          ? {
              ...photoAttrs,
              'data-edit-tiles': JSON.stringify(tiles.map((p) => ({ i: p.i, src: p.src, alt: p.alt, own: p.own }))),
              'data-edit-tiles-hidden': JSON.stringify([...hiddenTiles]),
              'data-edit-tiles-path': 'theme_controls.hidden_tiles',
            }
          : {};
        return (
          <section key={id} id="gallery" className={`px-5 sm:px-10 ${pad}`}>
            <div className="max-w-6xl mx-auto">
              <h2 className="text-2xl sm:text-3xl font-black" style={{ color: ink }}>{t(controls, 'site_gallery_title', galleryHeading)}</h2>
              {titles.gallery_sub && <p className="mt-2 text-sm opacity-65">{et('gallery_sub', titles.gallery_sub)}</p>}
              <div {...tileAttrs} className={`mt-6 grid gap-3 ${isPlainGallery ? 'grid-cols-1' : galleryGrid}`}>
                {tiles.map((p) => (
                  <div
                    key={p.i}
                    data-edit-tile={p.i}
                    data-edit-tile-kind={p.own ? 'photo' : 'stock'}
                    className="overflow-hidden group"
                    style={{ borderRadius: radius }}
                  >
                    <img
                      src={p.src}
                      {...edImg(`theme_images.${SLOT_KEYS.slice(1)[p.i % SLOT_KEYS.slice(1).length]}`)}
                      alt={p.alt}
                      loading="lazy"
                      className="w-full h-40 sm:h-48 object-cover transition duration-500 group-hover:scale-105"
                    />
                  </div>
                ))}
                {canAdd && (
                  <label
                    title={`Add a photo (${ownPhotos.length}/${photoCap})`}
                    className="flex h-40 sm:h-48 cursor-pointer flex-col items-center justify-center gap-1 border-2 border-dashed border-[#EE6330]/50 bg-orange-50/40 text-[#c2461c] transition hover:bg-orange-50"
                    style={{ borderRadius: radius }}
                  >
                    <span className="text-2xl font-light leading-none">+</span>
                    <span className="text-[11px] font-bold">Add photo</span>
                    <span className="text-[9px] opacity-70">{ownPhotos.length}/{photoCap}</span>
                    <input
                      type="file"
                      accept="image/*"
                      multiple
                      className="hidden"
                      onChange={(e) => {
                        photoAdd('photos', e.target.files);
                        e.target.value = '';
                      }}
                    />
                  </label>
                )}
              </div>

              <div className="mt-8">
                {/* The grid above IS the photo gallery (add / delete there), so the
                    shared showcase only carries videos — no duplicated photos. */}
                <GalleryShowcase
                  photos={[]}
                  videos={w?.videos}
                  pal={{ s600: solid, s700: ink, s50: `${primary}08`, s400: accent }}
                  accent={accent}
                  brand={brand}
                  controls={controls}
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
        return faqs.length || faqsCol.canAdd ? (
          <section key={id} id="faq" className={`px-5 sm:px-10 ${pad}`} style={{ background: `${primary}08` }}>
            <div className="max-w-3xl mx-auto">
              <h2 className="text-2xl sm:text-3xl font-black" style={{ color: ink }}>{t(controls, 'faq_title', faqHeading)}</h2>
              <Repeatable coll={faqsCol} className="mt-5 space-y-2" tileClassName="w-full">
                {(f, i) => (
                  <div className="bg-white border" style={{ borderRadius: radius, borderColor: `${primary}1f` }}>
                    <button type="button" onClick={() => setOpen(open === i ? -1 : i)} className="w-full flex items-center justify-between gap-3 px-4 py-3 text-left">
                      <span className="text-xs sm:text-sm font-bold" style={{ color: ink }}>{ed(`faqs.${i}.question`, f.question)}</span>
                      <ChevronDown className={`w-4 h-4 shrink-0 transition ${open === i ? 'rotate-180' : ''}`} style={{ color: primaryInk }} />
                    </button>
                    {open === i && (
                      <p className="px-4 pb-3 text-[12px] leading-relaxed opacity-65">{ed(`faqs.${i}.answer`, f.answer, 'longtext')}</p>
                    )}
                  </div>
                )}
              </Repeatable>
            </div>
          </section>
        ) : null;
      case 'testimonials': {
        if (!sectionOn(controls, 'reviews')) return null;
        // Live sites show only dashboard-approved reviews; nothing to show → no section.
        if (!isSample && !reviews.length) return null;
        return (
          <ReviewsSection
            key={id}
            slug={slug}
            controls={controls}
            reviews={reviews}
            reviewLabel={reviewLabel}
            heading={isSample ? sampleTitle('testimonials', `What ${reviewLabel} say`) : txt(controls, 'reviews_title', `What ${reviewLabel} say`)}
            subheading={isSample ? 'Verified feedback from real customers.' : txt(controls, 'reviews_sub', `Genuine feedback from our ${String(reviewLabel).toLowerCase()}.`)}
            primary={primary}
            accent={accent}
            ink={ink}
            radius={radius}
            isSample={isSample}
          />
        );
      }
      case 'admissions':
        if (!showEnquiryFormSection) return null;
        // Enquiry form only — contact details live in the `contact` section.
        return (
          <section key={id} id="admissions" className={`px-5 sm:px-10 ${pad}`} style={{ background: `${primary}0a` }}>
            <div className="max-w-3xl mx-auto">
              {handleContactSubmit ? (
                <ContactLeadForm
                  formId="enquiry-form"
                  radius={radius}
                  contact={contact}
                  setContact={setContact}
                  onSubmit={handleContactSubmit}
                  sending={sendingContact}
                  done={contactDone}
                  doneMessage={contactDoneMessage}
                  formError={contactFormError}
                  onReset={resetContactForm}
                  primaryColor={primary}
                  brandName={brand}
                  title={t(controls, 'contact_form_title', 'Send an Enquiry')}
                  subtitle={et(
                    'contact_form_subtitle',
                    isSample
                      ? 'Reach out for bookings, pricing or a quick consultation.'
                      : isEduSite
                        ? 'Ask about visits, admissions or campus queries.'
                        : 'Tell us what you need — we respond within one business day.',
                  )}
                  successTitle={t(controls, 'contact_success_title', 'Message received')}
                  successNote={t(controls, 'contact_success_note', 'Our team will review your request and respond shortly.')}
                  sendAnotherLabel={t(controls, 'btn_submit_another_contact', 'Send another message')}
                  t={t}
                  controls={controls}
                  isSample={isSample}
                  bookingSlots={bookingSlots}
                  leadFields={leadFields}
                />
              ) : (
                <>
              <h2 className="text-2xl sm:text-3xl font-black" style={{ color: ink }}>
                {et('admissions_title', isSample
                  ? sampleTitle('admissions', content.primary_cta || 'Enquire now')
                  : titles.admissions ||
                    (isEduSite ? 'Admissions & enquiries' : 'Request a consultation'))}
              </h2>
              <p className="mt-2 text-sm opacity-65">
                {et('adm_intro', isSample
                  ? 'Share your details and our team will call you back.'
                  : w?.admission_notice
                    ? w.admission_notice
                    : isEduSite && w?.classes_offered
                      ? `Classes offered: ${w.classes_offered}`
                      : isEduSite
                        ? 'Share your details and our admissions desk will call you back.'
                        : 'Share your details and our team will call you back.')}
              </p>
              {admInquiryDone ? (
                <div
                  id="enquiry-form"
                  className="lead-form-surface mt-5 bg-white p-5 border text-slate-900"
                  style={{ borderRadius: radius, borderColor: `${primary}22` }}
                >
                  <EnquirySubmitSuccess
                    title={t(controls, 'adm_success_title', 'Enquiry received')}
                    message={admInquiryDoneMessage}
                    note={t(controls, 'adm_success_note', 'Our team will reach out to you shortly.')}
                    primaryColor={primary}
                    brandName={brand}
                    onSendAnother={resetAdmInquiryForm}
                    sendAnotherLabel={t(controls, 'btn_submit_another', 'Submit another enquiry')}
                  />
                </div>
              ) : (
              <form
                id="enquiry-form"
                noValidate
                onSubmit={handleAdmissionInquirySubmit}
                className="lead-form-surface mt-5 bg-white p-5 grid grid-cols-1 gap-3 border text-slate-900"
                style={{ borderRadius: radius, borderColor: `${primary}22` }}
              >
                <EnquirySubmitErrorBanner message={admInquiryFormError} />
                <input
                  {...enquiryFieldAttrs.name}
                  value={admInquiry?.name || ''}
                  onChange={(e) => setAdmInquiry?.({ ...admInquiry, name: e.target.value })}
                  placeholder={t(controls, 'form_name', 'Your name *')}
                  className="px-3 py-2 text-xs text-slate-900 placeholder:text-slate-400 bg-white border border-slate-200 rounded-lg"
                />
                <input
                  {...enquiryFieldAttrs.phone}
                  value={admInquiry?.phone || ''}
                  onChange={(e) =>
                    setAdmInquiry?.({ ...admInquiry, phone: sanitizePhoneInput(e.target.value) })
                  }
                  placeholder={t(controls, 'form_phone', 'Phone number *')}
                  className="px-3 py-2 text-xs text-slate-900 placeholder:text-slate-400 bg-white border border-slate-200 rounded-lg"
                />
                <input
                  {...enquiryFieldAttrs.email}
                  value={admInquiry?.email || ''}
                  onChange={(e) => setAdmInquiry?.({ ...admInquiry, email: e.target.value })}
                  placeholder={requiredMark(t(controls, 'form_email', 'Email *'))}
                  className="px-3 py-2 text-xs text-slate-900 placeholder:text-slate-400 bg-white border border-slate-200 rounded-lg"
                />
                <textarea
                  {...enquiryFieldAttrs.message}
                  rows={4}
                  value={admInquiry?.message || ''}
                  onChange={(e) => setAdmInquiry?.({ ...admInquiry, message: e.target.value })}
                  placeholder={requiredMark(
                    isSample ? inquiryPlaceholder(controls) : t(controls, 'form_inquiry_placeholder', inquiryPlaceholder(controls)),
                  )}
                  className="px-3 py-2 text-xs text-slate-900 placeholder:text-slate-400 bg-white border border-slate-200 rounded-lg"
                />
                <button
                  type="submit"
                  disabled={sendingAdmInquiry}
                  className="py-2.5 text-xs font-bold disabled:opacity-60"
                  style={{ background: solid, color: onSolid, borderRadius: radius }}
                >
                  {sendingAdmInquiry ? t(controls, 'btn_sending', 'Sending…') : t(controls, 'btn_submit_inquiry', 'Submit inquiry')}
                </button>
                {isSample && <p className="text-[10px] text-slate-400 text-center">{t(controls, 'demo_form_note', 'Demo preview — form submission is disabled.')}</p>}
              </form>
              )}
                </>
              )}
            </div>
          </section>
        );
      case 'contact':
        return (
          <section key={id} id="contact" className={`px-5 sm:px-10 ${pad}`} style={{ background: band }}>
            <div className="max-w-4xl mx-auto">
              <div style={{ color: onBand }}>
              <h2 className="text-2xl sm:text-3xl font-black">{t(controls, 'contact_title', contactHeading)}</h2>
              <p className="mt-2 text-sm" style={{ color: bandSoft }}>{et('contact_subtitle', isSample ? 'Reach out for bookings, pricing or a quick consultation.' : isEduSite ? 'Reach out to our campus office for visits, admissions or general queries.' : 'Call or message us for a quick consultation, quote or appointment.')}</p>
              <div className="mt-5 grid sm:grid-cols-2 gap-3 text-xs" style={{ color: bandSofter }}>
                {w?.phone && (
                  <a href={`tel:${w.phone}`} className="flex items-center gap-2 hover:underline">
                    <Phone className="w-3.5 h-3.5" /> {ed('phone', w.phone)}
                  </a>
                )}
                {w?.email && (
                  <a href={`mailto:${w.email}`} className="flex items-center gap-2 hover:underline">
                    <Mail className="w-3.5 h-3.5" /> {ed('email', w.email)}
                  </a>
                )}
                {(w?.address || w?.city) && (
                  <div className="flex items-start gap-2 sm:col-span-2">
                    <MapPin className="w-3.5 h-3.5 mt-0.5 shrink-0" /> {ed('address', w.address || w.city)}
                  </div>
                )}
                {w?.school_hours && (
                  <div className="flex items-center gap-2">
                    <Clock className="w-3.5 h-3.5" /> {ed('school_hours', w.school_hours)}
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
            </div>
          </section>
        );
      default:
        return null;
    }
  }

  return (
    <div
      style={shellStyle}
      className={`${editMode ? 'site-edit-mode' : ''} ${stickyContact ? 'pb-16 md:pb-0' : ''}`.trim() || undefined}
      // The inline editor reads the saved look from these attributes, so a live
      // site shows its current brand colour / section colours when editing
      // (not just the theme-preview page).
      data-site-root="1"
      data-site-brand-color={brandColorOverride(controls)}
      data-site-section-style={JSON.stringify(controls?.section_style || {})}
      data-site-sections={JSON.stringify(controls?.sections || {})}
      data-site-font={JSON.stringify({
        family: fontChoice.family || '',
        scope: fontChoice.scope || 'all',
        weight: fontChoice.weight || 'regular',
      })}
    >
      <style>{SECTION_SKIN_CSS}</style>
      <InlineEditLayer enabled={editMode} />
      <SiteTopBar
        w={w || {}}
        slug={slug}
        siteBase={siteBase}
        qs={qs}
        pal={pal}
        ctaLabel={topBarCta}
        ctaHref={isEduSite ? enquiryScrollTarget : '#contact'}
      />
      <header className="sticky top-0 z-50 border-b backdrop-blur shadow-sm" style={{ background: '#ffffffdd', borderColor: `${primary}1f` }}>
        <div className="max-w-6xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-3">
          <a href={slug ? `${siteBase || `/school/${slug}`}${qs}` : '#top'} className="flex items-center gap-2 min-w-0">
            {w?.logo_url ? (
              <img src={resolveMediaUrl(w.logo_url)} {...edImg('logo_url')} alt={brand} className="h-9 w-9 object-contain" />
            ) : (
              <span {...edLogo()} className="h-9 w-9 rounded-full flex items-center justify-center text-xs font-black" style={{ background: solid, color: onSolid }}>
                {brand.slice(0, 2).toUpperCase()}
              </span>
            )}
            <span className="font-black text-sm sm:text-base truncate" style={{ color: ink }}>{et('brand_name', brand)}</span>
          </a>

          <nav
            className={`hidden lg:flex items-center gap-5 ${navStyle === 'pill' ? 'px-4 py-1.5 rounded-full' : ''}`}
            style={navStyle === 'pill' ? { background: `${primary}0f` } : undefined}
            {...(editMode
              ? {
                  'data-edit-nav': 'menu',
                  // Plain strings only: the edit overlay persists this list as
                  // `theme_controls.nav`, so a React node here would break it.
                  'data-edit-nav-items': JSON.stringify(navEditRows),
                }
              : {})}
          >
            {navLinks.map((l) => (
              l.id === 'notices' ? (
                <NavNoticePill key={l.id} to={l.to} id={l.id} label={tn(controls, l.id, l.label)} active={activePage === l.id} color={primaryInk} />
              ) : (
                <a key={l.id} href={l.to} className="text-[11px] font-bold uppercase tracking-wide opacity-70 hover:opacity-100">
                  {tn(controls, l.id, l.label)}
                </a>
              )
            ))}
          </nav>

          <div className="flex items-center gap-2">
            <a href={waHref || `#contact`} className="hidden sm:inline-flex items-center gap-1.5 px-4 py-2 text-xs font-bold" style={{ background: solid, color: onSolid, borderRadius: radius }}>
              {sampleOrControl('hero_cta_primary', primaryCta)} <ArrowRight className="w-3.5 h-3.5" />
            </a>
            <NavLoginButton to="/login" color={primaryInk} controls={controls} size="sm" className="hidden sm:inline-flex" />
            <button type="button" onClick={() => setMenu((v) => !v)} className="lg:hidden p-2 rounded-lg border" style={{ borderColor: `${primary}33`, color: primaryInk }}>
              {menu ? <X className="w-4 h-4" /> : <Menu className="w-4 h-4" />}
            </button>
          </div>
        </div>
        {menu && (
          <div className="lg:hidden border-t px-4 py-3 space-y-2" style={{ borderColor: `${primary}1f` }}>
            {navLinks.map((l) => (
              l.id === 'notices' ? (
                <NavNoticePill
                  key={l.id}
                  to={l.to}
                  id={l.id}
                  label={tn(controls, l.id, l.label)}
                  active={activePage === l.id}
                  color={primaryInk}
                  size="sm"
                  onClick={() => setMenu(false)}
                  className="mt-1"
                />
              ) : (
                <a key={l.id} href={l.to} onClick={() => setMenu(false)} className="block text-xs font-bold py-1.5" style={{ color: ink }}>
                  {tn(controls, l.id, l.label)}
                </a>
              )
            ))}
            <NavLoginButton
              to="/login"
              color={primary}
              controls={controls}
              size="sm"
              onClick={() => setMenu(false)}
              className="mt-1"
            />
          </div>
        )}
      </header>

      <AnnouncementBar
        w={w}
        accent={accent}
        items={[
          notices?.[0]?.title,
          notices?.[1]?.title,
        ]}
      />

        {activePage === 'notices' ? (
          <NoticeBoard
            notices={notices}
            pal={pal}
            brand={brand}
            site={w}
          controls={controls}
          copy={noticeMeta?.copy}
          category={noticeMeta?.category}
          sample={Boolean(isSample)}
          />
        ) : customPage ? (
        <CustomPageView
          page={customPage}
          controls={controls}
          category={w?.category || w?.business_category || w?.theme_category || 'school'}
          pal={pal}
          index={customPage.index}
          backHref={(pageNav.find((l) => l.id === 'home') || {}).to || ''}
          backLabel="Home"
        />
      ) : homeSectionOrder
          .map((id) => {
            const node = renderSection(id);
            // Hero variants return their own <section> without a key — wrap so the
            // list never triggers the React "unique key" warning.
            if (!node) return null;
            return (
              <React.Fragment key={id}>
                {/* Sections the client added above this one (WordPress-style insert). */}
                {!customPage && <PageBlocks w={w || {}} pal={pal} page={activePage} anchor={id} />}
                <InsertSlot before={id} label={sectionPlainName(id)} />
                <SectionSkin skin={skins[id]} id={id} primary={primary}>
                  {node}
                </SectionSkin>
              </React.Fragment>
            );
          })
          .filter(Boolean)}

      {/* Everything the client added without naming a position sits above the footer. */}
      {!customPage && <PageBlocks w={w || {}} pal={pal} page={activePage} anchor="" />}

      {sectionOn(controls, 'footer') && (
        <SiteFooter w={w || {}} slug={slug} siteBase={siteBase} qs={qs} pal={pal} waHref={waHref} nav={navLinks} variant="minimal" sampleNote={isSample ? (content.footer_note || '') : ''} />
      )}
      {stickyContact ? (
        <div className="md:hidden fixed bottom-0 inset-x-0 z-40 border-t bg-white/95 backdrop-blur px-3 py-2 flex gap-2">
          <a
            href={`tel:${String(w?.phone || content.contact?.phone || '').replace(/\s+/g, '')}`}
            className="flex-1 inline-flex items-center justify-center gap-1.5 py-2.5 text-xs font-extrabold uppercase tracking-wide"
            style={{ background: solid, color: onSolid, borderRadius: radius }}
          >
            <Phone className="w-3.5 h-3.5" /> Call
          </a>
          <a
            href={waHref || (String(w?.whatsapp || w?.phone || content.contact?.phone || '').replace(/\D/g, '') ? `https://wa.me/${String(w?.whatsapp || w?.phone || content.contact?.phone || '').replace(/\D/g, '')}` : '#contact')}
            className="flex-1 inline-flex items-center justify-center gap-1.5 py-2.5 text-xs font-extrabold uppercase tracking-wide border"
            style={{ borderColor: primaryInk, color: primaryInk, borderRadius: radius }}
          >
            <MessageCircle className="w-3.5 h-3.5" /> WhatsApp
          </a>
        </div>
      ) : null}
    </div>
  );
}
