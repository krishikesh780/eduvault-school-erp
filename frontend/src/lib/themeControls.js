import { sessionRange } from './session';
import { categoryIconName } from './siteIcons';
import { noticeCopy } from './noticeCopy';
// Per-theme content controls (Super Admin → Client Control → Content).
// Stored on the school website as `theme_controls` and merged into every theme view.

// School wording is the baseline; `localize(category, text)` rewrites every
// label and default for the client's industry so a gym never edits "Parents"
// and a tax firm never edits "Campus Life". One engine, all categories.
const VOCAB = {
  gym: {
    Parents: 'Members', Parent: 'Member', Students: 'Members', Student: 'Member',
    Campus: 'Studio', Academics: 'Training', Academic: 'Training', Principal: 'Head Coach',
    Admissions: 'Memberships', Admission: 'Membership', Achievers: 'Transformations',
    Achiever: 'Member', School: 'Gym', Labs: 'Training Zones', Toppers: 'Top Performers',
  },
  hospital: {
    Parents: 'Families', Parent: 'Family', Students: 'Patients', Student: 'Patient',
    Campus: 'Hospital', Academics: 'Departments', Academic: 'Clinical', Principal: 'Medical Director',
    Admissions: 'Appointments', Admission: 'Appointment', Achievers: 'Patient Stories',
    Achiever: 'Patient', School: 'Hospital', Labs: 'Diagnostics', Toppers: 'Specialists',
  },
  pathology: {
    Parents: 'Patients', Parent: 'Patient', Students: 'Patients', Student: 'Patient',
    Campus: 'Lab', Academics: 'Tests', Academic: 'Diagnostic', Principal: 'Lab Director',
    Admissions: 'Bookings', Admission: 'Booking', Achievers: 'Reports Delivered',
    Achiever: 'Patient', School: 'Lab', Labs: 'Equipment', Toppers: 'Reports',
  },
  pharmacy: {
    Parents: 'Customers', Parent: 'Customer', Students: 'Customers', Student: 'Customer',
    Campus: 'Store', Academics: 'Products', Academic: 'Pharmacy', Principal: 'Pharmacist',
    Admissions: 'Orders', Admission: 'Order', Achievers: 'Customer Care',
    Achiever: 'Customer', School: 'Pharmacy', Labs: 'Counter', Toppers: 'Best Sellers',
  },
  tax: {
    Parents: 'Clients', Parent: 'Client', Students: 'Clients', Student: 'Client',
    Campus: 'Firm', Academics: 'Services', Academic: 'Tax', Principal: 'Managing Partner',
    Admissions: 'Consultations', Admission: 'Consultation', Achievers: 'Case Results',
    Achiever: 'Client', School: 'Firm', Labs: 'Expertise', Toppers: 'Results',
  },
  it_consultancy: {
    Parents: 'Clients', Parent: 'Client', Students: 'Clients', Student: 'Client',
    Campus: 'Firm', Academics: 'Services', Academic: 'Consulting', Principal: 'Managing Partner',
    Admissions: 'Discovery Calls', Admission: 'Discovery Call', Achievers: 'Case Studies',
    Achiever: 'Client', School: 'Firm', Labs: 'Specialisms', Toppers: 'Outcomes',
  },
  real_estate: {
    Parents: 'Buyers', Parent: 'Buyer', Students: 'Buyers', Student: 'Buyer',
    Campus: 'Project', Academics: 'Properties', Academic: 'Project', Principal: 'Founder',
    Admissions: 'Site Visits', Admission: 'Site Visit', Achievers: 'Sold Projects',
    Achiever: 'Owner', School: 'Realty', Labs: 'Amenities', Toppers: 'Highlights',
  },
  digital_marketing: {
    Parents: 'Clients', Parent: 'Client', Students: 'Clients', Student: 'Client',
    Campus: 'Studio', Academics: 'Services', Academic: 'Marketing', Principal: 'Founder',
    Admissions: 'Proposals', Admission: 'Proposal', Achievers: 'Case Studies',
    Achiever: 'Client', School: 'Agency', Labs: 'Playbook', Toppers: 'Results',
  },
  coaching: {
    Parents: 'Parents', Parent: 'Parent', Students: 'Students', Student: 'Student',
    Campus: 'Centre', Academics: 'Courses', Academic: 'Course', Principal: 'Director',
    Admissions: 'Admissions', Admission: 'Admission', Achievers: 'Toppers',
    Achiever: 'Topper', School: 'Academy', Labs: 'Labs', Toppers: 'Toppers',
  },
  university: {
    Parents: 'Students', Parent: 'Student', Students: 'Students', Student: 'Student',
    Campus: 'Campus', Academics: 'Programmes', Academic: 'Academic', Principal: 'Vice Chancellor',
    Admissions: 'Admissions', Admission: 'Admission', Achievers: 'Alumni Wins',
    Achiever: 'Alumnus', School: 'University', Labs: 'Research Labs', Toppers: 'Placements',
  },
  factory: {
    Parents: 'Buyers', Parent: 'Buyer', Students: 'Buyers', Student: 'Buyer',
    Campus: 'Works', Academics: 'Catalogue', Academic: 'Product', Principal: 'Works Director',
    Admissions: 'Quotes', Admission: 'Quote', Achievers: 'Trusted Buyers',
    Achiever: 'Buyer', School: 'Factory', Labs: 'Capabilities', Toppers: 'Dispatch Proof',
  },
  local_service: {
    Parents: 'Clients', Parent: 'Client', Students: 'Clients', Student: 'Client',
    Campus: 'Studio', Academics: 'Services', Academic: 'Service', Principal: 'Owner',
    Admissions: 'Bookings', Admission: 'Booking', Achievers: 'Happy Clients',
    Achiever: 'Client', School: 'Studio', Labs: 'Specialities', Toppers: 'Client Favourites',
  },
  pg: {
    Parents: 'Residents', Parent: 'Resident', Students: 'Residents', Student: 'Resident',
    Campus: 'PG', Academics: 'Rooms', Academic: 'Room', Principal: 'Warden',
    Admissions: 'Visits', Admission: 'Visit', Achievers: 'Happy Residents',
    Achiever: 'Resident', School: 'PG', Labs: 'Amenities', Toppers: 'Resident Notes',
  },
  food: {
    Parents: 'Subscribers', Parent: 'Subscriber', Students: 'Subscribers', Student: 'Subscriber',
    Campus: 'Kitchen', Academics: 'Menu', Academic: 'Meal', Principal: 'Head Cook',
    Admissions: 'Orders', Admission: 'Order', Achievers: 'Regular Subscribers',
    Achiever: 'Subscriber', School: 'Kitchen', Labs: 'Meal Plans', Toppers: 'Kitchen Notes',
  },
  professional: {
    Parents: 'Clients', Parent: 'Client', Students: 'Clients', Student: 'Client',
    Campus: 'Site', Academics: 'Packages', Academic: 'Package', Principal: 'Principal',
    Admissions: 'Consultations', Admission: 'Consultation', Achievers: 'Handed-over Work',
    Achiever: 'Project', School: 'Practice', Labs: 'Specialities', Toppers: 'Recent Projects',
  },
  local: {
    Parents: 'Customers', Parent: 'Customer', Students: 'Customers', Student: 'Customer',
    Campus: 'Store', Academics: 'Services', Academic: 'Service', Principal: 'Owner',
    Admissions: 'Bookings', Admission: 'Booking', Achievers: 'Happy Customers',
    Achiever: 'Customer', School: 'Business', Labs: 'Specialities', Toppers: 'Customer Favourites',
  },
};

const KEY_RE = new RegExp(
  `\\b(${Object.keys(VOCAB).reduce((acc, k) => acc.concat(Object.keys(VOCAB[k])), [])
    .filter((v, i, a) => a.indexOf(v) === i)
    .sort((a, b) => b.length - a.length)
    .join('|')})\\b`,
  'gi'
);

