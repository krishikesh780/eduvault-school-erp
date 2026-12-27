// Dashboard vocabulary per business category.
//
// The Overview page used school wording for everybody ("Enrolled Students",
// "Class-Wise Fee Collection"), which reads wrong on a gym, tax firm or lab.
// One lookup here keeps KPIs, section titles and the empty-state copy aligned
// with the client's vertical. A Super Admin rename in /admin/features always
// wins: pass the customised registry labels as `customLabels`.
import { siteCopy } from './siteCategoryCopy';

const GROUPS = {
  school: 'classes',
  coaching: 'batches',
  university: 'faculties',
  gym: 'programmes',
  hospital: 'departments',
  tax: 'service groups',
  digital_marketing: 'service groups',
  real_estate: 'project types',
  pharmacy: 'product groups',
  pathology: 'test groups',
  it_consultancy: 'service groups',
  factory: 'catalogue groups',
  local_service: 'service groups',
  pg: 'room groups',
  food: 'menu groups',
  professional: 'package groups',
  local: 'service groups',
};

const CARDS = {
  school: {
    students: 'Enrolled Students',
    attendance: 'Attendance Today',
    fees: 'Fees Collected',
    dues: 'Pending Dues',
    inquiries: 'Website Inquiries',
    notices: 'Notices Live',
    feeSection: 'Class-Wise Fee Collection',
    admissionSection: 'Recent Admissions',
    noticeSection: 'Latest Notices',
  },
  coaching: {
    students: 'Enrolled Students',
    attendance: 'Attendance Today',
    fees: 'Fees Collected',
    dues: 'Pending Dues',
    inquiries: 'Website Inquiries',
    notices: 'Notices Live',
    feeSection: 'Batch-Wise Fee Collection',
    admissionSection: 'Recent Admissions',
    noticeSection: 'Latest Notices',
  },
  university: {
    students: 'Enrolled Students',
    attendance: 'Attendance Today',
    fees: 'Fees Collected',
    dues: 'Pending Dues',
    inquiries: 'Website Inquiries',
    notices: 'Notices Live',
    feeSection: 'Faculty-Wise Fee Collection',
    admissionSection: 'Recent Admissions',
    noticeSection: 'Latest Notices',
  },
  gym: {
    students: 'Active Members',
    attendance: 'Check-ins Today',
    fees: 'Membership Collected',
    dues: 'Pending Renewals',
    inquiries: 'Website Enquiries',
    notices: 'Offers Live',
    feeSection: 'Membership Collection by Programme',
    admissionSection: 'Recent Trials',
    noticeSection: 'Latest Updates',
  },
  hospital: {
    students: 'Registered Patients',
    attendance: 'OPD Visits Today',
    fees: 'Billing Collected',
    dues: 'Outstanding Bills',
    inquiries: 'Website Enquiries',
    notices: 'Updates Live',
    feeSection: 'Department-Wise Billing',
    admissionSection: 'Recent Appointments',
    noticeSection: 'Latest Updates',
  },
  tax: {
    students: 'Active Clients',
    attendance: 'Activity Today',
    fees: 'Billing Collected',
    dues: 'Outstanding Invoices',
    inquiries: 'Website Enquiries',
    notices: 'Updates Live',
    feeSection: 'Client Billing by Service',
    admissionSection: 'Recent Intake',
    noticeSection: 'Latest Updates',
  },
  digital_marketing: {
    students: 'Active Clients',
    attendance: 'Activity Today',
    fees: 'Revenue Collected',
    dues: 'Outstanding Invoices',
    inquiries: 'Website Leads',
    notices: 'Updates Live',
    feeSection: 'Revenue by Service',
    admissionSection: 'Recent Proposals',
    noticeSection: 'Latest Updates',
  },
  real_estate: {
    students: 'Active Buyers',
    attendance: 'Activity Today',
    fees: 'Collections',
    dues: 'Outstanding Payments',
    inquiries: 'Website Enquiries',
    notices: 'Updates Live',
    feeSection: 'Project-Wise Collections',
    admissionSection: 'Recent Site Visits',
    noticeSection: 'Latest Updates',
  },
  pharmacy: {
    students: 'Registered Customers',
    attendance: 'Activity Today',
    fees: 'Sales Collected',
    dues: 'Outstanding Payments',
    inquiries: 'Website Enquiries',
    notices: 'Updates Live',
    feeSection: 'Sales by Product Group',
    admissionSection: 'Recent Orders',
    noticeSection: 'Latest Updates',
  },
  pathology: {
    students: 'Registered Patients',
    attendance: 'Collections Today',
    fees: 'Billing Collected',
    dues: 'Outstanding Bills',
    inquiries: 'Website Enquiries',
    notices: 'Updates Live',
    feeSection: 'Billing by Test Group',
    admissionSection: 'Recent Bookings',
    noticeSection: 'Latest Updates',
  },
  it_consultancy: {
    students: 'Active Clients',
    attendance: 'Activity Today',
    fees: 'Billing Collected',
    dues: 'Outstanding Invoices',
    inquiries: 'Website Enquiries',
    notices: 'Updates Live',
    feeSection: 'Billing by Service',
    admissionSection: 'Recent Discovery Calls',
    noticeSection: 'Latest Updates',
  },
  factory: {
    students: 'Registered Buyers',
    attendance: 'Activity Today',
    fees: 'Collections',
    dues: 'Outstanding Payments',
    inquiries: 'Buyer Enquiries',
    notices: 'Updates Live',
    feeSection: 'Collections by Product',
    admissionSection: 'Recent Quote Requests',
    noticeSection: 'Latest Updates',
  },
  local_service: {
    students: 'Registered Clients',
    attendance: 'Activity Today',
    fees: 'Collections',
    dues: 'Outstanding Payments',
    inquiries: 'Booking Enquiries',
    notices: 'Updates Live',
    feeSection: 'Collections by Service',
    admissionSection: 'Recent Bookings',
    noticeSection: 'Latest Updates',
  },
  pg: {
    students: 'Registered Residents',
    attendance: 'Activity Today',
    fees: 'Rent Collected',
    dues: 'Pending Rent',
    inquiries: 'Stay Enquiries',
    notices: 'Notices Live',
    feeSection: 'Collections by Room',
    admissionSection: 'Recent Visit Requests',
    noticeSection: 'Latest Notices',
  },
  food: {
    students: 'Registered Subscribers',
    attendance: 'Activity Today',
    fees: 'Collections',
    dues: 'Pending Payments',
    inquiries: 'Order Enquiries',
    notices: 'Updates Live',
    feeSection: 'Collections by Plan',
    admissionSection: 'Recent Meal Plans',
    noticeSection: 'Latest Updates',
  },
  professional: {
    students: 'Registered Clients',
    attendance: 'Activity Today',
    fees: 'Collections',
    dues: 'Outstanding Payments',
    inquiries: 'Consultation Leads',
    notices: 'Updates Live',
    feeSection: 'Collections by Package',
    admissionSection: 'Recent Consultations',
    noticeSection: 'Latest Updates',
  },
  local: {
    students: 'Registered Customers',
    attendance: 'Activity Today',
    fees: 'Collections',
    dues: 'Outstanding Payments',
    inquiries: 'Website Enquiries',
    notices: 'Updates Live',
    feeSection: 'Collections by Service',
    admissionSection: 'Recent Bookings',
    noticeSection: 'Latest Updates',
  },
};

