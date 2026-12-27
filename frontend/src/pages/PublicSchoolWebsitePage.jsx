import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useLocation, useNavigate, useParams, useSearchParams } from 'react-router-dom';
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
import { buildThemePalette } from '../lib/brandTheme';
import { brandColorOverride, resolveFontChoice } from '../lib/siteFonts';
import { getThemeImages } from '../lib/themeImages';
import { mapEmbedUrl } from '../lib/mapEmbed';
import { getThemeControls, inquiryPlaceholder, requiredMark } from '../lib/themeControls';
import { composeLeadMessage, enquiryFieldAttrs, missingLeadField, sanitizePhoneInput, validateEnquiryLead } from '../lib/enquiryFormValidation';
import { showEnquiryReceivedToast } from '../lib/enquiryUiCopy';
import { siteNav, themeNavItems } from '../lib/siteNav';
import { siteCopy } from '../lib/siteCategoryCopy';
import { findPage } from '../lib/sitePages';
import InlineEditLayer from '../components/themes/InlineEditLayer';
import CustomPageView from '../components/themes/CustomPageView';
import useSiteInlineEdit from '../components/themes/useSiteInlineEdit';
import { siteBasePath, sitePrefix } from '../lib/siteRoutes';
import SiteFooter from '../components/themes/SiteFooter';
import SiteTopBar from '../components/themes/SiteTopBar';
import NavNoticePill from '../components/themes/NavNoticePill';
import NavLoginButton from '../components/themes/NavLoginButton';
import { admissionSession } from '../lib/session';
import OrchidsThemeView from '../components/themes/OrchidsThemeView';
import DisEdgeThemeView from '../components/themes/DisEdgeThemeView';
import GoenkaThemeView from '../components/themes/GoenkaThemeView';
import GenericThemeView from '../components/themes/GenericThemeView';
import AnnouncementBar from '../components/themes/AnnouncementBar';
import WebsiteFontScope from '../components/WebsiteFontScope';
import SocialLinks from '../components/themes/SocialLinks';
import NoticeBoard from '../components/themes/NoticeBoard';
import ReviewsSection from '../components/themes/ReviewsSection';
import EnquirySubmitSuccess, { EnquirySubmitErrorBanner } from '../components/themes/EnquiryFormFeedback';
import ContactLeadForm from '../components/themes/ContactLeadForm';
import { INLINE_MSG, keepEditParam } from '../lib/inlineEditor';
import { onEditorEvent } from '../lib/editorBus';
import { editorPages as buildEditorPages } from '../lib/siteEditorPages';
import { PageSkeleton } from '../components/ui/Loading';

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
  // Category-less previews keep the school wording; any other category preview
  // must not inherit the render host's CBSE board / campus copy.
  const cat = get('cat') || site.category || 'school';
  const edu = ['school', 'coaching', 'university'].includes(cat);
  const name = get('name') || site.brand_name;
  const city = get('city') || site.city || SAMPLE_IDENTITY.city;
  const board = edu
    ? (get('board') || String(site.board || 'CBSE').split('·')[0].replace(/affiliat(ed|ion)/gi, '').trim() || 'CBSE')
    : '';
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
    tagline: tagline || (edu
      ? `Inspiring Excellence in Education · ${city}`
      : (site.tagline || `${site.theme_label || 'Our team'} · ${city}`)),
    hero_title: edu ? `Shaping Bright Futures at ${name}` : (site.hero_title || `Welcome to ${name}`),
    hero_subtitle: edu
      ? `${board}-affiliated campus in ${city} offering smart classrooms, holistic academics, sports & online admissions for Session ${admissionSession(site)}.`
      : `${site.theme_label || ''}${site.theme_label ? ' · ' : ''}${city}`.trim(),
    about_title: `About ${name}`,
    about_description: edu
      ? `A modern co-educational campus committed to strong academic foundations, modern classrooms, dedicated mentorship, and all-round student development at ${name}.`
      : (site.about_description || `${name} — trusted service, transparent pricing and a team that answers when you need them.`),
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
    hero_title: `Shaping Bright Futures at ${SAMPLE_IDENTITY.brand_name}`,
    hero_subtitle: `${board}-affiliated campus in ${SAMPLE_IDENTITY.city} offering smart classrooms, holistic academics, sports & online admissions for Session ${admissionSession(site)}.`,
    about_title: `About ${name}`,
    about_description:
      `A modern co-educational campus committed to strong academic foundations, modern STEM labs, dedicated mentorship, and all-round student development at ${name}.`,
  };
}