// Multi-word school phrases that a single word swap would leave awkward.
const PHRASES = {
  gym: {
    'parent & student reviews': 'Member reviews',
    'achievers / toppers grid': 'Member results grid',
    'interactive learning labs': 'Training zones & equipment',
    'latest campus updates': 'Latest studio updates',
    'trusted by parents banner': 'Trusted by members banner',
    'academics / programs': 'Training programmes',
    'campus life cards': 'Studio life cards',
    'parent login': 'Member Login',
  },
  hospital: {
    'parent & student reviews': 'Patient reviews',
    'achievers / toppers grid': 'Patient stories grid',
    'interactive learning labs': 'Diagnostics & equipment',
    'latest campus updates': 'Latest hospital updates',
    'trusted by parents banner': 'Trusted by families banner',
    'academics / programs': 'Departments & specialities',
    'campus life cards': 'Hospital & care cards',
    'parent login': 'Patient Portal',
  },
  tax: {
    'parent & student reviews': 'Client reviews',
    'achievers / toppers grid': 'Case results grid',
    'interactive learning labs': 'Expertise & tools',
    'latest campus updates': 'Latest firm updates',
    'trusted by parents banner': 'Trusted by clients banner',
    'academics / programs': 'Services & expertise',
    'campus life cards': 'Firm & team cards',
    'parent login': 'Client Login',
  },
  pathology: {
    'parent & student reviews': 'Patient reviews',
    'achievers / toppers grid': 'Reports delivered grid',
    'interactive learning labs': 'Equipment & reports',
    'latest campus updates': 'Latest lab updates',
    'trusted by parents banner': 'Trusted by patients banner',
    'academics / programs': 'Tests & packages',
    'campus life cards': 'Lab & facility cards',
    'parent login': 'Patient Login',
  },
  pharmacy: {
    'parent & student reviews': 'Customer reviews',
    'achievers / toppers grid': 'Customer care grid',
    'interactive learning labs': 'Counter & products',
    'latest campus updates': 'Latest store updates',
    'trusted by parents banner': 'Trusted by customers banner',
    'academics / programs': 'Products & services',
    'campus life cards': 'Store & product cards',
    'parent login': 'Customer Login',
  },
  it_consultancy: {
    'parent & student reviews': 'Client reviews',
    'achievers / toppers grid': 'Case studies grid',
    'interactive learning labs': 'Delivery & stack',
    'latest campus updates': 'Latest firm updates',
    'trusted by parents banner': 'Trusted by clients banner',
    'academics / programs': 'Services & capabilities',
    'campus life cards': 'Firm & team cards',
    'parent login': 'Client Login',
  },
  real_estate: {
    'parent & student reviews': 'Buyer reviews',
    'achievers / toppers grid': 'Sold projects grid',
    'interactive learning labs': 'Amenities & specifications',
    'latest campus updates': 'Latest project updates',
    'trusted by parents banner': 'Trusted by buyers banner',
    'academics / programs': 'Properties & services',
    'campus life cards': 'Project & site cards',
    'parent login': 'Owner Login',
  },
  digital_marketing: {
    'parent & student reviews': 'Client reviews',
    'achievers / toppers grid': 'Case studies grid',
    'interactive learning labs': 'Tools & process',
    'latest campus updates': 'Latest studio updates',
    'trusted by parents banner': 'Trusted by clients banner',
    'academics / programs': 'Services & campaigns',
    'campus life cards': 'Studio & team cards',
    'parent login': 'Client Login',
  },
  coaching: {
    'parent & student reviews': 'Parent reviews',
    'achievers / toppers grid': 'Toppers grid',
    'interactive learning labs': 'Labs & study material',
    'latest campus updates': 'Latest centre updates',
    'trusted by parents banner': 'Trusted by parents banner',
    'academics / programs': 'Courses & batches',
    'campus life cards': 'Centre life cards',
    'parent login': 'Parent Login',
  },
  university: {
    'parent & student reviews': 'Student reviews',
    'achievers / toppers grid': 'Alumni wins grid',
    'interactive learning labs': 'Research & labs',
    'latest campus updates': 'Latest campus updates',
    'trusted by parents banner': 'Trusted by students banner',
    'academics / programs': 'Programmes & faculties',
    'campus life cards': 'Campus life cards',
    'parent login': 'Student Login',
  },
  factory: {
    'parent & student reviews': 'Buyer reviews',
    'achievers / toppers grid': 'Dispatch proof grid',
    'interactive learning labs': 'Capabilities & certifications',
    'latest campus updates': 'Latest factory updates',
    'trusted by parents banner': 'Trusted by buyers banner',
    'academics / programs': 'Product catalogue',
    'campus life cards': 'Works & team cards',
    'parent login': 'Buyer Login',
  },
  local_service: {
    'parent & student reviews': 'Client reviews',
    'achievers / toppers grid': 'Client favourites grid',
    'interactive learning labs': 'Services & rates',
    'latest campus updates': 'Latest studio updates',
    'trusted by parents banner': 'Trusted by clients banner',
    'academics / programs': 'Service menu',
    'campus life cards': 'Studio & team cards',
    'parent login': 'Client Login',
  },
  pg: {
    'parent & student reviews': 'Resident reviews',
    'achievers / toppers grid': 'Resident notes grid',
    'interactive learning labs': 'Rooms & amenities',
    'latest campus updates': 'Latest PG notices',
    'trusted by parents banner': 'Trusted by parents banner',
    'academics / programs': 'Rooms and amenities',
    'campus life cards': 'Rooms & common areas',
    'parent login': 'Resident Login',
  },
  food: {
    'parent & student reviews': 'Subscriber reviews',
    'achievers / toppers grid': 'Kitchen notes grid',
    'interactive learning labs': 'Menu & meal plans',
    'latest campus updates': 'Latest kitchen updates',
    'trusted by parents banner': 'Trusted by subscribers banner',
    'academics / programs': 'Weekly menu',
    'campus life cards': 'Kitchen & delivery cards',
    'parent login': 'Subscriber Login',
  },
  professional: {
    'parent & student reviews': 'Client reviews',
    'achievers / toppers grid': 'Recent projects grid',
    'interactive learning labs': 'Packages & specialities',
    'latest campus updates': 'Latest project updates',
    'trusted by parents banner': 'Trusted by clients banner',
    'academics / programs': 'Services & packages',
    'campus life cards': 'Site & team cards',
    'parent login': 'Client Login',
  },
  local: {
    'parent & student reviews': 'Customer reviews',
    'achievers / toppers grid': 'Customer favourites grid',
    'interactive learning labs': 'Services & specialities',
    'latest campus updates': 'Latest business updates',
    'trusted by parents banner': 'Trusted by customers banner',
    'academics / programs': 'Services & packages',
    'campus life cards': 'Store & team cards',
    'parent login': 'Customer Login',
  },
};

/** Rewrite school-flavoured copy into this client's industry wording. */
export function localize(category, text) {
  const id = String(category || '').toLowerCase();
  const map = VOCAB[id];
  const str = String(text ?? '');
  if (!map || !str) return str;
  let out = str;
  const phrases = {
    'parent & student reviews': `${map.Parents} reviews`,
    'achievers / toppers grid': `${map.Achievers} grid`,
    'parent login': `${map.Parents} Login`,
    'campus life cards': `${map.Campus} life cards`,
    'trusted by parents banner': `Trusted by ${map.Parents.toLowerCase()} banner`,
    ...(PHRASES[id] || {}),
  };
  Object.entries(phrases).forEach(([from, to]) => {
    const re = new RegExp(from.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'gi');
    out = out.replace(re, (hit) => (hit === hit.toUpperCase() ? to.toUpperCase() : to));
  });
  return out.replace(KEY_RE, (token) => {
    const next = map[Object.keys(map).find((k) => k.toLowerCase() === token.toLowerCase())];
    if (!next) return token;
    if (token === token.toUpperCase()) return next.toUpperCase();
    if (token[0] === token[0].toUpperCase()) return next[0].toUpperCase() + next.slice(1);
    return next;
  });
}