const GENERIC = {
  students: 'Active Clients',
  attendance: 'Activity Today',
  fees: 'Revenue Collected',
  dues: 'Outstanding Payments',
  inquiries: 'Website Enquiries',
  notices: 'Updates Live',
  feeSection: 'Collection Overview',
  admissionSection: 'Recent Enquiries',
  noticeSection: 'Latest Updates',
};

// Header name for the tenant shell. Never "School" on a gym or a tax firm.
const WORKSPACE = {
  school: 'School Workspace',
  coaching: 'Institute Workspace',
  university: 'University Workspace',
  gym: 'Gym Workspace',
  hospital: 'Clinic Workspace',
  tax: 'Firm Workspace',
  digital_marketing: 'Agency Workspace',
  real_estate: 'Developer Workspace',
  pharmacy: 'Pharmacy Workspace',
  pathology: 'Lab Workspace',
  it_consultancy: 'Firm Workspace',
  factory: 'Works Workspace',
  local_service: 'Studio Workspace',
  pg: 'PG Workspace',
  food: 'Kitchen Workspace',
  professional: 'Practice Workspace',
  local: 'Business Workspace',
};

// Inbox board title + sub-copy per vertical.
const INBOX = {
  school: { title: 'Recent Enquiries', hint: 'Website and walk-in leads awaiting follow-up' },
  coaching: { title: 'Recent Enquiries', hint: 'Website and counter leads awaiting follow-up' },
  university: { title: 'Recent Enquiries', hint: 'Website and admission-desk leads awaiting follow-up' },
  gym: { title: 'Recent Enquiries', hint: 'Trial requests and membership leads' },
  hospital: { title: 'Recent Enquiries', hint: 'Appointment requests and OPD callbacks' },
  tax: { title: 'Recent Enquiries', hint: 'Filing and consultation requests' },
  digital_marketing: { title: 'Latest Leads', hint: 'Proposal requests and inbound briefs' },
  real_estate: { title: 'Recent Enquiries', hint: 'Site-visit requests and buyer leads' },
  pharmacy: { title: 'Recent Requests', hint: 'Order and refill requests' },
  pathology: { title: 'Recent Bookings', hint: 'Test bookings and collection requests' },
  it_consultancy: { title: 'Latest Leads', hint: 'Discovery calls and inbound briefs' },
  factory: { title: 'Recent Enquiries', hint: 'Bulk quote requests and buyer callbacks' },
  local_service: { title: 'Recent Enquiries', hint: 'Booking requests and walk-in leads' },
  pg: { title: 'Recent Enquiries', hint: 'Room visits and stay requests' },
  food: { title: 'Recent Enquiries', hint: 'Meal-plan orders and catering leads' },
  professional: { title: 'Recent Enquiries', hint: 'Consultation requests and site-visit leads' },
  local: { title: 'Recent Enquiries', hint: 'Booking requests and walk-in leads' },
};