export default function PublicSchoolWebsitePage({ slugOverride = '' }) {
  const params = useParams() || {};
  const navigate = useNavigate();
  const section = params.section;
  const slug = (slugOverride || params.slug || '').toLowerCase();
  const urlPrefix = String(params.sitePrefix || '').toLowerCase();
  const [searchParams] = useSearchParams();
  const previewTheme = searchParams.get('preview_theme') || '';
  const previewToken = searchParams.get('preview_token') || '';
  // `own=1` keeps the school's real data while previewing another theme
  // (client dashboard). Without it, portfolio previews use sample identity.
  const ownPreview = searchParams.get('own') === '1';
  const PAGE_KEYS = ['notices', 'admissions', 'academics', 'gallery', 'about', 'contact'];
  const activePage = PAGE_KEYS.includes(section) ? section : 'home';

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

  const [contact, setContact] = useState({ name: '', phone: '', email: '', message: '', preferred_date: '', preferred_slot: '' });
  const [sendingContact, setSendingContact] = useState(false);
  const [contactDone, setContactDone] = useState(false);
  const [contactDoneMessage, setContactDoneMessage] = useState('');
  const [contactFormError, setContactFormError] = useState('');

  function resetContactForm() {
    setContactDone(false);
    setContactDoneMessage('');
    setContactFormError('');
  }
  const [admInquiry, setAdmInquiry] = useState({ name: '', phone: '', email: '', message: '' });
  const [sendingAdmInquiry, setSendingAdmInquiry] = useState(false);
  const [admInquiryDone, setAdmInquiryDone] = useState(false);
  const [admInquiryDoneMessage, setAdmInquiryDoneMessage] = useState('');
  const [admInquiryFormError, setAdmInquiryFormError] = useState('');

  function resetAdmInquiryForm() {
    setAdmInquiryDone(false);
    setAdmInquiryDoneMessage('');
    setAdmInquiryFormError('');
  }
  // The editor asks the page to open a freshly created page. Routing happens
  // right here (client-side) so the editing panel and every unsaved value stay
  // alive — the iframe is never reloaded.
  const siteBaseRef = useRef('');
  useEffect(() => {
    return onEditorEvent((name, detail) => {
      const nextSlug = String(detail?.slug || '').trim();
      if (name !== 'goto-page' || !nextSlug) return;
      const base = siteBaseRef.current || window.location.pathname.replace(/\/[^/]+$/, '');
      navigate(`${base}/${nextSlug}`);
    });
  }, [navigate]);

  useEffect(() => {
    setMobileMenu(false);
    window.scrollTo({ top: 0, behavior: 'instant' });
  }, [activePage, slug]);

  // Same-page menu links (`#about`, `#gallery` …) come from react-router, which
  // never scrolls to the anchor itself — do it here, after the section mounts.
  const { hash: locationHash } = useLocation();
  useEffect(() => {
    if (!locationHash || locationHash.length < 2) return undefined;
    const id = decodeURIComponent(locationHash.slice(1));
    let tries = 0;
    const timer = setInterval(() => {
      const el = document.getElementById(id);
      if (el) {
        clearInterval(timer);
        el.scrollIntoView({ behavior: 'smooth', block: 'start' });
      } else if (++tries > 25) {
        clearInterval(timer);
      }
    }, 80);
    return () => clearInterval(timer);
  }, [locationHash, activePage, slug, data]);

  // Real clients get their own browser-tab title / meta description.
  useEffect(() => {
    const w = data?.website;
    if (!w?.brand_name) return undefined;
    const previous = document.title;
    document.title = w.tagline ? `${w.brand_name} | ${w.tagline}` : w.brand_name;
    return () => {
      document.title = previous;
    };
  }, [data?.website?.brand_name, data?.website?.tagline]);

  // Canonical URL. A client's own domain is their real home, so `www.` and the
  // apex must not be treated as two sites: both point at the apex. On the
  // platform host the canonical is the hosted page itself.
  useEffect(() => {
    const w = data?.website;
    if (!w?.brand_name) return undefined;

    const host = window.location.hostname.toLowerCase();
    const isPlatformHost =
      host === 'localhost' ||
      host === '127.0.0.1' ||
      host === 'selectionaim.com' ||
      /\.(selectionaim\.com|run\.app|web\.app|firebaseapp\.com|vercel\.app|netlify\.app)$/.test(host);
    const canonical = isPlatformHost
      ? `${window.location.origin}${window.location.pathname}`
      : `https://${host.replace(/^www\./, '')}${window.location.pathname}`;

    const upsert = (tag, attrs, valueKey, value) => {
      const selector = attrs.rel ? `link[rel="${attrs.rel}"]` : `meta[property="${attrs.property}"]`;
      const existing = document.head.querySelector(selector);
      if (existing) {
        const previousValue = existing.getAttribute(valueKey) || '';
        existing.setAttribute(valueKey, value);
        return () => existing.setAttribute(valueKey, previousValue);
      }
      const el = document.createElement(tag);
      Object.entries(attrs).forEach(([k, v]) => el.setAttribute(k, v));
      el.setAttribute(valueKey, value);
      document.head.appendChild(el);
      return () => el.remove();
    };

    const restores = [
      upsert('link', { rel: 'canonical' }, 'href', canonical),
      upsert('meta', { property: 'og:url' }, 'content', canonical),
      upsert('meta', { property: 'og:title' }, 'content', w.brand_name),
    ];
    return () => restores.forEach((restore) => restore());
  }, [data?.website?.brand_name, slug]);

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

  // Live preview push from the admin editor: the page itself is inside an
  // iframe, so the saved record is merged in place instead of reloading the
  // whole site (a reload used to close the editor panel on every nav click).
  useEffect(() => {
    if (window.parent === window) return undefined;
    function onLivePatch(event) {
      const msg = event.data;
      if (!msg || msg.type !== INLINE_MSG || msg.action !== 'site-updated' || !msg.website) return;
      setData((prev) => (prev ? { ...prev, website: { ...prev.website, ...msg.website } } : prev));
    }
    window.addEventListener('message', onLivePatch);
    return () => window.removeEventListener('message', onLivePatch);
  }, []);

  // Canonical public URL: the category namespace, never `/school` for a tax,
  // gym or hospital site. Legacy /school/<slug> links are upgraded in place so
  // old emails and bookmarks keep working without a server redirect.
  const canonicalPrefix = sitePrefix(data?.website?.category || '');
  useEffect(() => {
    if (slugOverride) return; // subdomain hosting keeps its own flat URLs
    if (!data?.website || previewTheme || previewToken) return;
    if (urlPrefix === canonicalPrefix) return;
    const rest = section ? `/${section}` : '';
    const q = searchParams.toString();
    const hash = window.location.hash || '';
    navigate(`/${canonicalPrefix}/${slug}${rest}${q ? `?${q}` : ''}${hash}`, { replace: true });
  }, [data, urlPrefix, canonicalPrefix, slug, section, previewTheme, previewToken, searchParams, navigate, slugOverride]);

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
    const check = validateEnquiryLead(admInquiry);
    if (!check.ok) {
      setAdmInquiryFormError(check.error);
      setAdmInquiryDone(false);
      return;
    }
    setAdmInquiryFormError('');
    setSendingAdmInquiry(true);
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
      if (!res.ok) throw new Error(json.detail || 'Unable to send enquiry');
      setAdmInquiry({ name: '', phone: '', email: '', message: '' });
      setAdmInquiryDone(false);
      showEnquiryReceivedToast(toast, json, data?.website?.brand_name);
    } catch (err) {
      setAdmInquiryFormError(err.message || 'Unable to send enquiry');
      setAdmInquiryDone(false);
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
    const bookingSlots = Boolean(data?.website?.theme_design?.booking_slots);
    const leadFields = Array.isArray(data?.website?.theme_design?.lead_fields)
      ? data.website.theme_design.lead_fields
      : [];
    if (bookingSlots && !String(contact.preferred_date || '').trim()) {
      setContactFormError('Please choose a preferred date.');
      setContactDone(false);
      return;
    }
    if (bookingSlots && !String(contact.preferred_slot || '').trim()) {
      setContactFormError('Please choose a preferred time slot.');
      setContactDone(false);
      return;
    }
    const leadGap = missingLeadField(contact, leadFields);
    if (leadGap) {
      setContactFormError(leadGap);
      setContactDone(false);
      return;
    }
    const message = composeLeadMessage(contact, { leadFields, bookingSlots });
    const check = validateEnquiryLead({ ...contact, message });
    if (!check.ok) {
      setContactFormError(check.error);
      setContactDone(false);
      return;
    }
    setContactFormError('');
    setSendingContact(true);
    try {
      // Track which theme/page the lead came from (same 3 fields on every theme).
      const payload = {
        name: contact.name,
        phone: contact.phone,
        email: contact.email,
        message,
        source_page: activePage === 'contact' ? 'contact' : 'school_website',
      };
      const res = await fetch(`/api/v1/public/school/${slug}/inquiry`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.detail || 'Unable to send');
      setContact({ name: '', phone: '', email: '', message: '', preferred_date: '', preferred_slot: '' });
      setContactDone(false);
      showEnquiryReceivedToast(toast, json, data?.website?.brand_name);
    } catch (err) {
      setContactFormError(err.message || 'Unable to send your message.');
      setContactDone(false);
    } finally {
      setSendingContact(false);
    }
  }

  // Every hook below runs on every render, including the loading and not-found
  // renders, so the early returns live AFTER the last hook (see below).
  const site = data?.website || null;
  const isDraftPreview = Boolean(searchParams.get('pv_name') || searchParams.get('pv_draft'));
  // `own=1` means "preview another design with MY data" — real copy, no demo text.
  const sampleMode = Boolean(previewTheme) && !ownPreview;
  const w = site
    ? sampleMode
      ? (isDraftPreview ? draftIdentity(site, searchParams) : sampleIdentity(site))
      : site
    : null;
  const notices = data?.notices || [];
  const noticeMeta = data?.notice_meta || null;
  const controls = getThemeControls(w);
  const pal = buildThemePalette(brandColorOverride(controls) || w?.theme_swatch || w?.theme_color);
  // Client-added pages (Add → Page): a real URL segment resolves to the page by
  // slug/id, so /school/{slug}/{page-slug} renders inside every theme family.
  const matchedPage = site && section && !PAGE_KEYS.includes(section) ? findPage(controls, section) : null;
  const customPage = matchedPage || null;
  const currentPage = customPage ? customPage.id : activePage;
  const { editMode, ed, edImg, edLogo, t, ts, tn } = useSiteInlineEdit(w);
  // Preview links keep their token + edit mode on every internal navigation,
  // otherwise a draft site 404s the moment a menu link is clicked.
  const qsParams = new URLSearchParams();
  if (previewTheme) qsParams.set('preview_theme', previewTheme);
  if (previewToken) qsParams.set('preview_token', previewToken);
  if (previewTheme && ownPreview) qsParams.set('own', '1');
  if (searchParams.get('edit') === '1') qsParams.set('edit', '1');
  if (searchParams.get('chrome') === 'host') qsParams.set('chrome', 'host');
  const qs = qsParams.toString() ? `?${qsParams.toString()}` : '';
  // Industry namespace for every internal link: `/tax/kumar-tax`, `/gym/iron-house`.
  const siteBase = siteBasePath(site?.category || w?.category, slug);
  siteBaseRef.current = siteBase;

  // Every theme carries its own navbar (Tax → Services / Individuals, University
  // → Programmes / Placements) — the same one the Design Portfolio preview shows.
  const navLinks = site
    ? themeNavItems(w.theme_content, slug, qs, w.theme_design, '', w, getThemeControls(w), canonicalPrefix) ||
      siteNav(getThemeControls(w), slug, qs, canonicalPrefix)
    : [];
  // Inside the visual editor every internal link must keep `?edit=1`. Without
  // this a client-added page (Resources) opens read-only and its elements stop
  // being editable — the homepage section anchors worked, pages did not.
  if (editMode) {
    navLinks.forEach((link, i) => {
      navLinks[i] = { ...link, to: keepEditParam(link.to) };
    });
  }
  // Pharmacy stores publish a QR price list; surface it in the live site navbar
  // (never on subdomain hosting, where only website routes exist).
  const isPharmacySite = String(site?.category || w?.category || '').toLowerCase() === 'pharmacy';
  if (isPharmacySite && !slugOverride && site) {
    navLinks.push({ id: 'price_list', label: 'Price List', to: `/pharmacy/${slug}/catalog` });
    // UP FSDA disclosure: licence + registered pharmacist + weekly stock.
    navLinks.push({ id: 'compliance', label: 'Licence & Pharmacist', to: `/pharmacy/${slug}/compliance` });
  }

  // ── Editor bridge: which page is open, and which pages exist ────────────────
  // The console editor needs to know the page list to offer a switcher, and the
  // in-frame panel needs the current page to list that page's elements. Both are
  // published on <body> only in edit mode, so a visitor's DOM is unchanged.
  const editorPages = useMemo(() => {
    const rows = buildEditorPages({ navLinks, controls });
    return rows.map((row) => ({
      id: row.id,
      label: row.label,
      // For a single-page (AI) layout the page is a section anchor, not a URL.
      section: row.section,
      anchor: row.mode === 'anchor' ? row.section : '',
      href: row.to,
      hidden: row.hidden,
    }));
  }, [navLinks, controls]);

  useEffect(() => {
    if (!editMode) return undefined;
    document.body.dataset.sitePage = currentPage || 'home';
    document.body.dataset.sitePages = JSON.stringify(editorPages);
    // The removal ledger, so the in-frame panel can list (and restore) everything
    // this site deleted without a second API call. Written only when it changes,
    // because this effect also runs on every re-render.
    const removedJson = JSON.stringify(
      Array.isArray(controls?.removed_items) ? controls.removed_items : []
    );
    if (document.body.dataset.siteRemoved !== removedJson) {
      document.body.dataset.siteRemoved = removedJson;
    }
    // Tell the console which page is open and which pages exist, so its switcher
    // mirrors this theme's real navbar (no hardcoded page lists anywhere).
    try {
      window.parent?.postMessage(
        {
          type: INLINE_MSG,
          action: 'page-state',
          page: currentPage || 'home',
          pages: editorPages.map(({ id, label, section, anchor, href }) => ({ id, label, section, anchor, href })),
        },
        '*'
      );
    } catch {
      /* cross-origin parent — nothing to do */
    }
    return undefined;
  }, [editMode, currentPage, editorPages, controls]);

  // The in-frame panel asks to switch page (chips) — same router call as a nav
  // click, so nothing in the editor reloads.
  useEffect(() => {
    if (!editMode) return undefined;
    const onLocalPage = (event) => {
      const wanted = String(event?.detail?.page || '').trim();
      if (!wanted) return;
      const row = editorPages.find((r) => r.id === wanted || r.section === wanted);
      if (!row) return;
      if (row.anchor) {
        document.getElementById(row.anchor)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
        return;
      }
      if (row.href) navigate(row.href);
    };
    window.addEventListener('site:open-page', onLocalPage);
    return () => window.removeEventListener('site:open-page', onLocalPage);
  }, [editMode, editorPages, navigate]);

  // Let the panel know the page changed so it re-scans that page's elements.
  useEffect(() => {
    if (!editMode) return undefined;
    window.dispatchEvent(new CustomEvent('site:page-changed', { detail: { page: currentPage || 'home' } }));
    return undefined;
  }, [editMode, currentPage]);

  // The console (or the in-frame panel) asks for a page: route there client-side
  // and, for the single-page AI layout, scroll to the matching section instead.
  useEffect(() => {
    if (!editMode) return undefined;
    const onHostPage = (event) => {
      const msg = event.data;
      if (!msg || msg.type !== INLINE_MSG || msg.action !== 'open-page') return;
      const wanted = String(msg.page || '').trim();
      if (!wanted) return;
      const row = editorPages.find((r) => r.id === wanted || r.section === wanted);
      if (!row) return;
      if (row.anchor) {
        document.getElementById(row.anchor)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
        return;
      }
      if (row.href) navigate(row.href);
    };
    window.addEventListener('message', onHostPage);
    return () => window.removeEventListener('message', onHostPage);
  }, [editMode, editorPages, navigate]);

  // In the editor, a nav click must NOT reload the frame: a reload closes the
  // panel, drops the unsaved draft and loses the undo history. Only plain
  // left-clicks on links that stay inside this site are rerouted; forms, the
  // WhatsApp/help CTAs, downloads, new tabs and external links are untouched.
  useEffect(() => {
    if (!editMode) return undefined;
    const onClick = (event) => {
      if (event.defaultPrevented) return;
      if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      const anchor = event.target?.closest?.('a[href]');
      if (!anchor) return;
      if (anchor.target && anchor.target !== '_self') return;
      if (anchor.hasAttribute('download')) return;
      const href = anchor.getAttribute('href') || '';
      if (!href.startsWith('/') || href.startsWith('//')) return;
      const base = siteBaseRef.current;
      if (!base || !(href === base || href.startsWith(`${base}/`) || href.startsWith(`${base}?`))) return;
      event.preventDefault();
      navigate(href);
      try {
        window.parent?.postMessage({ type: INLINE_MSG, action: 'page-changed', href }, '*');
      } catch {
        /* cross-origin parent — nothing to do */
      }
    };
    document.addEventListener('click', onClick, true);
    return () => document.removeEventListener('click', onClick, true);
  }, [editMode, navigate]);

  // ── Early returns AFTER every hook ─────────────────────────────────────────
  // A hook may never sit below a conditional `return`: the first paint is the
  // loading state, so the hook list would grow on the second render and React
  // throws "Rendered more hooks than during the previous render".
  if (loading) {
    return <PageSkeleton variant="site" />;
  }

  if (notFound || !site) {
    return (
      <div className="min-h-screen flex flex-col items-center justify-center bg-white p-6 text-center space-y-3">
        <GraduationCap className="w-10 h-10 text-neutral-400" />
        <h1 className="text-xl font-bold text-neutral-900">Website Not Found</h1>
        <p className="text-xs text-neutral-500">This website has not been published yet.</p>
        <Link to="/" className="px-4 py-2 bg-neutral-900 text-white text-xs font-semibold">Back to Home</Link>
      </div>
    );
  }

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
    // A pharmacy is not selling admissions — the prefilled message asks about
    // medicine availability instead of an academic session.
    isPharmacySite
      ? `Hello ${w.brand_name}, I would like to check medicine availability and price.`
      : `Hello ${w.brand_name}, I would like information about admissions for ${admissionSession(w)}.`,
  );

  // Plan gate: the free tier has no enquiry form, so every form is replaced by
  // the phone / WhatsApp fallback and the API rejects posts anyway.
  const inquiriesEnabled = data?.inquiries_enabled !== false;

  const themeKey = (w.theme_layout || w.theme_color || '').toLowerCase();
  const sharedThemeProps = {
    slug,
    qs,
    siteBase,
    sitePrefixKey: canonicalPrefix,
    activePage: currentPage,
    customPage,
    w,
    notices,
    noticeMeta,
    pal,
    waHref,
    isSample: sampleMode,
    admForm,
    setAdmForm,
    handleAdmissionSubmit,
    submittingAdm,
    submittedRef,
    contact,
    setContact,
    handleContactSubmit,
    sendingContact,
    contactDone,
    contactDoneMessage,
    contactFormError,
    resetContactForm,
    leadFormsEnabled: inquiriesEnabled,
    admInquiry,
    setAdmInquiry,
    handleAdmissionInquirySubmit,
    sendingAdmInquiry,
    admInquiryDone,
    admInquiryDoneMessage,
    admInquiryFormError,
    resetAdmInquiryForm,
    mapUrl: mapEmbedUrl(w.google_maps_url),
    navItems: navLinks,
    hasAdmissionForm: inquiriesEnabled,
    hasEnquiryForm: false,
  };

  // AI-designed themes carry their own layout spec + copy → data-driven renderer.
  // Must be checked BEFORE the base-layout branches: an AI theme also stores a
  // base layout, but its section order/palette must win.
  if (w.theme_design && Array.isArray(w.theme_design.sections) && w.theme_design.sections.length) {
    return (
      <WebsiteFontScope website={w}>
        <GenericThemeView {...sharedThemeProps} />
      </WebsiteFontScope>
    );
  }
  if (themeKey === 'crimson') {
    return (
      <WebsiteFontScope website={w}>
        <OrchidsThemeView {...sharedThemeProps} />
      </WebsiteFontScope>
    );
  }
  if (themeKey === 'royal') {
    return (
      <WebsiteFontScope website={w}>
        <DisEdgeThemeView {...sharedThemeProps} />
      </WebsiteFontScope>
    );
  }
  if (themeKey === 'indigo') {
    return (
      <WebsiteFontScope website={w}>
        <GoenkaThemeView {...sharedThemeProps} />
      </WebsiteFontScope>
    );
  }

  // A client-added page on the classic layout: header + the page body itself.
  if (customPage) {
    return (
      <WebsiteFontScope website={w}>
        <div className="min-h-screen bg-white">
          <header className="border-b border-neutral-200 bg-white">
            <div className="max-w-6xl mx-auto px-5 h-16 flex items-center justify-between gap-3">
              <Link to={`${siteBase}${qs}`} className="flex items-center gap-2 min-w-0">
                <span className="w-9 h-9 rounded-full flex items-center justify-center text-white text-xs font-black" style={{ background: pal.s600 }}>
                  {(w.brand_name || 'S').slice(0, 2).toUpperCase()}
                </span>
                <span className="font-black text-sm truncate" style={{ color: pal.s600 }}>{w.brand_name}</span>
              </Link>
              <nav className="hidden sm:flex items-center gap-4">
                {navLinks.slice(0, 8).map((l) => (
                  <a key={l.id} href={l.to} className="text-[11px] font-bold uppercase tracking-wide text-neutral-600 hover:text-neutral-900">
                    {l.label}
                  </a>
                ))}
              </nav>
            </div>
          </header>
          <CustomPageView page={customPage} controls={controls} category={w?.category || w?.theme_category || 'school'} pal={pal} index={customPage.index} backHref={`${siteBase}${qs}`} />
          <SiteFooter w={w} slug={slug} siteBase={siteBase} qs={qs} pal={pal} waHref={waHref} nav={navLinks} variant="light" />
        </div>
      </WebsiteFontScope>
    );
  }

  // Ticker items matching DPS top bar
  const tickerItems = [
    w.admissions_open
      ? `${String(siteCopy(w?.category || site?.category || 'school').admissionsOpen || 'Admissions open').toUpperCase()} — ${admissionSession(w)}`
      : null,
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
      headline: `ADMISSIONS OPEN ${admissionSession(w)}`,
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

  const visibleNotices = showAllNotices ? notices : notices.slice(0, 3);

  const initials = (name) =>
    (name || 'S')
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((p) => p[0].toUpperCase())
      .join('');

  return (
    <WebsiteFontScope website={w}>
    <div
      className="min-h-screen flex flex-col bg-white text-neutral-800 relative"
      data-site-root="1"
      data-site-brand-color={brandColorOverride(controls)}
      data-site-section-style={JSON.stringify(controls?.section_style || {})}
      data-site-sections={JSON.stringify(controls?.sections || {})}
      data-site-font={JSON.stringify({
        family: resolveFontChoice(w).family || '',
        scope: resolveFontChoice(w).scope || 'all',
        weight: resolveFontChoice(w).weight || 'regular',
      })}
    >
      <InlineEditLayer enabled={editMode} />
      {/* 1. Utility strip — phone + email + admission session (same on every theme) */}
      <SiteTopBar w={w} slug={slug} siteBase={siteBase} qs={qs} pal={pal} />

      {/* 1b. Announcement bar — editable, colourable, removable (all categories) */}
      <AnnouncementBar w={w} items={tickerText} accent={pal.s600} marquee />

      {/* 2. Clean White Institutional Header */}
      <header className="sticky top-0 z-50 bg-white/95 backdrop-blur border-b border-neutral-200/80 shadow-sm">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 h-20 flex items-center justify-between gap-4">
          <Link to={`${siteBase}${qs}`} className="flex items-center gap-3 min-w-0">
            <div
              className="w-12 h-12 flex items-center justify-center shrink-0 overflow-hidden"
              style={{
                border: `1.5px solid ${pal.s600}`,
                borderRadius: '10px',
                backgroundColor: '#fff',
              }}
            >
              {w.logo_url ? (
                <img src={resolveMediaUrl(w.logo_url)} {...edImg('logo_url')} alt={w.brand_name} className="w-full h-full object-contain p-1" />
              ) : (
                <span {...edLogo()} className="inline-flex items-center justify-center w-full h-full">
                  <GraduationCap className="w-6 h-6" style={{ color: pal.s600 }} />
                </span>
              )}
            </div>
            <div className="min-w-0 leading-tight">
              <span
                className="block font-black text-xs sm:text-sm uppercase tracking-tight line-clamp-2 max-w-[190px] sm:max-w-[230px]"
                style={{ color: pal.s600 }}
              >
                {ed('brand_name', w.brand_name)}
              </span>
            </div>
          </Link>

          <nav className="hidden md:flex items-center gap-4 lg:gap-6">
            {navLinks.map((l) => {
              const active = activePage === l.id;
              return l.id === 'notices' ? (
                <NavNoticePill key={l.id} to={l.to} id={l.id} label={tn(controls, l.id, l.label)} active={active} color={pal.s600} />
              ) : (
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
                  {tn(controls, l.id, l.label)}
                </Link>
              );
            })}
          </nav>

          <div className="flex items-center gap-1.5 shrink-0">
            <NavLoginButton
              to="/login"
              color={pal.s600}
              size="sm"
              className="hidden sm:inline-flex"
            />
            <button
              type="button"
              onClick={() => setMobileMenu(true)}
              className="md:hidden p-2 border border-neutral-200 text-neutral-700"
              aria-label="Open menu"
            >
              <Menu className="w-5 h-5" />
            </button>
          </div>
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
                    className="px-3 py-2.5 text-xs font-bold uppercase tracking-wider"
                    style={
                      activePage === l.id
                        ? { backgroundColor: pal.s50, color: pal.s600 }
                        : { color: '#374151' }
                    }
                  >
                    {tn(controls, l.id, l.label)}
                  </Link>
                  )
                ))}
              </div>
            </div>
            <div className="space-y-2">
              <Link
                to={`${siteBase}/admissions${qs}`}
                className="block w-full py-3 text-center text-white text-xs font-bold uppercase tracking-wider"
                style={{ backgroundColor: pal.s600 }}
              >
                {t(controls, 'btn_enquire_now', 'Enquire Now')}
              </Link>
              <NavLoginButton
                to="/login"
                color={pal.s600}
                onClick={() => setMobileMenu(false)}
                className="w-full py-3 justify-center"
              />
            </div>
          </div>
        </div>
      )}

      {/* Floating Right-Edge "Enquire Now" Tab (DPS Style) */}
      {activePage !== 'admissions' && (
        <Link
          to={`${siteBase}/admissions${qs}`}
          className="fixed right-0 top-1/2 -translate-y-1/2 z-40 text-white text-[11px] font-bold tracking-wider px-2.5 py-4 shadow-lg hover:opacity-95 transition"
          style={{
            backgroundColor: pal.s600,
            writingMode: 'vertical-rl',
          }}
        >
          {t(controls, 'btn_enquire_now', 'Enquire Now')}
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
                {...edImg(`theme_images.${['classroom', 'hero_campus', 'admissions'][heroIdx % 3]}`)}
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
                  {heroIdx % 3 === 0
                    ? ed('hero_title', w.hero_title || `WELCOME TO ${w.brand_name}`)
                    : heroIdx % 3 === 2
                      ? ed('tagline', w.tagline || 'INSPIRING BRIGHT FUTURES EVERY DAY')
                      : activeSlide.headline}
                </h1>
              </div>
            </section>

            {/* About Section (Clean Centered White Block) */}
            <section id="about" className="scroll-mt-24 bg-white py-16 sm:py-24 px-5">
              <div className="max-w-2xl mx-auto">
                <h2 className="text-3xl sm:text-4xl font-black text-neutral-800 uppercase leading-tight tracking-tight">
                  {t(controls, 'label_about', 'ABOUT')}
                  <br />
                  {ed('brand_name', w.brand_name)}
                </h2>
                <p className="mt-5 text-sm text-neutral-600 leading-7">
                  {ed('about_description', w.about_description || w.hero_subtitle || '', 'longtext')}
                </p>
                {(w.leader_name || w.principal_name) && (w.leader_quote || w.principal_message) && (
                  <div className="mt-7 flex items-start gap-4 border-l-4 pl-4 sm:pl-5" style={{ borderColor: pal.s600 }}>
                    {w.leader_photo_url ? (
                      <img
                        src={resolveMediaUrl(w.leader_photo_url)}
                        {...edImg('leader_photo_url')}
                        onError={onMediaError('leader')}
                        alt={w.leader_name || w.principal_name}
                        className="w-14 h-14 rounded-full object-cover shrink-0 ring-2 ring-neutral-200"
                      />
                    ) : (
                      <div
                        className="w-14 h-14 rounded-full text-white text-base font-black flex items-center justify-center shrink-0"
                        style={{ backgroundColor: pal.s600 }}
                      >
                        {initials(w.leader_name || w.principal_name)}
                      </div>
                    )}
                    <div>
                      <p className="text-[10px] font-bold uppercase tracking-widest text-neutral-500">
                        {w.leader_designation ? `${w.leader_designation}'s Message` : 'Leadership Message'}
                      </p>
                      <p className="mt-1 text-sm italic leading-7 text-neutral-700">
                        “{ed('principal_message', w.leader_quote || w.principal_message || '', 'longtext')}”
                      </p>
                      <p className="mt-1 text-xs font-bold text-neutral-900">
                        — {ed('leader_name', w.leader_name || w.principal_name)}
                        {w.leader_designation ? `, ${w.leader_designation}` : ''}
                        {w.leader_experience ? ` · ${ed('leader_experience', w.leader_experience)}` : ''}
                      </p>
                    </div>
                  </div>
                )}
                <Link
                  to={`${siteBase}/about${qs}`}
                  className="inline-block mt-6 text-xs font-bold underline underline-offset-4 hover:opacity-80"
                  style={{ color: pal.s600 }}
                >
                  {t(controls, 'btn_view_all', 'View More')}
                </Link>
              </div>
            </section>

            {/* Full-Width Campus Architecture Carousel */}
            <section className="relative w-full h-[300px] sm:h-[440px] lg:h-[500px] bg-neutral-100 overflow-hidden">
              <img
                src={campusSlides[campusIdx % campusSlides.length]}
                {...edImg(`theme_images.${['hero_campus', 'stats_banner', 'enquiry_banner'][campusIdx % 3]}`)}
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
            <section id="programmes" className="scroll-mt-24 bg-white py-16 sm:py-24 px-5">
              <div className="max-w-5xl mx-auto">
                <h2 className="text-3xl sm:text-4xl font-black text-neutral-800 uppercase leading-tight tracking-tight text-center">
                  CHOOSE YOUR
                  <br />
                  {String(siteCopy(w?.category || site?.category || 'school').servicesPlural || 'Academics').toUpperCase()}
                </h2>

                <div className="mt-12 grid grid-cols-1 sm:grid-cols-3 gap-10">
                  {academicWings.map((wing) => (
                    <Link
                      key={wing.label}
                      to={`${siteBase}/academics${qs}`}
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
                                {admissionSession(w)}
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

            {/* Gallery — every uploaded photo + embedded videos */}
            <section id="gallery" className="scroll-mt-24 bg-white pt-10 pb-16 sm:pb-20 px-4 sm:px-6">
              <div className="max-w-6xl mx-auto">
                <h2 className="text-3xl sm:text-4xl font-black text-neutral-800 uppercase tracking-tight text-center">
                  GALLERY
                </h2>
                <div className="mt-10">
                  <GalleryShowcase
                    photos={w.photos}
                    photoLimit={w.gallery_photo_limit || 50}
                    videos={w.videos}
                    pal={pal}
                    accent={pal.s400}
                    brand={w.brand_name}
                    heading="Campus Photo Gallery"
                    videoHeading="Campus Video Gallery"
                  />
                </div>
              </div>
            </section>

            {/* Admissions Open Brand Banner (DPS Green + Yellow CTA Button) */}
            <section id="admissions" style={{ backgroundColor: pal.s600 }} className="scroll-mt-24 text-white overflow-hidden">
              <div className="max-w-6xl mx-auto px-5 sm:px-8 grid grid-cols-1 md:grid-cols-12 items-center gap-8">
                <div className="md:col-span-7 py-12 sm:py-16 space-y-5">
                  <p className="text-xs font-bold uppercase tracking-widest text-white/80">
                    {w.brand_name}
                  </p>
                  <h2 className="text-3xl sm:text-5xl font-black uppercase leading-none tracking-tight">
                    {t(controls, 'admissions_banner_title', 'ADMISSIONS OPEN')}
                    <br />
                    {admissionSession(w)}
                  </h2>
                  <Link
                    to={`${siteBase}/admissions${qs}`}
                    className="inline-flex items-center gap-2.5 px-7 py-3.5 bg-[#FACC15] hover:bg-[#EAB308] text-neutral-900 text-xs sm:text-sm font-extrabold uppercase tracking-wider transition"
                  >
                    {t(controls, 'btn_enquire_now', 'ENQUIRE NOW')}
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

            <ReviewsSection
              slug={slug}
              reviews={Array.isArray(w.reviews) ? w.reviews : []}
              summary={w.review_summary}
              reviewLabel={w.review_label || 'Parents & Students'}
              primary={pal.s600}
              accent="#FACC15"
              ink="#171717"
              radius="2px"
              isSample={sampleMode}
            />
          </>
        )}

        {/* -------- ADMISSIONS PAGE -------- */}
        {activePage === 'admissions' && (
          <>
            <div style={{ backgroundColor: pal.s600 }} className="text-white py-12 px-5">
              <div className="max-w-4xl mx-auto">
                <p className="text-xs font-bold uppercase tracking-widest text-white/80">
                  {et(controls, 'admissions_kicker', `Session ${admissionSession(w)} · ${w.admissions_open ? 'Admissions Open' : 'Closed'}`)}
                </p>
                <h1 className="text-2xl sm:text-4xl font-black uppercase tracking-tight mt-1">
                  {t(controls, 'admissions_page_title', 'Admission Enquiry')}
                </h1>
                {w.classes_offered && (
                  <p className="text-xs sm:text-sm text-white/85 mt-2">{et(controls, 'classes_offered', w.classes_offered)}</p>
                )}
              </div>
            </div>

            <section className="max-w-4xl mx-auto px-5 py-12 space-y-6">
              {!inquiriesEnabled ? (
                <div className="border border-neutral-200 p-8 text-center text-sm text-neutral-600 space-y-3">
                  <p>Online enquiries are not available on this website.</p>
                  <p className="font-semibold text-neutral-900">
                    {w.phone ? <a href={`tel:${w.phone}`} className="hover:underline">{w.phone}</a> : 'Please visit the campus office.'}
                  </p>
                  {waHref && (
                    <a
                      href={waHref}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex px-5 py-2.5 text-white text-xs font-bold uppercase tracking-wider items-center gap-2"
                      style={{ backgroundColor: pal.s600 }}
                    >
                      <MessageCircle className="w-4 h-4" /> {t(controls, 'contact_whatsapp_cta', 'WhatsApp Desk')}
                    </a>
                  )}
                </div>
              ) : w.admissions_open ? (
                admInquiryDone ? (
                  <div id="enquiry-form" className="lead-form-surface bg-white border border-neutral-200 p-6 sm:p-8 text-slate-900">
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
                <form
                  id="enquiry-form"
                  noValidate
                  onSubmit={handleAdmissionInquirySubmit}
                  className="lead-form-surface bg-white border border-neutral-200 p-6 sm:p-8 space-y-5 text-slate-900"
                >
                  <EnquirySubmitErrorBanner message={admInquiryFormError} />
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    <div>
                      <label className="block text-xs font-semibold text-neutral-600 mb-1">{t(controls, 'form_name', 'Your Name *')}</label>
                      <input
                        {...enquiryFieldAttrs.name}
                        value={admInquiry.name}
                        onChange={(e) => setAdmInquiry({ ...admInquiry, name: e.target.value })}
                        className="w-full px-3 py-2.5 text-sm border border-neutral-300 focus:outline-none"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-neutral-600 mb-1">{t(controls, 'form_phone', 'Phone / Mobile Number *')}</label>
                      <input
                        {...enquiryFieldAttrs.phone}
                        value={admInquiry.phone}
                        onChange={(e) =>
                          setAdmInquiry({ ...admInquiry, phone: sanitizePhoneInput(e.target.value) })
                        }
                        className="w-full px-3 py-2.5 text-sm text-slate-900 bg-white border border-neutral-300 focus:outline-none"
                      />
                    </div>
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-neutral-600 mb-1">{requiredMark(t(controls, 'form_email', 'Email *'))}</label>
                    <input
                      {...enquiryFieldAttrs.email}
                      value={admInquiry.email || ''}
                      onChange={(e) => setAdmInquiry({ ...admInquiry, email: e.target.value })}
                      className="w-full px-3 py-2.5 text-sm border border-neutral-300 focus:outline-none"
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
                    {sendingAdmInquiry ? t(controls, 'btn_sending', 'Submitting...') : t(controls, 'btn_submit_inquiry', 'Submit Inquiry')}
                  </button>
                </form>
                )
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
                <h1 className="text-2xl sm:text-4xl font-black uppercase tracking-tight">{t(controls, 'academics_page_title', 'Academics')}</h1>
                {w.classes_offered && <p className="text-xs sm:text-sm text-white/85 mt-1">{et(controls, 'academics_page_classes', w.classes_offered)}</p>}
              </div>
            </div>
            <section className="max-w-5xl mx-auto px-5 py-14">
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
                {(w.programs || []).map((p, idx) => (
                  <div key={idx} className="border border-neutral-200 p-6 bg-white space-y-2">
                    <span className="text-xs font-black tracking-widest" style={{ color: pal.s600 }}>
                      0{idx + 1}
                    </span>
                    <h2 className="text-base font-bold text-neutral-900">{ed(`programs.${idx}.title`, p.title)}</h2>
                    <p className="text-xs text-neutral-600 leading-relaxed">{ed(`programs.${idx}.description`, p.description, 'longtext')}</p>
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
                <h1 className="text-2xl sm:text-4xl font-black uppercase tracking-tight">{t(controls, 'gallery_page_title', 'Gallery')}</h1>
                <p className="text-xs sm:text-sm text-white/85 mt-1">{t(controls, 'gallery_page_subtitle', 'Student achievers and campus highlights')}</p>
              </div>
            </div>

            <section className="max-w-6xl mx-auto px-5 py-12 space-y-8">
              <GalleryShowcase
                photos={w.photos}
                photoLimit={w.gallery_photo_limit || 50}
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
                  {ed('about_title', w.about_title || `About ${w.brand_name}`)}
                </h1>
              </div>
            </div>
            <section className="max-w-4xl mx-auto px-5 py-14 space-y-8">
              <p className="text-sm text-neutral-700 leading-7">{ed('about_description', w.about_description, 'longtext')}</p>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 text-xs">
                <div className="p-4 border border-neutral-200"><span className="text-neutral-500 block">{t(controls, 'board_label', 'Board')}</span><strong className="text-neutral-900 mt-1 block">{et(controls, 'board_value', w.board || 'CBSE')}</strong></div>
                <div className="p-4 border border-neutral-200"><span className="text-neutral-500 block">{t(controls, 'affiliation_label', 'Affiliation No.')}</span><strong className="text-neutral-900 mt-1 block">{et(controls, 'affiliation_value', w.affiliation_no || 'Verified')}</strong></div>
                <div className="p-4 border border-neutral-200"><span className="text-neutral-500 block">{t(controls, 'school_code_label', 'School Code')}</span><strong className="text-neutral-900 mt-1 block">{et(controls, 'school_code_value', w.school_code || 'Verified')}</strong></div>
              </div>
              {(w.principal_message || w.leader_name) && (
                <div className="p-7 text-white grid sm:grid-cols-[auto,1fr] gap-5 items-start" style={{ backgroundColor: pal.s600 }}>
                  {w.leader_photo_url && (
                    <img
                      src={resolveMediaUrl(w.leader_photo_url)}
                      {...edImg('leader_photo_url')}
                      onError={onMediaError('leader')}
                      alt={w.leader_name || w.principal_name || 'Leader'}
                      className="w-24 h-24 object-cover rounded-full ring-2 ring-white/40"
                    />
                  )}
                  <div className="space-y-2">
                    <p className="text-xs font-bold uppercase tracking-widest text-white/75">
                      {w.leader_designation ? `${w.leader_designation}'s Message` : t(controls, 'principal_message_title', "Principal's Message")}
                    </p>
                    {w.principal_message && <p className="text-base italic leading-relaxed">"{ed('principal_message', w.principal_message, 'longtext')}"</p>}
                    {w.leader_quote && <p className="text-xs font-semibold text-white/85">{ed('leader_quote', w.leader_quote)}</p>}
                    {(w.leader_name || w.principal_name) && (
                      <p className="text-xs font-bold pt-2">
                        — {ed('leader_name', w.leader_name || w.principal_name)}
                        {w.leader_designation ? `, ${w.leader_designation}` : ', Principal'}
                        {w.leader_experience ? ` · ${ed('leader_experience', w.leader_experience)}` : ''}
                      </p>
                    )}
                  </div>
                </div>
              )}
            </section>
          </>
        )}

        {/* -------- NOTICES / UPDATES PAGE -------- */}
        {activePage === 'notices' && (
          <NoticeBoard
            notices={notices}
            pal={pal}
            brand={w.brand_name}
            site={w}
            controls={controls}
            copy={noticeMeta?.copy}
            category={noticeMeta?.category}
            sample={sampleMode}
          />
        )}

        {/* -------- CONTACT PAGE -------- */}
        {activePage === 'contact' && (
          <>
            <div style={{ backgroundColor: pal.s600 }} className="text-white py-12 px-5">
              <div className="max-w-5xl mx-auto">
                <h1 className="text-2xl sm:text-4xl font-black uppercase tracking-tight">{t(controls, 'contact_page_title', 'Contact Us')}</h1>
              </div>
            </div>
            <section className="max-w-5xl mx-auto px-5 py-14 space-y-8">
              <div className="border border-neutral-200 p-6 space-y-4">
                <h2 className="text-sm font-extrabold uppercase tracking-wider text-neutral-900">{t(controls, 'contact_office_title', 'Campus Office')}</h2>
                <div className="space-y-3 text-sm text-neutral-600">
                  {w.address && (
                    <p className="flex items-start gap-2.5">
                      <MapPin className="w-4 h-4 shrink-0 mt-0.5" style={{ color: pal.s600 }} />
                      <span>
                        {ed('address', w.address)}
                        {w.city && !w.address.toLowerCase().includes(w.city.toLowerCase()) ? `, ${w.city}` : ''}
                      </span>
                    </p>
                  )}
                  {w.phone && <p className="flex items-center gap-2.5"><Phone className="w-4 h-4 shrink-0" style={{ color: pal.s600 }} /> <a href={`tel:${w.phone}`} className="hover:underline">{ed('phone', w.phone)}</a></p>}
                  {w.email && <p className="flex items-center gap-2.5"><Mail className="w-4 h-4 shrink-0" style={{ color: pal.s600 }} /> <a href={`mailto:${w.email}`} className="hover:underline">{ed('email', w.email)}</a></p>}
                  {w.school_hours && <p className="flex items-center gap-2.5"><Clock className="w-4 h-4 shrink-0" style={{ color: pal.s600 }} /> <span>{ed('school_hours', w.school_hours)}</span></p>}
                </div>
                {waHref && (
                  <a
                    href={waHref}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex px-5 py-2.5 text-white text-xs font-bold uppercase tracking-wider items-center justify-center gap-2"
                    style={{ backgroundColor: pal.s600 }}
                  >
                    <MessageCircle className="w-4 h-4" /> {t(controls, 'contact_whatsapp_cta', 'WhatsApp Desk')}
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

              {inquiriesEnabled && (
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
                  subtitle={t(controls, 'contact_subtitle', 'Reach out for visits, consultations or general questions.')}
                  successTitle={t(controls, 'contact_success_title', 'Message received')}
                  successNote={t(controls, 'contact_success_note', 'Our team will review your message and respond shortly.')}
                  sendAnotherLabel={t(controls, 'btn_submit_another_contact', 'Send another message')}
                  t={t}
                  controls={controls}
                  isSample={sampleMode}
                  bookingSlots={Boolean(w.theme_design?.booking_slots)}
                  leadFields={Array.isArray(w.theme_design?.lead_fields) ? w.theme_design.lead_fields : []}
                />
              )}
            </section>
          </>
        )}
      </main>

      {/* Footer — same links & labels on every theme */}
      <div id="contact" className="scroll-mt-24">
        <SiteFooter w={w} slug={slug} siteBase={siteBase} qs={qs} pal={pal} waHref={waHref} nav={navLinks} variant="light" image={imgs.hero_campus} />
      </div>
    </div>
    </WebsiteFontScope>
  );
}
