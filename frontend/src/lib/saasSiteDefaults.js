export const DEFAULT_SAAS_SITE_CONTENT = {
  brand: {
    name: 'EduVault',
    powered_by: 'by SELECTION AIM',
    footer_powered_by: 'Powered by SELECTION AIM',
    theme: '#EE6330',
  },
  home: {
    headline_prefix: 'Smart',
    headline_highlight: 'School Management',
    headline_suffix: 'Software for Modern Schools',
    subtitle:
      'EduVault unites online admissions, student records, attendance, fee receipts, notices, and your official school website on one cloud platform.',
    primary_cta: 'Request Demo',
    secondary_cta: 'Try Live Portal',
    flow_pills: ['📝 Admissions', '✅ Attendance', '🧾 Fees', '🌐 Website'],
    campus_kpis: [
      { value: '500+', label: 'Students' },
      { value: '96%', label: 'Present' },
      { value: '14', label: 'Admissions' },
      { value: '₹2.4L', label: 'Fee Paid' },
    ],
    trust_strip: [
      { badge: 'CBSE', name: 'Delhi Public International Academy' },
      { badge: 'ICSE', name: "St. Xavier's Global School" },
      { badge: 'IB', name: 'Greenwood International Academy' },
      { badge: 'K–12', name: 'State & Public Board Campuses' },
    ],
  },
  features: {
    heading: "India's Complete Online School Management Software",
    subtitle:
      'An end-to-end campus ERP connecting parent enquiries, classrooms, fees, and your official school website.',
    steps: [
      { emoji: '🌐', badge: 'STEP 1', title: 'School Website', desc: 'Parent fills admission form' },
      { emoji: '📝', badge: '+3 NEW', title: 'Admission Desk', desc: '1-Click enroll to class' },
      { emoji: '✅', badge: '96%', title: 'Daily Attendance', desc: 'Class register in seconds' },
      { emoji: '🧾', badge: 'PAID', title: 'Fees & Notices', desc: 'Receipts + live circulars' },
    ],
    campus_cards: [
      { image: '/images/admissions.jpg', emoji: '📝', title: 'Admissions Office', tag: 'Enquiry → Enroll' },
      { image: '/images/classroom.jpg', emoji: '👩‍🏫', title: 'Smart Classrooms', tag: 'Daily Attendance' },
      { image: '/images/hero-campus.jpg', emoji: '🏫', title: 'Official Campus Site', tag: '.edu.in + Notices' },
    ],
  },
  websites: {
    eyebrow: 'Managed School Websites',
    heading: 'Official Website Designs for Your Campus',
    cta_label: 'Request Website Setup',
    themes: [
      { id: 'emerald', name: 'Sample 1', board: 'CBSE', swatch: '#00703c', image: '/samples/school-emerald.png' },
      { id: 'crimson', name: 'Sample 2', board: 'ICSE', swatch: '#9b0c29', image: '/samples/school-crimson.png' },
      { id: 'royal', name: 'Sample 3', board: 'CBSE', swatch: '#0d2d52', image: '/samples/school-royal.png' },
      { id: 'indigo', name: 'Sample 4', board: 'IB', swatch: '#0b3c63', image: '/samples/school-indigo.png' },
    ],
  },
  live_demo: {
    eyebrow: 'Instant Experience',
    heading: 'Schools Already Running on EduVault',
    login_link_label: 'School Login',
    portals: [],
  },
  testimonials: {
    eyebrow: 'Client Reviews',
    heading: 'What School Leaders Say',
    subtitle:
      'Real feedback from principals, directors and academic heads running their campus on EduVault.',
    items: [
      {
        name: 'Academic Head',
        role: 'Principal',
        meta: 'CBSE School · New Delhi',
        rating: 5,
        quote:
          'Admissions, attendance and fee receipts moved into one dashboard. Our office saves close to two hours every single day.',
      },
      {
        name: 'School Director',
        role: 'Director',
        meta: 'ICSE School · Lucknow',
        rating: 5,
        quote:
          'The website plus ERP in one subscription was the biggest win — parents apply online and we enroll in one click.',
      },
      {
        name: 'IT Coordinator',
        role: 'Coordinator',
        meta: 'IB School · Bengaluru',
        rating: 4,
        quote:
          'Setup took a single afternoon. Class-wise fee tracking and WhatsApp reminders alone recovered most of our pending dues.',
      },
    ],
  },
  faqs: {
    eyebrow: 'Questions & Answers',
    heading: 'Frequently Asked Questions',
    subtitle: 'Everything schools ask before moving their campus online with EduVault.',
    items: [
      {
        question: 'How long does it take to launch our school website?',
        answer:
          'Shared details are enough — AI drafts every page in minutes and the EduVault team publishes your site with a live link in 24–48 hours.',
      },
      {
        question: 'Can we use our own school domain name?',
        answer:
          'Yes. You can use a free subdomain instantly or connect your own .edu.in / .com domain with DNS verification and free SSL.',
      },
      {
        question: 'Is students\u2019 and fee data safe?',
        answer:
          'Every school gets an isolated tenant database with role-based access, so staff only see the modules allowed to them.',
      },
      {
        question: 'Does it work on mobile for parents and teachers?',
        answer:
          'EduVault is fully responsive — admissions, attendance and fee receipts work smoothly on any phone or tablet.',
      },
      {
        question: 'What is included in the subscription?',
        answer:
          'Online admissions, student directory, attendance, fee register with receipts, notices, fee reminder automation and your managed school website.',
      },
      {
        question: 'Can we migrate from Excel sheets or another ERP?',
        answer:
          'Yes. Our team imports your existing student and fee records in CSV format during onboarding at no extra cost.',
      },
    ],
  },
  contact: {
    eyebrow: 'Powered by SELECTION AIM',
    heading: 'Make Your School Smart with EduVault',
    form_title: 'Book a Free School Demo',
    modal_heading: 'Make Your School Smart',
    modal_highlight: 'With EduVault ERP',
    modal_side_title: "Let's Make Your School Smart",
    modal_side_desc:
      'Automate admissions, attendance, fee receipts, and launch your official campus website with SELECTION AIM.',
    phone: '+91 97952 98080',
    address: 'Gurugram, Near Vatika Chowk, Haryana, India',
    emails: [
      'info@selectionaim.com',
      'enquiry@selectionaim.com',
      'support@selectionaim.com',
      'business@selectionaim.com',
      'careers@selectionaim.com',
    ],
    copyright_text: 'EduVault · Powered by SELECTION AIM.',
  },
};

export function mergeSaasSiteContent(saved) {
  const base = JSON.parse(JSON.stringify(DEFAULT_SAAS_SITE_CONTENT));
  if (!saved || typeof saved !== 'object') return base;
  Object.keys(base).forEach((sec) => {
    if (saved[sec] && typeof saved[sec] === 'object') {
      base[sec] = { ...base[sec], ...saved[sec] };
    }
  });
  return base;
}