// Highest-signal defaults that need real marketing copy, not word swaps.
const CATEGORY_DEFAULTS = {
  school: {
    form_inquiry_placeholder:
      'Admission, class, fees, transport, visit timing, phone callback or documents you need…',
  },
  coaching: {
    form_inquiry_placeholder:
      'Course, batch, demo class, fees, exam target or preferred call-back time…',
  },
  university: {
    form_inquiry_placeholder:
      'Programme, intake, fees, scholarship, campus visit or documents required…',
  },
  gym: {
    hero_kicker: 'Train With Coaches Who Notice',
    hero_cta_primary: 'Start Free Trial',
    hero_cta_secondary: 'See Membership Plans',
    enquiry_form_title: 'Book a Free Trial',
    admission_form_kicker: 'Memberships open for',
    btn_parent_login: 'Member Login',
    btn_portal_login: 'Member Login',
    trusted_title_1: 'TRUSTED BY MEMBERS',
    trusted_title_2: 'ACROSS THE CITY',
    campus_explore_title: 'Tour The Training Floor',
    labs_title: 'Every Zone, Built For Progress',
    achievers_title: 'Real Member Transformations',
    sip_title: 'PERSONAL TRAINING & NUTRITION',
    sip_sub: 'STRENGTH | FAT LOSS | MOBILITY | HIIT',
    badge_label: 'Strength & Conditioning Studio',
    campus_life_heading_1: 'Studio',
    campus_life_heading_2: 'Life',
    campus_life_intro: 'Coaches, class floors and member results from the training week.',
    campus_card_1: 'Training Floor',
    campus_card_2: 'Group Classes',
    campus_card_3: 'Member Results',
    form_inquiry_placeholder: 'Membership plan, goals, batch timing or personal training questions…',
  },
  hospital: {
    hero_cta_primary: 'Book an Appointment',
    hero_cta_secondary: 'Find a Doctor',
    enquiry_form_title: 'Request a Callback',
    admission_form_kicker: 'Appointments open for',
    btn_parent_login: 'Patient Portal',
    btn_portal_login: 'Patient Portal',
    trusted_title_1: 'TRUSTED BY FAMILIES',
    trusted_title_2: 'IN THE CITY',
    academics_title: 'Departments & Specialities',
    faq_title: 'Patient Questions',
    programmes_title: 'Departments & Services',
    principal_message_title: 'Message From The Medical Director',
    badge_label: 'Multispeciality Hospital & Clinic',
    campus_life_heading_1: 'Hospital',
    campus_life_heading_2: 'Life',
    campus_life_intro: 'Departments, doctors and patient services under one roof.',
    campus_card_1: 'Find a Doctor',
    campus_card_2: 'Departments',
    campus_card_3: 'Facilities',
    form_inquiry_placeholder: 'Department, doctor, symptoms or preferred appointment time…',
  },
  pharmacy: {
    hero_cta_primary: 'Order on WhatsApp',
    hero_cta_secondary: 'See Price List',
    enquiry_form_title: 'Upload Prescription',
    admission_form_kicker: 'Refills open for',
    btn_parent_login: 'Customer Login',
    btn_portal_login: 'Customer Login',
    trusted_title_1: 'TRUSTED BY FAMILIES',
    trusted_title_2: 'IN THE NEIGHBOURHOOD',
    academics_title: 'Medicines & Services',
    faq_title: 'Ordering Help',
    programmes_title: 'Our Services',
    principal_message_title: 'Message From The Registered Pharmacist',
    badge_label: 'Licensed Retail Pharmacy',
    campus_life_intro: 'Medicines, refills and counter service for the neighbourhood.',
    campus_card_1: 'Prescriptions',
    campus_card_2: 'Health products',
    campus_card_3: 'Store',
    form_inquiry_placeholder: 'Medicines, prescription, delivery address or refill schedule…',
  },
  pathology: {
    hero_cta_primary: 'Book Home Collection',
    hero_cta_secondary: 'See Tests',
    enquiry_form_title: 'Book a Test',
    admission_form_kicker: 'Home collection open for',
    btn_parent_login: 'Patient Login',
    btn_portal_login: 'Patient Login',
    trusted_title_1: 'TRUSTED BY PATIENTS',
    trusted_title_2: 'FOR HOME COLLECTION',
    programmes_title: 'Tests & Packages',
    campus_life_intro: 'Tests, packages and home collection from the lab.',
    campus_card_1: 'Health packages',
    campus_card_2: 'Tests',
    campus_card_3: 'Home collection',
    form_inquiry_placeholder: 'Tests, health packages, home collection slot or report timeline…',
  },
  tax: {
    hero_cta_primary: 'Book a Consultation',
    hero_cta_secondary: 'See Services',
    enquiry_form_title: 'Request a Quote',
    btn_parent_login: 'Client Login',
    btn_portal_login: 'Client Login',
    trusted_title_1: 'TRUSTED BY CLIENTS',
    trusted_title_2: 'NATIONWIDE',
    academics_title: 'Services & Expertise',
    faq_title: 'Client Questions',
    programmes_title: 'Services We Handle',
    principal_message_title: "Managing Partner's Message",
    badge_label: 'Tax, Bookkeeping & Advisory',
    campus_life_intro: 'Filings, notices and advisory handled by people who answer the phone.',
    campus_card_1: 'Cases',
    campus_card_2: 'Services',
    campus_card_3: 'Client work',
    form_inquiry_placeholder:
      'ITR, GST, TDS, notice, refund, filing year, documents, quote or appointment time…',
  },
  it_consultancy: {
    hero_cta_primary: 'Book a Discovery Call',
    hero_cta_secondary: 'See Services',
    enquiry_form_title: 'Talk To The Team',
    btn_parent_login: 'Client Login',
    btn_portal_login: 'Client Login',
    trusted_title_1: 'TRUSTED BY CLIENTS',
    trusted_title_2: 'ACROSS INDUSTRIES',
    academics_title: 'Services & Capabilities',
    faq_title: 'Engagement Questions',
    programmes_title: 'How We Help',
    principal_message_title: "Managing Partner's Message",
    badge_label: 'Software, Cloud & Technology Consulting',
    campus_life_intro: 'Delivery work, platforms and advice the client can act on.',
    campus_card_1: 'Case studies',
    campus_card_2: 'Services',
    campus_card_3: 'Delivery',
    form_inquiry_placeholder: 'Project scope, stack, timeline, budget or support needs…',
  },
  digital_marketing: {
    campus_life_intro: 'Campaigns, channels and results the client can review.',
    campus_card_1: 'Case studies',
    campus_card_2: 'Services',
    campus_card_3: 'Results',
    form_inquiry_placeholder: 'Campaign goals, channels, budget or timeline you want to discuss…',
  },
  real_estate: {
    campus_life_intro: 'Listings, site visits and addresses worth a closer look.',
    campus_card_1: 'Listings',
    campus_card_2: 'Projects',
    campus_card_3: 'Site visits',
    form_inquiry_placeholder: 'Property type, location, budget or visit timing you want to ask…',
  },
  factory: {
    hero_kicker: 'Catalogue, Certification, Bulk Quote',
    hero_cta_primary: 'Request Bulk Quote',
    hero_cta_secondary: 'See Catalogue',
    enquiry_form_title: 'Request a Bulk Quote',
    admission_form_kicker: 'Quotes open for',
    btn_parent_login: 'Buyer Login',
    btn_portal_login: 'Buyer Login',
    trusted_title_1: 'TRUSTED BY BUYERS',
    trusted_title_2: 'ACROSS INDIA',
    campus_explore_title: 'See the Works',
    labs_title: 'Capabilities',
    programmes_title: 'Product Catalogue',
    achievers_title: 'Buyer Proof',
    sip_title: 'PRODUCT CATALOGUE',
    sip_sub: 'MOQ | DRAWING | DISPATCH',
    badge_label: 'MSME Factory & Manufacturer',
    campus_life_intro: 'Catalogue, process and dispatch photos buyers can check before a trial lot.',
    campus_card_1: 'Catalogue',
    campus_card_2: 'Works',
    campus_card_3: 'Dispatch',
    form_inquiry_placeholder: 'Product, quantity, drawing, delivery city or certification you need…',
  },
  local_service: {
    hero_kicker: 'Rates Listed, Slot Confirmed',
    hero_cta_primary: 'Book Appointment',
    hero_cta_secondary: 'See Rates',
    enquiry_form_title: 'Book or Enquire',
    admission_form_kicker: 'Bookings open for',
    btn_parent_login: 'Client Login',
    btn_portal_login: 'Client Login',
    trusted_title_1: 'TRUSTED BY CLIENTS',
    trusted_title_2: 'IN THE NEIGHBOURHOOD',
    campus_explore_title: 'See Recent Work',
    labs_title: 'Service Menu',
    programmes_title: 'Services & Rates',
    achievers_title: 'Client Favourites',
    sip_title: 'SERVICES & RATES',
    sip_sub: 'WALK-IN | SLOT | HOME SERVICE',
    badge_label: 'Salon, Boutique & Local Service',
    campus_life_intro: 'Rates, gallery and booking slots clients can check before they visit.',
    campus_card_1: 'Gallery',
    campus_card_2: 'Rates',
    campus_card_3: 'Studio',
    form_inquiry_placeholder: 'Service, preferred date, rate question, menu or repair timing…',
  },
  pg: {
    hero_kicker: 'Rooms, Rent, Visit',
    hero_cta_primary: 'Book a Room Visit',
    hero_cta_secondary: 'See Rooms',
    enquiry_form_title: 'Book a Visit',
    admission_form_kicker: 'Visits open for',
    btn_parent_login: 'Resident Login',
    btn_portal_login: 'Resident Login',
    trusted_title_1: 'TRUSTED BY RESIDENTS',
    trusted_title_2: 'AND PARENTS',
    campus_explore_title: 'See the Rooms',
    labs_title: 'Rooms & Amenities',
    programmes_title: 'Rooms and Amenities',
    achievers_title: 'Resident Notes',
    sip_title: 'ROOMS & RENT',
    sip_sub: 'VISIT | TOKEN | MOVE-IN',
    badge_label: 'PG & Hostel',
    campus_life_intro: 'Rooms, meals and common areas parents can check before a visit.',
    campus_card_1: 'Rooms',
    campus_card_2: 'Meals',
    campus_card_3: 'Common areas',
    form_inquiry_placeholder: 'Room type, move-in date, visit timing or house-rule question…',
  },
  food: {
    hero_kicker: 'Menu, Plan, Delivery',
    hero_cta_primary: 'Start a Meal Plan',
    hero_cta_secondary: 'See Menu',
    enquiry_form_title: 'Start a Meal Plan',
    admission_form_kicker: 'Orders open for',
    btn_parent_login: 'Subscriber Login',
    btn_portal_login: 'Subscriber Login',
    trusted_title_1: 'TRUSTED BY SUBSCRIBERS',
    trusted_title_2: 'ACROSS THE DELIVERY BELT',
    campus_explore_title: 'See the Kitchen',
    labs_title: 'Menu & Plans',
    programmes_title: 'Weekly Menu and Meal Plans',
    achievers_title: 'Subscriber Notes',
    sip_title: 'MENU & PLANS',
    sip_sub: 'LUNCH | DINNER | CATERING',
    badge_label: 'Food, Tiffin & Catering',
    campus_life_intro: 'Menus, packing and delivery slots subscribers can check before ordering.',
    campus_card_1: 'Menu',
    campus_card_2: 'Plans',
    campus_card_3: 'Delivery',
    form_inquiry_placeholder: 'Meal plan, diet, delivery area, start date or catering headcount…',
  },
  professional: {
    hero_kicker: 'Packages, Portfolio, Consultation',
    hero_cta_primary: 'Free Consultation',
    hero_cta_secondary: 'See Packages',
    enquiry_form_title: 'Request a Consultation',
    admission_form_kicker: 'Consultations open for',
    btn_parent_login: 'Client Login',
    btn_portal_login: 'Client Login',
    trusted_title_1: 'TRUSTED BY CLIENTS',
    trusted_title_2: 'ON SITE AND IN SHOP',
    campus_explore_title: 'See Recent Projects',
    labs_title: 'Services & Packages',
    programmes_title: 'Services & Packages',
    achievers_title: 'Handed-over Work',
    sip_title: 'SERVICES & PACKAGES',
    sip_sub: 'SITE VISIT | GLASS | FIT-OUT',
    badge_label: 'Solo Professional & Trade Practice',
    campus_life_intro: 'Packages and project photos clients can compare before a consultation.',
    campus_card_1: 'Projects',
    campus_card_2: 'Packages',
    campus_card_3: 'Site',
    form_inquiry_placeholder: 'Service, site location, package, visit timing or quote you need…',
  },
  local: {
    hero_kicker: 'Your Neighbourhood, Done Right',
    hero_cta_primary: 'Book a Visit',
    hero_cta_secondary: 'See Services',
    enquiry_form_title: 'Book or Enquire',
    admission_form_kicker: 'Bookings open for',
    btn_parent_login: 'Customer Login',
    btn_portal_login: 'Customer Login',
    trusted_title_1: 'TRUSTED BY CUSTOMERS',
    trusted_title_2: 'IN THE NEIGHBOURHOOD',
    campus_explore_title: 'Take a Look Inside',
    labs_title: 'What We Do Best',
    programmes_title: 'Services & Packages',
    achievers_title: 'Customer Favourites',
    sip_title: 'SERVICES & PACKAGES',
    sip_sub: 'WALK-IN | BOOKING | HOME SERVICE',
    badge_label: 'Local Business & Services',
    campus_life_intro: 'Services, visits and work customers can see before they book.',
    campus_card_1: 'Our work',
    campus_card_2: 'Services',
    campus_card_3: 'Inside',
    form_inquiry_placeholder:
      'Service, quote, home visit, timing, location, phone or daily-use pricing questions…',
  },
};

// Field labels that need a different name than the vocabulary swap gives.
const CATEGORY_FIELD_LABELS = {
  gym: {
    sip_title: 'Signature programme heading',
    sip_sub: 'Signature programme subtitle',
    campus_life_heading_1: 'Studio life heading line 1',
    btn_parent_login: 'Member login button',
    btn_portal_login: 'Member login (mobile)',
    admission_form_kicker: 'Membership form kicker',
  },
  hospital: {
    sip_title: 'Speciality programme heading',
    sip_sub: 'Speciality programme subtitle',
    btn_parent_login: 'Patient portal button',
    btn_portal_login: 'Patient portal (mobile)',
  },
  tax: {
    sip_title: 'Flagship service heading',
    sip_sub: 'Flagship service subtitle',
    btn_parent_login: 'Client login button',
    btn_portal_login: 'Client login (mobile)',
  },
  it_consultancy: {
    sip_title: 'Flagship service heading',
    sip_sub: 'Flagship service subtitle',
    btn_parent_login: 'Client login button',
    btn_portal_login: 'Client login (mobile)',
    admission_form_kicker: 'Discovery call form kicker',
  },
  factory: {
    sip_title: 'Catalogue heading',
    sip_sub: 'Catalogue subtitle',
    btn_parent_login: 'Buyer login button',
    btn_portal_login: 'Buyer login (mobile)',
    admission_form_kicker: 'Quote form kicker',
  },
  local_service: {
    sip_title: 'Service menu heading',
    sip_sub: 'Service menu subtitle',
    btn_parent_login: 'Client login button',
    btn_portal_login: 'Client login (mobile)',
    admission_form_kicker: 'Booking form kicker',
  },
  pg: {
    sip_title: 'Rooms heading',
    sip_sub: 'Rooms subtitle',
    btn_parent_login: 'Resident login button',
    btn_portal_login: 'Resident login (mobile)',
    admission_form_kicker: 'Visit form kicker',
  },
  food: {
    sip_title: 'Menu heading',
    sip_sub: 'Menu subtitle',
    btn_parent_login: 'Subscriber login button',
    btn_portal_login: 'Subscriber login (mobile)',
    admission_form_kicker: 'Order form kicker',
  },
  professional: {
    sip_title: 'Packages heading',
    sip_sub: 'Packages subtitle',
    btn_parent_login: 'Client login button',
    btn_portal_login: 'Client login (mobile)',
    admission_form_kicker: 'Consultation form kicker',
  },
  local: {
    sip_title: 'Services heading',
    sip_sub: 'Services subtitle',
    btn_parent_login: 'Customer login button',
    btn_portal_login: 'Customer login (mobile)',
    admission_form_kicker: 'Booking form kicker',
  },
};