/** "1 member" / "6 members" — the dashboard shows both today. */
export function pluralCount(n, word) {
  const count = Number(n) || 0;
  const singular = String(word || '').replace(/ies$/, 'y').replace(/s$/, '');
  return `${count.toLocaleString('en-IN')} ${count === 1 ? singular : word}`;
}

/**
 * Category-aware dashboard copy.
 * @param {string} category      school | gym | tax | … (any catalog key)
 * @param {object} customLabels  {module_key: label} for Super Admin renames
 */
export function dashboardCopy(category, customLabels = {}) {
  const id = String(category || 'school').toLowerCase();
  const copy = siteCopy(id);
  const words = { ...GENERIC, ...(CARDS[id] || {}) };
  const pick = (key, fallback) => customLabels[key] || words[fallback || key] || key;
  const groupUnit = GROUPS[id] || 'groups';
  const workspace =
    WORKSPACE[id] || `${copy.label || copy.entity || 'Business'} Workspace`;
  const audiencePlural = String(copy.audience || 'clients').toLowerCase();
  const inbox = INBOX[id] || { title: 'Recent Enquiries', hint: 'Inbound leads awaiting follow-up' };

  return {
    category: id,
    entity: copy.entity,
    label: copy.label || copy.entity,
    edu: Boolean(copy.edu),
    session: copy.sessionLabel || 'Session',
    audience: copy.audience,
    audiencePlural,
    count: (n) => pluralCount(n, audiencePlural),
    workspace,
    groupUnit,
    cards: {
      students: {
        label: pick('students'),
        sub: (groups) => `${groups || 0} active ${groupUnit}`,
      },
      admissions: {
        label: customLabels.admissions || (copy.edu ? 'Admissions' : copy.admissions),
        short: copy.admissions,
        sub: (active) => `${active || 0} active · website & walk-in desk`,
      },
      attendance: {
        label: pick('attendance'),
        sub: (present, marked) =>
          copy.edu
            ? (marked ? `${present || 0} present of ${marked} marked` : 'Not marked today')
            : (marked ? `${marked} logged today` : 'Nothing logged today'),
      },
      fees: {
        label: pick('fees'),
        sub: (pct, due) => `${pct || 0}% of ${due} ${copy.edu ? 'billed' : 'invoiced'}`,
      },
      dues: {
        label: pick('dues'),
        sub: () => (copy.edu ? 'Track class-wise dues →' : 'Track outstanding balances →'),
      },
      inquiries: {
        label: pick('inquiries'),
        sub: (fresh) => `${fresh || 0} new awaiting follow-up`,
      },
      notices: {
        label: pick('notices'),
        sub: (total) => (total ? `${pluralCount(total, 'notice')} in total` : 'Published on your website'),
      },
    },
    sections: {
      fees: words.feeSection,
      admissions: words.admissionSection,
      notices: words.noticeSection,
      inquiries: inbox.title,
      inquiriesHint: inbox.hint,
      feesHint: `Paid vs pending across ${groupUnit}`,
    },
    empty: {
      title: 'No modules enabled yet',
      body: `Your administrator will enable the modules for your ${copy.entity.toLowerCase()} shortly.`,
    },
    getStarted: 'Get started',
  };
}

export default dashboardCopy;