const BASE_CATEGORY = (category) => {
  const id = String(category || '').toLowerCase();
  if (['school', 'coaching', 'university'].includes(id)) return id;
  return id || 'school';
};

/** Section toggles worded for the client's category. */
export function sectionLabels(category) {
  const id = BASE_CATEGORY(category);
  return Object.fromEntries(Object.entries(SECTION_LABELS).map(([k, v]) => [k, localize(id, v)]));
}

/** Text catalogue with industry-aware labels and defaults. */
export function textCatalog(category) {
  const id = BASE_CATEGORY(category);
  const overrides = CATEGORY_DEFAULTS[id] || {};
  const labelOverrides = CATEGORY_FIELD_LABELS[id] || {};
  // Notice board wording is single-sourced with the backend vocabulary, so a
  // firm never inherits "Examination schedules… campus activities".
  const notice = noticeCopy(id);
  const noticeDefs = {
    notices_kicker: notice.board_label,
    notices_title: notice.heading,
    notices_intro: notice.intro,
    notices_search_placeholder: notice.search_placeholder,
    notices_empty: notice.empty,
  };
  return TEXT_CATALOG.map((group) => ({
    group: localize(id, group.group),
    fields: group.fields.map((f) => ({
      ...f,
      label: labelOverrides[f.key] || localize(id, f.label),
      def: noticeDefs[f.key] || overrides[f.key] || localize(id, f.def || ''),
    })),
  }));
}

/** Navbar fallback labels for clients without an AI theme menu. */
export function localNavDefaults(category) {
  const id = BASE_CATEGORY(category);
  return NAV_DEFAULTS.map((n) => ({ ...n, label: localize(id, n.label) }));
}

export const NAV_DEFAULTS = [
  { id: 'home', label: 'HOME' },
  { id: 'about', label: 'ABOUT' },
  { id: 'academics', label: 'ACADEMICS' },
  { id: 'gallery', label: 'GALLERY' },
  { id: 'admissions', label: 'ADMISSIONS' },
  { id: 'contact', label: 'CONTACT' },
];

/**
 * Elementor-style section library for the visual editor. Every entry is a real,
 * renderable layout — the copy is category-aware (a gym never gets "our school")
 * and every text stays click-to-edit after it is added.
 */
export const BLOCK_KINDS = [
  {
    kind: 'text',
    group: 'basic',
    label: 'Text block',
    hint: 'Heading + paragraph',
    icon: '¶',
    defaults: (c) => ({ kicker: '', title: c.title, body: c.body }),
  },
  {
    kind: 'heading',
    group: 'basic',
    label: 'Heading',
    hint: 'One big line of text',
    icon: 'H',
    defaults: (c) => ({ kicker: c.kicker, title: c.headingText, body: '' }),
  },
  {
    kind: 'button',
    group: 'basic',
    label: 'Button',
    hint: 'A single call to action',
    icon: '⬭',
    defaults: (c) => ({ title: '', cta_label: c.buttonLabel, cta_href: '/contact' }),
  },
  {
    kind: 'image',
    group: 'basic',
    label: 'Image',
    hint: 'One photo with caption',
    icon: '▢',
    defaults: (c) => ({ title: c.imageCaption, body: '', image: '' }),
  },
  {
    kind: 'divider',
    group: 'basic',
    label: 'Divider',
    hint: 'A thin separating line',
    icon: '—',
    defaults: () => ({ title: '', body: '' }),
  },
  {
    kind: 'spacer',
    group: 'basic',
    label: 'Spacer',
    hint: 'Empty breathing space',
    icon: '⇕',
    defaults: () => ({ title: '', body: '' }),
  },
  {
    kind: 'split',
    group: 'basic',
    label: 'Image + text',
    hint: 'Two columns',
    icon: '▤',
    defaults: (c) => ({ kicker: c.kicker, title: c.title, body: c.body, image: '' }),
  },
  {
    kind: 'list',
    group: 'content',
    label: 'Bullet list',
    hint: 'Point by point',
    icon: '•',
    defaults: (c) => ({ title: c.listTitle, items: [...c.bullets] }),
  },
  {
    kind: 'cards',
    group: 'content',
    label: '2 / 3 column cards',
    hint: 'Same box, many cards',
    icon: '▥',
    defaults: (c) => ({ title: c.cardsTitle, items: [...c.cards], item_icons: [] }),
  },
  {
    kind: 'carousel',
    group: 'content',
    label: 'Carousel',
    hint: 'Swipeable cards, one row',
    icon: '⧉',
    defaults: (c) => ({ title: c.cardsTitle, body: '', items: [...c.cards], item_icons: [] }),
  },
  {
    kind: 'quote',
    group: 'content',
    label: 'Quote',
    hint: 'A testimonial with a name',
    icon: '❝',
    defaults: (c) => ({
      title: '',
      body: '',
      items: [...c.quotes],
      item_texts: [...c.quoteAuthors],
    }),
  },
  {
    kind: 'accordion',
    group: 'content',
    label: 'Accordion / FAQ',
    hint: 'Questions that expand',
    icon: '≡',
    defaults: (c) => ({
      title: c.accordionTitle,
      items: [...c.faqQuestions],
      item_texts: [...c.faqAnswers],
    }),
  },
  {
    kind: 'tabs',
    group: 'content',
    label: 'Tabs',
    hint: 'Panels behind tab labels',
    icon: '▭',
    defaults: (c) => ({
      title: c.tabsTitle,
      items: [...c.tabLabels],
      item_texts: [...c.tabPanels],
    }),
  },
  {
    kind: 'steps',
    group: 'content',
    label: 'Steps / timeline',
    hint: 'Numbered how-it-works',
    icon: '⌘',
    defaults: (c) => ({
      title: c.stepsTitle,
      items: [...c.stepTitles],
      item_texts: [...c.stepTexts],
    }),
  },
  {
    kind: 'pricing',
    group: 'content',
    label: 'Price cards',
    hint: 'Plans with a price',
    icon: '$',
    defaults: (c) => ({
      title: c.pricingTitle,
      body: c.pricingBody,
      items: [...c.planNames],
      item_values: [...c.planPrices],
      rows: c.planFeatures.map((r) => [...r]),
      cta_label: c.pricingBtn,
      cta_href: '/contact',
    }),
  },
  {
    kind: 'testimonials',
    group: 'content',
    label: 'Testimonials',
    hint: 'Reviews with stars',
    icon: '★',
    defaults: (c) => ({
      title: c.reviewsTitle,
      body: '',
      items: [...c.reviewNames],
      item_texts: [...c.reviewQuotes],
      item_values: [...c.reviewRatings],
      images: [],
    }),
  },
  {
    kind: 'team',
    group: 'content',
    label: 'Team',
    hint: 'People with photos',
    icon: '☺',
    defaults: (c) => ({
      title: c.teamTitle,
      body: '',
      items: [...c.teamNames],
      item_texts: [...c.teamRoles],
      images: [],
    }),
  },
  {
    kind: 'logos',
    group: 'content',
    label: 'Logo strip',
    hint: 'Partner or client logos',
    icon: '▤',
    defaults: (c) => ({ title: c.logosTitle, body: '', items: [...c.logoNames] }),
  },
  {
    kind: 'progress',
    group: 'content',
    label: 'Progress bars',
    hint: 'Skills or results',
    icon: '▰',
    defaults: (c) => ({
      title: c.progressTitle,
      body: '',
      items: [...c.progressLabels],
      item_values: [...c.progressValues],
    }),
  },
  {
    kind: 'form',
    group: 'marketing',
    label: 'Enquiry form',
    hint: 'Name, phone, message',
    icon: '✉',
    defaults: (c) => ({
      title: c.formTitle,
      body: c.formBody,
      items: [...c.formFields],
      cta_label: c.formButton,
    }),
  },
  {
    kind: 'newsletter',
    group: 'marketing',
    label: 'Newsletter',
    hint: 'Email signup bar',
    icon: '✉',
    defaults: (c) => ({
      title: c.newsletterTitle,
      body: c.newsletterBody,
      cta_label: c.newsletterButton,
    }),
  },
  {
    kind: 'social',
    group: 'marketing',
    label: 'Social links',
    hint: 'Facebook, Instagram…',
    icon: '⊕',
    defaults: (c) => ({ title: c.socialTitle, body: '', items: [...c.socialUrls], item_icons: [] }),
  },
  {
    kind: 'download',
    group: 'marketing',
    label: 'Download card',
    hint: 'A file or brochure',
    icon: '⤓',
    defaults: (c) => ({
      title: c.downloadTitle,
      body: c.downloadBody,
      cta_label: c.downloadLabel,
      cta_href: '',
    }),
  },
  {
    kind: 'countdown',
    group: 'marketing',
    label: 'Countdown',
    hint: 'Ticks down to a date',
    icon: '⏱',
    defaults: (c) => ({ title: c.countdownTitle, body: c.countdownBody, date: c.countdownDate }),
  },
  {
    kind: 'cta',
    group: 'marketing',
    label: 'CTA banner',
    hint: 'Headline + button',
    icon: '➜',
    defaults: (c) => ({ title: c.cta, body: c.ctaBody, cta_label: c.ctaBtn, cta_href: '/contact' }),
  },
  {
    kind: 'stats',
    group: 'content',
    label: 'Number strip',
    hint: '4 stats in a row',
    icon: '№',
    defaults: (c) => ({ title: '', items: [...c.stats] }),
  },
  {
    kind: 'banner',
    group: 'marketing',
    label: 'Full-width notice',
    hint: 'Thin highlighted strip',
    icon: '▬',
    defaults: (c) => ({ body: c.notice }),
  },
  {
    kind: 'icons',
    group: 'content',
    label: 'Icon row',
    hint: 'Icons with short labels',
    icon: '✦',
    defaults: (c) => ({ title: '', items: [...c.iconItems], item_icons: [] }),
  },
  {
    kind: 'slider',
    group: 'content',
    label: 'Image slider',
    hint: 'Big swipeable photos',
    icon: '▣',
    defaults: (c) => ({ title: c.sliderTitle, body: '', images: [], items: [], cta_label: '', cta_href: '' }),
  },
  {
    kind: 'gallery',
    group: 'content',
    label: 'Photo grid',
    hint: 'A block of photos',
    icon: '⊞',
    defaults: (c) => ({ title: c.galleryTitle, body: '', images: [] }),
  },
  {
    kind: 'video',
    group: 'content',
    label: 'Video',
    hint: 'YouTube or Vimeo link',
    icon: '▶',
    defaults: (c) => ({ title: c.videoTitle, body: '', video_url: '' }),
  },
  {
    kind: 'map',
    group: 'utility',
    label: 'Map',
    hint: 'Your address on a map',
    icon: '◎',
    defaults: (c) => ({ title: c.mapQuery, body: '', image: '' }),
  },
  {
    kind: 'table',
    group: 'content',
    label: 'Table',
    hint: 'Rows + columns',
    icon: '▦',
    defaults: (c) => ({
      title: c.tableTitle,
      body: c.tableBody,
      headers: [...c.tableHeaders],
      rows: c.tableRows.map((r) => [...r]),
    }),
  },
  {
    kind: 'links',
    group: 'content',
    label: 'Link list',
    hint: 'Useful links — table, list or buttons',
    icon: '↗',
    // A ready-to-edit list: every row already has a label, a working URL and a
    // one-line note, so a non-technical client only rewrites the copy.
    defaults: (c) => ({
      title: c.linksTitle,
      body: c.linksBody,
      items: [...c.linkLabels],
      item_texts: [...c.linkUrls],
      item_values: [...c.linkNotes],
      item_icons: (c.linkLabels || []).map(() => ''),
      layout: 'auto',
    }),
  },
];

/** Add-tab category chips, in display order. */
export const BLOCK_GROUPS = [
  { id: 'all', label: 'All' },
  { id: 'basic', label: 'Basic' },
  { id: 'content', label: 'Content' },
  { id: 'marketing', label: 'Marketing' },
  { id: 'utility', label: 'Utility' },
];

/** Category-native placeholder copy so a new section never reads like a school. */
// Copy for the newer widget library (heading, tabs, pricing, team, form…).
// A shared baseline keeps adding a widget cheap; only a handful of keys need a
// category override, so a school never gets "our clients" and a gym never gets
// "our curriculum".
const WIDGET_BASE = {
  headingText: 'A line worth reading twice',
  buttonLabel: 'Get started',
  imageCaption: 'Add a photo',
  quotes: ['They answered every question before we even asked it, and the work was done ahead of time.'],
  quoteAuthors: ['A happy customer'],
  accordionTitle: 'Frequently asked questions',
  faqQuestions: ['What do you need from me to start?', 'How long does it take?', 'What does it cost?'],
  faqAnswers: [
    'A short call and a couple of documents is usually enough — we send a checklist after that.',
    'Most work is delivered inside a week; anything longer comes with a written timeline.',
    'Pricing is quoted up front in writing, so there are no surprises later.',
  ],
  tabsTitle: 'Everything, organised',
  tabLabels: ['Overview', 'What you get', 'Pricing'],
  tabPanels: [
    'A short summary of what this section is about, in your own words.',
    'The details a visitor needs before they decide to contact you.',
    'Ranges, plans or a single flat fee — whatever is easiest to explain.',
  ],
  stepsTitle: 'How it works',
  stepTitles: ['Get in touch', 'We plan it', 'You get the result'],
  stepTexts: [
    'One short call or message is enough for us to understand what you need.',
    'We send a clear scope, timeline and price before any work starts.',
    'Delivery, handover and support — with one person accountable throughout.',
  ],
  pricingTitle: 'Simple, honest pricing',
  pricingBody: 'Pick a plan — every price is fixed before the work begins.',
  planNames: ['Starter', 'Growth', 'Scale'],
  planPrices: ['₹ 9,999', '₹ 24,999', 'Custom'],
  planFeatures: [
    ['Everything to begin', 'Email support', '1 revision'],
    ['Most popular choice', 'Priority support', '3 revisions'],
    ['For larger teams', 'Dedicated manager', 'Unlimited revisions'],
  ],
  pricingBtn: 'Choose this plan',
  reviewsTitle: 'What people say',
  reviewNames: ['Priya Sharma', 'Rahul Mehta', 'Anita Rao'],
  reviewQuotes: [
    'Straightforward, quick and genuinely helpful — exactly what we needed.',
    'They explained every step in plain language and never missed a deadline.',
    'The quality shows in the results. We have already recommended them twice.',
  ],
  reviewRatings: ['5', '5', '4'],
  teamTitle: 'The people behind the work',
  teamNames: ['Name One', 'Name Two', 'Name Three'],
  teamRoles: ['Founder', 'Lead specialist', 'Client success'],
  logosTitle: 'Trusted by',
  logoNames: ['Brand one', 'Brand two', 'Brand three', 'Brand four', 'Brand five'],
  progressTitle: 'What we are good at',
  progressLabels: ['Quality', 'Speed', 'Support'],
  progressValues: ['95', '88', '92'],
  formTitle: 'Tell us what you need',
  formBody: 'Leave your number and we will call you back the same day.',
  formFields: ['Your name', 'Phone number', 'Email (optional)', 'Message'],
  formButton: 'Send enquiry',
  newsletterTitle: 'Get updates in your inbox',
  newsletterBody: 'One short email a month. No spam, unsubscribe any time.',
  newsletterButton: 'Subscribe',
  socialTitle: 'Follow us',
  socialUrls: ['https://facebook.com/', 'https://instagram.com/', 'https://youtube.com/'],
  downloadTitle: 'Download our brochure',
  downloadBody: 'Everything on one page — services, pricing and contact details.',
  downloadLabel: 'Download PDF',
  countdownTitle: 'Doors close soon',
  countdownBody: 'Book before the timer runs out.',
  countdownDate: '',
  mapQuery: 'Connaught Place, New Delhi',
  linksTitle: 'Useful links',
  linksBody: 'The pages and tools people ask for most, all in one place.',
  linkLabels: ['Contact us', 'Our pricing', 'Book an appointment'],
  linkUrls: ['/contact', '/pricing', ''],
  linkNotes: ['', '', ''],
};

// Only the keys that genuinely differ per industry need an override.
const WIDGET_OVERRIDES = {
  school: {
    headingText: 'A school where every child is known',
    buttonLabel: 'Book a campus visit',
    accordionTitle: 'Questions parents ask',
    faqQuestions: [
      'What documents are needed for admission?',
      'Do you provide school transport?',
      'How large are the classes?',
    ],
    faqAnswers: [
      'Birth certificate, previous report card, address proof and four photographs.',
      'GPS-tracked buses cover all major routes, with a teacher on every bus.',
      'Class sizes stay between 20 and 25 so every child is taught, not just seated.',
    ],
    pricingTitle: 'Fee structure',
    pricingBody: 'Term-wise fees, with transport and meals optional.',
    planNames: ['Nursery – KG', 'Class I – V', 'Class VI – XII'],
    planPrices: ['₹ 48,000', '₹ 62,000', '₹ 78,000'],
    planFeatures: [
      ['Term fees', 'Activity fee', 'Books extra'],
      ['Term fees', 'Activity fee', 'Books included'],
      ['Term fees', 'Lab & activity', 'Books included'],
    ],
    reviewNames: ['Meera Iyer', 'Arun Kapoor', 'Shalini Bose'],
    reviewQuotes: [
      'The teachers notice small things — my daughter started reading for fun within a term.',
      'Transport is punctual and the app updates make the school day visible to us.',
      'Parents are actually heard here. Every concern got a reply the same week.',
    ],
    teamNames: ['Dr. Anita Menon', 'Rakesh Verma', 'Neha Kulkarni'],
    teamRoles: ['Principal', 'Head of Academics', 'Counsellor'],
    stepsTitle: 'Admission in three steps',
    stepTitles: ['Enquire online', 'Visit the campus', 'Confirm the seat'],
    stepTexts: [
      'Fill the short enquiry form — it takes under a minute.',
      'Meet the teachers and see the classrooms during a guided tour.',
      'Submit the documents and pay the term fee to reserve the seat.',
    ],
    progressLabels: ['Board results', 'Parent satisfaction', 'University placements'],
    progressValues: ['98', '96', '92'],
    formTitle: 'Book a campus visit',
    formBody: 'Leave your number and our admissions team will call you today.',
    formFields: ['Parent name', 'Phone number', 'Child’s class', 'Message'],
    formButton: 'Request a visit',
    logoNames: ['CBSE', 'Cambridge', 'Sports Council', 'Robotics League', 'Eco Schools'],
    socialUrls: ['https://facebook.com/', 'https://instagram.com/', 'https://youtube.com/'],
    linksTitle: 'Parent tools & useful links',
    linksBody: 'The pages parents open most often — fees, results, transport and admissions.',
    linkLabels: ['Pay school fees', 'Check results', 'Transport routes', 'Admission enquiry'],
    linkUrls: ['/fees', '/results', '/transport', '/admissions'],
    linkNotes: [
      'Term fees by card, UPI or net banking',
      'Board and internal exam results',
      'Bus routes, stops and timings',
      'Book a campus visit',
    ],
  },
  gym: {
    headingText: 'Train with a plan, not a guess',
    buttonLabel: 'Claim a free trial',
    accordionTitle: 'Common questions',
    faqQuestions: ['Do I need experience to join?', 'What are the timings?', 'Is there a joining fee?'],
    faqAnswers: [
      'No — every new member starts with a coach-led assessment and a beginner plan.',
      'The floor is open 6am to 11pm, seven days a week.',
      'No joining fee this month; you only pay for the plan you choose.',
    ],
    planNames: ['Morning', 'Evening', 'Personal'],
    planPrices: ['₹ 2,500', '₹ 3,000', '₹ 6,000'],
    planFeatures: [
      ['6 – 8 am', 'Group classes', 'Locker'],
      ['6 – 9 pm', 'Group classes', 'Locker'],
      ['By slot', '1-on-1 coach', 'Nutrition plan'],
    ],
    reviewNames: ['Karan Singh', 'Divya Nair', 'Imran Sheikh'],
    reviewQuotes: [
      'Lost 9 kg in four months without giving up food I like — the coach adjusted the plan weekly.',
      'Small batches mean someone actually corrects your form.',
      'I have trained at five gyms in the city. The programming here is on another level.',
    ],
    teamNames: ['Vikram Rao', 'Sneha Patil', 'Arjun Das'],
    teamRoles: ['Head coach', 'Strength coach', 'Nutritionist'],
    stepsTitle: 'Your first month',
    stepTitles: ['Free assessment', 'Your plan', 'Weekly check-ins'],
    stepTexts: [
      'Mobility, strength and body composition in one 30-minute session.',
      'A plan that fits the days you can actually train.',
      'Numbers tracked weekly — the plan changes when you do.',
    ],
    progressLabels: ['Member retention', 'Goal completion', 'Coach rating'],
    progressValues: ['94', '87', '98'],
    formTitle: 'Claim your free trial',
    formBody: 'Leave your number and we will book your first session.',
    formFields: ['Your name', 'Phone number', 'Preferred time', 'Goal'],
    formButton: 'Book free trial',
    logoNames: ['FitIndia', 'Crossfit', 'Gold Standard', 'Sports Authority'],
  },
  hospital: {
    headingText: 'Care that starts with listening',
    buttonLabel: 'Book an appointment',
    accordionTitle: 'Patient questions',
    faqQuestions: ['Do you accept insurance?', 'Are walk-ins allowed?', 'How do I get my reports?'],
    faqAnswers: [
      'We are empanelled for cashless treatment with most major insurers.',
      'Walk-ins are welcome for general medicine; specialists work by appointment.',
      'Reports are released on the patient portal and WhatsApp within 24 hours.',
    ],
    planNames: ['General OPD', 'Specialist', 'Health check'],
    planPrices: ['₹ 500', '₹ 900', '₹ 1,500'],
    planFeatures: [
      ['Mon – Sat', '9am – 6pm', 'Reports included'],
      ['Mon – Fri', '10am – 2pm', 'Reports included'],
      ['Daily', '7am – 10am', 'Full panel'],
    ],
    reviewNames: ['Sunita Deshmukh', 'Mohan Pillai', 'Farah Khan'],
    reviewQuotes: [
      'The doctor explained my father’s reports twice, patiently, until we understood.',
      'Emergency admission at 2am was handled without a single form being lost.',
      'Follow-up calls after discharge made a real difference to recovery.',
    ],
    teamNames: ['Dr. R. Iyer', 'Dr. S. Bhat', 'Dr. A. Fernandes'],
    teamRoles: ['Cardiologist', 'Orthopaedic surgeon', 'Paediatrician'],
    stepsTitle: 'Getting treated here',
    stepTitles: ['Book a slot', 'Consultation', 'Follow-up'],
    stepTexts: [
      'Online, by phone, or at the front desk — whichever is easiest.',
      'A specialist sees you with your reports reviewed in advance.',
      'A written plan plus a scheduled review, so nothing is left hanging.',
    ],
    progressLabels: ['Patient satisfaction', 'Same-day reports', 'Insurance approvals'],
    progressValues: ['96', '93', '89'],
    formTitle: 'Request an appointment',
    formBody: 'Share your number and our front desk will confirm a slot.',
    formFields: ['Patient name', 'Phone number', 'Department', 'Preferred date'],
    formButton: 'Request appointment',
    logoNames: ['NABH', 'ISO 9001', 'Star Health', 'Apollo'],
    linksTitle: 'Patient services',
    linksBody: 'Book a slot, get your reports or reach the front desk without waiting on hold.',
    linkLabels: ['Book an appointment', 'Download reports', 'Insurance & cashless', 'Emergency contact'],
    linkUrls: ['/contact', '', '', '/contact'],
    linkNotes: [
      'Pick a department and a time online',
      'Reports appear on the portal within 24 hours',
      'We are empanelled with most major insurers',
      '24×7 emergency line',
    ],
  },
  tax: {
    linksTitle: 'Self-service links',
    linksBody: 'Check a refund, pay what you owe, or pull a form — all on the official portals.',
    linkLabels: [
      "Where's My Refund?",
      'Make a Tax Payment',
      'Forms & Publications',
      'Get a Transcript',
      'Book a Consultation',
    ],
    linkUrls: [
      'https://www.irs.gov/refunds',
      'https://www.irs.gov/payments',
      'https://www.irs.gov/forms-instructions',
      'https://www.irs.gov/individuals/get-transcript',
      '/contact',
    ],
    linkNotes: [
      'Refund status within 24 hours of e-filing',
      'IRS Direct Pay — no card fee',
      'Every federal form, current year',
      'Past returns and account records',
      'Talk to a preparer about your return',
    ],
  },
};

export function blockCopy(category) {
  const id = String(category || 'school').toLowerCase();
  const isEdu = ['school', 'coaching', 'university'].includes(id);
  const base = {
    school: {
      title: 'A new section',
      body: 'Replace this with what matters most — your curriculum, your facilities, your promise to parents.',
      listTitle: 'Why families choose us',
      bullets: ['Small class sizes', 'Experienced faculty', 'Safe, green campus'],
      cardsTitle: 'What we offer',
      cards: ['Strong academics', 'Sports & arts', 'Counselling support'],
      cta: 'Admissions open — book a campus visit',
      ctaBody: 'Meet the teachers and see the classrooms before you decide.',
      ctaBtn: 'Book a visit',
      stats: ['30+ years', '1:20 ratio', '98% results', '4 campuses'],
      notice: 'Admissions for the new session are open — limited seats per class.',
      kicker: 'SHAPING FUTURES',
      tableTitle: 'At a glance',
      tableBody: 'A quick comparison parents can scan in seconds.',
      tableHeaders: ['Class', 'Board', 'Annual fee'],
      tableRows: [
        ['Nursery – KG', 'CBSE', '₹ 48,000'],
        ['Class I – V', 'CBSE', '₹ 62,000'],
        ['Class VI – X', 'CBSE', '₹ 78,000'],
        ['Class XI – XII', 'CBSE', '₹ 92,000'],
      ],
    },
    gym: {
      title: 'A new section', body: 'Say what makes your coaching different — the plan, the coaches, the results.',
      listTitle: 'Why members stay', bullets: ['Certified coaches', 'Small batches', 'Progress tracking'],
      cardsTitle: 'Programmes', cards: ['Strength', 'Fat loss', 'Mobility'],
      cta: 'Start with a free trial session', ctaBody: 'One session with a coach — no card needed.',
      ctaBtn: 'Claim free trial', stats: ['12 coaches', '500+ members', '6am–11pm', '3 studios'],
      notice: 'New batch starts Monday — 8 spots left.', kicker: 'TRAIN SMARTER',
      tableTitle: 'Plans & timings',
      tableBody: 'Pick a batch that fits your day.',
      tableHeaders: ['Plan', 'Timings', 'Monthly fee'],
      tableRows: [
        ['Morning batch', '6:00 – 8:00 am', '₹ 2,500'],
        ['Evening batch', '6:00 – 9:00 pm', '₹ 3,000'],
        ['Personal training', 'By slot', '₹ 6,000'],
      ],
    },
    hospital: {
      title: 'A new section', body: 'Explain the speciality, the team and the care pathway in plain language.',
      listTitle: 'Why patients choose us', bullets: ['24×7 emergency', 'Cashless insurance', 'Same-day diagnostics'],
      cardsTitle: 'Specialities', cards: ['Cardiology', 'Orthopaedics', 'Paediatrics'],
      cta: 'Book an appointment with a specialist', ctaBody: 'Pick a slot online — no waiting at the counter.',
      ctaBtn: 'Book appointment', stats: ['24×7 care', '40+ doctors', '120 beds', '3 units'],
      notice: 'Free health check-up camp this Sunday, 9am–1pm.', kicker: 'CARE YOU CAN TRUST',
      tableTitle: 'Consultation & charges',
      tableBody: 'Transparent pricing before you book.',
      tableHeaders: ['Service', 'Availability', 'Fee'],
      tableRows: [
        ['General consultation', 'Mon – Sat, 9am – 6pm', '₹ 500'],
        ['Specialist OPD', 'Mon – Fri, 10am – 2pm', '₹ 900'],
        ['Health check-up', 'Daily, 7am – 10am', '₹ 1,500'],
      ],
    },
  };
  const copy = base[id] || {
    title: 'A new section',
    body: 'Add the details that turn a visitor into a customer — what you do, how it works, why you.',
    listTitle: 'Why clients choose us', bullets: ['Transparent pricing', 'Fast turnaround', 'Dedicated expert'],
    cardsTitle: 'What we do', cards: ['Service one', 'Service two', 'Service three'],
    cta: 'Talk to an expert today', ctaBody: 'A short call is usually enough to know if we fit.',
    ctaBtn: 'Get started', stats: ['10+ years', '500+ clients', '4.9★ rating', '3 offices'],
    notice: 'Limited slots for this month — book early.', kicker: isEdu ? 'EXCELLENCE' : 'OUR WORK',
    tableTitle: 'Packages & pricing',
    tableBody: 'Compare what each plan includes.',
    tableHeaders: ['Plan', 'What you get', 'From'],
    tableRows: [
      ['Starter', 'Audit + 1 channel', '₹ 25,000 / mo'],
      ['Growth', '3 channels + reporting', '₹ 55,000 / mo'],
      ['Scale', 'Full funnel + strategy', '₹ 1,10,000 / mo'],
    ],
  };
  // Widget copy: one baseline, a few industry overrides, so a new element always
  // arrives with sensible, category-native placeholder text.
  const widgetKey = ['school', 'coaching', 'university'].includes(id)
    ? 'school'
    : ['hospital', 'clinic', 'pharmacy', 'pathology'].includes(id)
      ? 'hospital'
      : id === 'gym'
        ? 'gym'
        : id === 'tax' || id === 'accounting' || id === 'finance' || id === 'ca'
          ? 'tax'
          : '';
  const widgets = { ...WIDGET_BASE, ...(WIDGET_OVERRIDES[widgetKey] || {}) };
  return {
    ...copy,
    ...widgets,
    isEdu,
    // Icon-row defaults (label + a category-native icon each).
    iconItems: copy.bullets.slice(0, 4),
    sliderTitle: 'Highlights',
    galleryTitle: 'Photo gallery',
    videoTitle: 'Watch our story',
    tableTitle: copy.tableTitle,
    tableBody: copy.tableBody,
    tableHeaders: [...copy.tableHeaders],
    tableRows: copy.tableRows.map((r) => [...r]),
  };
}

let blockSeq = 0;
/** Sections whose rows can carry their own icon (picked by name, no upload). */
export const ICON_BLOCK_KINDS = ['cards', 'carousel', 'icons'];

/** New section payload — a real block the renderer can show immediately. */
export function makeBlock(kind, category) {
  const meta = BLOCK_KINDS.find((b) => b.kind === kind) || BLOCK_KINDS[0];
  blockSeq += 1;
  const block = {
    id: `block_${Date.now().toString(36)}${blockSeq}`,
    kind: meta.kind,
    align: 'left',
    font: 'inherit',
    color: 'inherit',
    ...meta.defaults(blockCopy(category)),
  };
  // Seed a *different* icon per row, so four cards never repeat one glyph.
  if (ICON_BLOCK_KINDS.includes(block.kind) && Array.isArray(block.items)) {
    block.item_icons = block.items.map((_v, i) => categoryIconName(category, i));
  }
  // Social rows carry the network name (facebook, instagram…) derived from the
  // URL, so the renderer can pick a brand mark without any upload.
  if (block.kind === 'social' && Array.isArray(block.items)) {
    block.item_icons = block.items.map((url) => socialNetwork(url));
  }
  // A countdown with no date would be invisible: default to 30 days out.
  if (block.kind === 'countdown' && !block.date) {
    const soon = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000);
    block.date = soon.toISOString().slice(0, 10);
  }
  return block;
}

/** Which social network a URL points at (`other` when it is not recognised). */
export function socialNetwork(url) {
  const value = String(url || '').toLowerCase();
  if (value.includes('facebook') || value.includes('fb.me')) return 'facebook';
  if (value.includes('instagram')) return 'instagram';
  if (value.includes('youtube') || value.includes('youtu.be')) return 'youtube';
  if (value.includes('linkedin')) return 'linkedin';
  if (value.includes('twitter') || value.includes('x.com')) return 'twitter';
  if (value.includes('whatsapp') || value.includes('wa.me')) return 'whatsapp';
  if (value.includes('telegram')) return 'telegram';
  if (value.includes('pinterest')) return 'pinterest';
  if (value.includes('tiktok')) return 'tiktok';
  return 'other';
}

/** Network ids a client can pick for a social row (used by the icon picker). */
export const SOCIAL_NETWORKS = [
  'facebook', 'instagram', 'youtube', 'linkedin', 'twitter', 'whatsapp',
  'telegram', 'pinterest', 'tiktok', 'other',
];

export const SECTION_LABELS = {
  header_bar: 'Top utility bar',
  notice_bar: 'Announcement bar',
  hero: 'Hero banner',
  intro_block: 'Intro / about block',
  principal_message: "Principal's message block",
  campus_life: 'Campus Life cards',
  academics: 'Academics / Programs',
  notices: 'Notices / updates panel',
  trusted_banner: 'Trusted by parents banner',
  campus_explore: 'Explore our campus block',
  labs: 'Interactive learning labs',
  achievers: 'Achievers / toppers grid',
  reviews: 'Parent & student reviews',
  faq: 'FAQ accordion',
  site_gallery: 'Photo gallery section',
  video_gallery: 'Video gallery section',
  admissions_banner: 'Admissions banner / CTA',
  admission_form: 'Enquiry / consultation form (separate section)',
  about_page: 'About page content',
  contact_page: 'Contact details only (phone, email, map)',
  map: 'Campus map (embedded)',
  footer: 'Footer (all columns)',
  footer_quicklinks: 'Footer quick links',
  scroll_top: 'Scroll-to-top button',
};

export const LABEL_FIELDS = {
  campus_life_title: 'Campus Life heading',
  reviews_title: 'Reviews heading',
  academics_title: 'Academics heading',
  site_gallery_title: 'Gallery heading',
  notices_title: 'Updates heading',
  about_title: 'Intro heading',
};

/**
 * Every hardcoded theme label that Super Admin can override from Edit Theme.
 * `label: true` entries are stored in `theme_controls.labels`, the rest in `texts`.
 */
export const TEXT_CATALOG = [
  {
    group: 'Hero & buttons (all themes)',
    fields: [
      { key: 'badge_label', label: 'Top badge', def: 'Day & K-12 Campus' },
      { key: 'hero_kicker', label: 'Hero kicker', def: 'The School of Champions' },
      { key: 'hero_cta_primary', label: 'Primary button', def: `Apply for ${sessionRange()}` },
      { key: 'hero_cta_secondary', label: 'Secondary link', def: 'Read About Us' },
      { key: 'enquiry_form_title', label: 'Hero enquiry form title', def: 'Enquiry Now' },
      { key: 'admission_form_kicker', label: 'Hero form kicker', def: 'Admissions Open for' },
    ],
  },
  {
    group: 'Campus Life (Theme 1)',
    fields: [
      { key: 'campus_life_heading_1', label: 'Heading line 1', def: 'Campus' },
      { key: 'campus_life_heading_2', label: 'Heading line 2', def: 'Life' },
      { key: 'campus_life_intro', label: 'Intro line', def: 'Building a vibrant community of creative and accomplished learners ready for the world.' },
      { key: 'campus_card_1', label: 'Card 1 title', def: 'Community Events' },
      { key: 'campus_card_2', label: 'Card 2 title', def: 'Cultural Events' },
      { key: 'campus_card_3', label: 'Card 3 title', def: 'Sports Arena' },
    ],
  },
  {
    group: 'Banners & sections (all themes)',
    fields: [
      { key: 'trusted_title_1', label: 'Trusted banner line 1', def: 'TRUSTED BY PARENTS' },
      { key: 'trusted_title_2', label: 'Trusted banner line 2', def: 'NATIONWIDE' },
      { key: 'trusted_body', label: 'Trusted banner body', def: '' },
      { key: 'campus_explore_title', label: 'Explore campus heading', def: 'Explore Our Campus' },
      { key: 'labs_title', label: 'Labs heading', def: 'Interactive Learning' },
      { key: 'labs_sub', label: 'Labs subtitle', def: 'Hands-on learning across modern classrooms, STEM labs, sports, and creative studios.' },
      { key: 'sip_title', label: 'SIP programme heading', def: 'SCHOOL INTEGRATED PROGRAMME (SIP)' },
      { key: 'sip_sub', label: 'SIP subtitle', def: 'IIT-JEE | NEET | CUET | OLYMPIADS | BOARDS' },
      { key: 'achievers_title', label: 'Achievers heading', def: 'Achievement Highlights & Student Achievers' },
      { key: 'circular_label', label: 'Circular heading suffix', def: 'CIRCULAR' },
    ],
  },
  {
    group: 'Section headings',
    fields: [
      { key: 'academics_title', label: 'Academics heading', def: 'Academic Wings & Facilities', labelField: true },
      { key: 'reviews_title', label: 'Reviews heading', def: 'What Parents Say', labelField: true },
      { key: 'site_gallery_title', label: 'Gallery heading', def: 'Campus Life & Student Achievers', labelField: true },
      { key: 'academics_kicker', label: 'Academics kicker', def: 'Academics' },
      { key: 'academics_heading', label: 'Academics heading (alt)', def: 'Academic Wings & Facilities' },
      { key: 'academics_cta', label: 'Academics link', def: 'Explore Academics →' },
      { key: 'reviews_kicker', label: 'Reviews kicker', def: 'Feedback' },
      { key: 'reviews_heading', label: 'Reviews heading (alt)', def: 'What Parents Say' },
      { key: 'faq_title', label: 'FAQ heading', def: 'Frequently Asked Questions' },
      { key: 'programmes_title', label: 'Programmes heading (AI theme)', def: 'Programmes' },
      { key: 'principal_message_title', label: 'Principal message heading', def: "Principal's Message" },
    ],
  },
  {
    group: 'Notice board (all themes)',
    fields: [
      { key: 'notices_kicker', label: 'Board label', def: 'Notices' },
      { key: 'notices_title', label: 'Board heading', def: 'Notices & Updates', labelField: true },
      { key: 'notices_intro', label: 'Intro line', def: 'Examination schedules, result announcements, holidays and campus activities — published directly by the school office.' },
      { key: 'notices_search_placeholder', label: 'Search placeholder', def: 'Search notices…' },
      { key: 'notices_empty', label: 'Empty state text', def: 'No notices in this category yet.' },
    ],
  },
  {
    group: 'Header, CTA & utility',
    fields: [
      { key: 'btn_parent_login', label: 'Parent / portal login', def: 'Parent Login' },
      { key: 'btn_portal_login', label: 'Portal login (mobile)', def: 'Portal Login' },
      { key: 'btn_admission', label: 'Admission header link', def: 'Admission' },
      { key: 'btn_enquire_now', label: 'Enquire now button', def: 'Enquire Now' },
      { key: 'btn_apply_now', label: 'Apply now button', def: 'Apply now' },
      { key: 'btn_need_help', label: 'Floating help tab', def: 'Need Help!' },
      { key: 'btn_chat_us', label: 'WhatsApp chat pill', def: 'Chat with us' },
      { key: 'btn_submit_another', label: 'Submit another enquiry', def: 'Submit another enquiry' },
      { key: 'talk_to_us_title', label: 'Talk to us heading', def: 'Talk to us' },
      { key: 'demo_form_note', label: 'Demo preview note', def: 'Demo preview — form submission is disabled.' },
    ],
  },
  {
    group: 'Admission enquiry (all themes)',
    fields: [
      { key: 'form_name', label: 'Name field', def: 'Your Name *' },
      { key: 'form_phone', label: 'Phone field', def: 'Phone / Mobile Number *' },
      { key: 'form_email', label: 'Email field', def: 'Email *' },
      { key: 'form_inquiry', label: 'Inquiry field label', def: 'Your Inquiry' },
      {
        key: 'form_inquiry_placeholder',
        label: 'Inquiry placeholder',
        def: 'Tell us what you need — service, timing, budget or any questions…',
      },
      { key: 'btn_submit_inquiry', label: 'Submit inquiry button', def: 'Submit Inquiry' },
      { key: 'adm_intro', label: 'Admissions intro line', def: 'Share your details and our admissions desk will call you back.' },
      { key: 'contact_subtitle', label: 'Contact page subtitle', def: 'Reach out to our campus office for visits, admissions or general queries.' },
    ],
  },
  {
    group: 'Admission form labels',
    fields: [
      { key: 'form_student_name', label: 'Student name', def: 'Student Full Name *' },
      { key: 'form_class', label: 'Class field', def: 'Applying for Class *' },
      { key: 'form_dob', label: 'Date of birth', def: 'Date of Birth' },
      { key: 'form_gender', label: 'Gender', def: 'Gender' },
      { key: 'form_gender_male', label: 'Gender option 1', def: 'Male' },
      { key: 'form_gender_female', label: 'Gender option 2', def: 'Female' },
      { key: 'form_gender_other', label: 'Gender option 3', def: 'Other' },
      { key: 'form_parent_name', label: 'Parent name', def: 'Parent / Guardian Name *' },
      { key: 'form_mobile', label: 'Mobile / WhatsApp', def: 'Mobile / WhatsApp *' },
      { key: 'form_email', label: 'Email', def: 'Email *' },
      { key: 'form_prev_school', label: 'Previous school', def: 'Previous School' },
      { key: 'form_address', label: 'Address', def: 'Address' },
      { key: 'form_parent_name_short', label: 'Parent name (short form)', def: 'Parent Name *' },
      { key: 'form_child_name', label: 'Child name', def: 'Child Name *' },
      { key: 'form_mobile_short', label: 'Mobile (short form)', def: 'Mobile No. *' },
      { key: 'form_grade_select', label: 'Select grade', def: 'Select Grade *' },
      {
        key: 'adm_success_note',
        label: 'Enquiry success note (email / fallback)',
        def: 'Our team will contact you shortly. Kind regards.',
      },
      { key: 'adm_success_title', label: 'Enquiry success title', def: 'Enquiry received' },
      { key: 'adm_closed_note', label: 'Admissions closed note', def: 'Admissions are currently closed.' },
    ],
  },
  {
    group: 'Section extras',
    fields: [
      { key: 'welcome_kicker', label: '"Welcome to" kicker', def: 'WELCOME TO' },
      { key: 'principal_label', label: 'Principal label', def: 'Principal' },
      { key: 'vision_title', label: 'Vision heading', def: 'Vision' },
      { key: 'mission_title', label: 'Mission heading', def: 'Mission' },
      { key: 'mission_body', label: 'Mission body', def: 'Our school motto HIGHER STRONGER BRIGHTER inspires a lifelong quest for knowledge, discipline, and global readiness.' },
      { key: 'reviews_sub', label: 'Reviews subtitle', def: 'Real stories from our school community.' },
      { key: 'latest_notice_label', label: 'Latest notice label', def: 'Latest Notice' },
      { key: 'grades_label', label: 'Grades label', def: 'Grades' },
      { key: 'timings_label', label: 'School timings label', def: 'School Timings' },
      { key: 'board_label', label: 'Board label', def: 'Board' },
      { key: 'board_label_fallback', label: 'Board fallback value', def: 'CBSE' },
      { key: 'affiliation_label', label: 'Affiliation label', def: 'Affiliation No.' },
      { key: 'school_code_label', label: 'School code label', def: 'School Code' },
      { key: 'verified_label', label: 'Verified fallback', def: 'Verified' },
      { key: 'curriculum_page_title', label: 'Curriculum page title', def: 'Curriculum & Programs' },
      { key: 'academics_facilities_title', label: 'Academics page title (alt)', def: 'Academics & Facilities' },
      { key: 'online_admission_application', label: 'Admission application title', def: 'Online Admission Application' },
    ],
  },
  {
    group: 'Inner pages',
    fields: [
      { key: 'about_heading', label: 'About block heading', def: 'About Us' },
      { key: 'academics_page_title', label: 'Academics page title', def: 'Academics' },
      { key: 'admissions_page_kicker', label: 'Admissions page kicker', def: 'Admissions Open' },
      { key: 'admissions_page_title', label: 'Admissions form title', def: 'Online Admission Form' },
      { key: 'admissions_form_note', label: 'Admissions form note', def: '' },
    ],
  },
  {
    group: 'Buttons & status',
    fields: [
      { key: 'btn_submit_application', label: 'Admission submit button', def: 'Submit Application' },
      { key: 'btn_sending', label: 'Sending status text', def: 'Sending...' },
      { key: 'btn_send_message', label: 'Contact send button', def: 'Send Message' },
      { key: 'btn_view_all', label: 'View all link', def: 'View all' },
    ],
  },
  {
    group: 'Contact page',
    fields: [
      { key: 'contact_title', label: 'Contact card heading', def: 'Contact Campus' },
      { key: 'contact_form_title', label: 'Enquiry form heading', def: 'Send an Enquiry' },
    ],
  },
  {
    group: 'Footer',
    fields: [
      { key: 'footer_col1_title', label: 'Column 1 heading', def: 'Quick Links' },
      { key: 'footer_col2_title', label: 'Column 2 heading', def: 'Parent Section' },
      { key: 'footer_col3_title', label: 'Column 3 heading', def: 'Information' },
      { key: 'footer_badge', label: 'Footer badge', def: 'Award Winning School' },
      { key: 'footer_login_label', label: 'Portal link label', def: 'Parent Login' },
      { key: 'footer_admission_label', label: 'Admissions link label', def: 'Admission' },
      { key: 'footer_achievers_label', label: 'Achievers link label', def: 'Achievers & Alumni' },
      { key: 'footer_help_label', label: 'Helpdesk link label', def: 'Helpdesk' },
      { key: 'footer_rights', label: 'Copyright line', def: 'All rights reserved.' },
    ],
  },
];

const EMPTY = { sections: {}, labels: {}, texts: {}, nav: [], gallery_mode: 'grid', hidden_gallery: [], hidden_tiles: [], hidden_items: [], removed_items: [], lists: {}, blocks: [], collections: {} };

export function getThemeControls(w) {
  const raw = w?.theme_controls && typeof w.theme_controls === 'object' ? w.theme_controls : EMPTY;
  const out = {
    sections: raw.sections && typeof raw.sections === 'object' ? raw.sections : {},
    labels: raw.labels && typeof raw.labels === 'object' ? raw.labels : {},
    texts: raw.texts && typeof raw.texts === 'object' ? raw.texts : {},
    nav: Array.isArray(raw.nav) ? raw.nav : [],
    gallery_mode: raw.gallery_mode === 'plain' ? 'plain' : 'grid',
    hidden_gallery: Array.isArray(raw.hidden_gallery) ? raw.hidden_gallery : [],
    hidden_tiles: Array.isArray(raw.hidden_tiles) ? raw.hidden_tiles : [],
    hidden_items: Array.isArray(raw.hidden_items) ? raw.hidden_items.map(String) : [],
    // Removal ledger: the last 30 elements, photos, sections and pages this
    // client deleted, each with enough data to put it back after a refresh.
    removed_items: Array.isArray(raw.removed_items) ? raw.removed_items : [],
    lists: raw.lists && typeof raw.lists === 'object' ? raw.lists : {},
    icons: raw.icons && typeof raw.icons === 'object' ? raw.icons : {},
    section_style: raw.section_style && typeof raw.section_style === 'object' ? raw.section_style : {},
    blocks: Array.isArray(raw.blocks) ? raw.blocks : [],
    page_blocks: raw.page_blocks && typeof raw.page_blocks === 'object' ? raw.page_blocks : {},
    pages: Array.isArray(raw.pages) ? raw.pages : [],
    // Repeatable groups owned by the site (not a tenant column): stats,
    // highlights, reviews. Read by the collections engine on every theme.
    collections: raw.collections && typeof raw.collections === 'object' ? raw.collections : {},
  };
  // Non-enumerable so it never leaks into the saved theme_controls JSON, but
  // every text lookup can pick industry wording instead of school wording.
  Object.defineProperty(out, 'category', {
    value: String(w?.category || w?.business_category || w?.theme_category || 'school').toLowerCase(),
    enumerable: false,
  });
  return out;
}

/**
 * Elements the client removed from the page (Edit Theme → click → Remove).
 * Stored as logical paths (`stats.1`, `hero_title`), so a removed element is
 * hidden on the live site and can be brought back from Restore.
 */
export function hiddenPaths(controls) {
  return getThemeControls({ theme_controls: controls }).hidden_items;
}

/** True when `path` (or a parent of it) was removed by the client. */
export function isPathHidden(controls, path) {
  const p = String(path || '').trim();
  if (!p) return false;
  return hiddenPaths(controls).some((h) => h === p || p.startsWith(`${h}.`));
}

/** Group path for a repeatable row: `stats.2.value` → `stats.2`. */
export function groupPathFor(path) {
  const parts = String(path || '').split('.').filter(Boolean);
  if (parts.length >= 3 && /^\d+$/.test(parts[1])) return `${parts[0]}.${parts[1]}`;
  if (parts.length === 2 && /^\d+$/.test(parts[1])) return `${parts[0]}.${parts[1]}`;
  return parts.join('.');
}

/** One repeatable list: saved rows win, else the theme's own defaults. */
export function getList(controls, key, defaults = []) {
  const saved = controls?.lists?.[key];
  if (Array.isArray(saved) && saved.length) return saved.map((v) => String(v));
  return (Array.isArray(defaults) ? defaults : []).map((v) => String(v));
}

/** Custom menu links the client added from the visual editor. */
export function customNavLinks(controls) {
  return (controls?.nav || []).filter((row) => row && row.custom && row.visible !== false);
}

/** Any hardcoded theme text — override from Super Admin, else catalog default, else theme fallback. */
export function txt(controls, key, fallback = '') {
  const val = controls?.texts?.[key];
  if (val && String(val).trim()) return val;
  const def = textDefaults(controls?.category || 'school')[key];
  return (def && String(def).trim()) || fallback;
}

/** Section visibility — default ON unless Super Admin turned it off. */
export function sectionOn(controls, key) {
  const val = controls?.sections?.[key];
  return val === undefined ? true : Boolean(val);
}

export function sectionTitle(controls, key, fallback = '') {
  const val = controls?.labels?.[key];
  return (val && String(val).trim()) || fallback;
}

/** Merge custom nav labels/visibility/order with the theme's defaults. */
export function themeNav(controls, defaults = NAV_DEFAULTS, slugs = {}) {
  const custom = controls?.nav || [];
  const map = new Map(custom.map((r) => [r.id, r]));
  const ordered = [];
  custom.forEach((r) => {
    const base = defaults.find((d) => d.id === r.id);
    if (base) ordered.push({ ...base, label: r.label || base.label, visible: r.visible !== false });
  });
  defaults.forEach((d) => {
    if (!map.has(d.id)) ordered.push({ ...d, visible: true });
  });
  return ordered
    .filter((item) => item.visible !== false)
    .map((item) => ({ ...item, to: slugs[item.id] || '' }));
}

/** Filter gallery/achiever rows hidden from the theme by the Super Admin. */
export function visibleGallery(controls, rows) {
  const hidden = new Set((controls?.hidden_gallery || []).map(Number));
  return (Array.isArray(rows) ? rows : []).filter((_row, idx) => !hidden.has(idx));
}

/** Plain gallery = single-column list style (no masonry/categories). */
export function plainGallery(controls) {
  return controls?.gallery_mode === 'plain';
}

/** Every known text key with its built-in default (editor seeds inputs from this). */
export function textDefaults(category = 'school') {
  const out = {};
  textCatalog(category).forEach((group) =>
    group.fields.forEach((f) => {
      if (!f.labelField) out[f.key] = f.def || '';
    })
  );
  return out;
}

/** Section-heading defaults (stored in `labels`, not `texts`). */
export function labelDefaults(category = 'school') {
  const out = {};
  textCatalog(category).forEach((group) =>
    group.fields.forEach((f) => {
      if (f.labelField && f.def) out[f.key] = f.def;
    })
  );
  return out;
}

/** Resolved text map: saved override first, else the built-in default — never blank. */
export function resolveTexts(controls, category = 'school') {
  const saved = controls?.texts || {};
  const out = {};
  Object.entries(textDefaults(category)).forEach(([key, def]) => {
    const val = saved[key];
    out[key] = val && String(val).trim() ? val : def;
  });
  return out;
}

/** Always show the required asterisk on enquiry email labels. */
export function requiredMark(label, fallback = 'Email') {
  const text = String(label || fallback).trim() || fallback;
  return /\*\s*$/.test(text) ? text : `${text} *`;
}

/** Text lookup that also falls back to the catalog default (no hardcoded drift). */
export function themeText(controls, key, fallback = '') {
  const val = controls?.texts?.[key];
  if (val && String(val).trim()) return val;
  const def = textDefaults(controls?.category || 'school')[key];
  return (def && String(def).trim()) || fallback;
}

/** Inquiry textarea placeholder — category default from Edit Theme, else catalog. */
export function inquiryPlaceholder(controls) {
  return themeText(controls, 'form_inquiry_placeholder');
}
