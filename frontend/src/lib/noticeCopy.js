// Per-industry Notice Board vocabulary (types + wording + sample notices).
//
// The backend is the source of truth (`core/notice_copy.py` → category catalog →
// `/public/catalog` + `notice_meta` in the site payload). This module mirrors
// the built-in defaults so the dashboard and every theme render category-native
// wording on first paint, before (or without) the catalog request.

export const SAMPLE_NOTICES = {
  school: [
    {
      id: 'sample-exam',
      category: 'Exam',
      title: 'Half-Yearly Examination Date Sheet Released',
      body: 'The date sheet for Classes VI–XII is now available. Students must report 30 minutes before the exam and carry their admit card.',
      is_pinned: true,
    },
    {
      id: 'sample-result',
      category: 'Result',
      title: 'Term-I Result Declaration & Parent–Teacher Meeting',
      body: 'Report cards will be handed over during the PTM. Parents are requested to attend with their ward in school uniform.',
      is_pinned: false,
    },
    {
      id: 'sample-event',
      category: 'Event',
      title: 'Annual Sports Meet — Registration Open',
      body: 'Students interested in athletics, kabaddi, football and chess can register with their class teacher before the closing date.',
      is_pinned: false,
    },
  ],
  gym: [
    { id: 's1', category: 'Batch', title: 'New morning batch starts Monday', body: 'Strength and conditioning batch at 6:00 am — 8 spots left. Talk to your coach to book a slot.', is_pinned: true },
    { id: 's2', category: 'Timetable', title: 'Studio timings this week', body: 'Floor stays open 6:00 am – 11:00 pm. Personal training slots are by appointment.', is_pinned: false },
    { id: 's3', category: 'Offer', title: 'Refer a friend, both get a free month', body: 'Existing members who refer a friend get one month free once the friend joins.', is_pinned: false },
  ],
  hospital: [
    { id: 's1', category: 'Camp', title: 'Free health check-up camp this Sunday', body: '9:00 am – 1:00 pm at the main OPD block. Registration opens at the reception desk.', is_pinned: true },
    { id: 's2', category: 'OPD', title: 'OPD timings', body: 'General OPD Mon – Sat, 9:00 am – 6:00 pm. Specialist OPD Monday to Friday.', is_pinned: false },
    { id: 's3', category: 'Doctor Roster', title: 'Duty doctor roster updated', body: 'Check the front desk for this week’s duty doctor and specialist availability.', is_pinned: false },
  ],
  tax: [
    { id: 's1', category: 'Deadline', title: 'Filing season is open — book your slot', body: 'Book early to avoid the last-minute rush. Keep your income documents ready.', is_pinned: true },
    { id: 's2', category: 'Compliance', title: 'GST return dates for this month', body: 'GSTR-1 and GSTR-3B dates are approaching. Share your books with us a week in advance.', is_pinned: false },
    { id: 's3', category: 'Service Update', title: 'Year-end audit slots filling up', body: 'We are taking a limited number of audit engagements this quarter.', is_pinned: false },
  ],
  it_consultancy: [
    { id: 's1', category: 'Service Update', title: 'New cloud and DevOps engagement slots open', body: 'We have opened two delivery slots for the coming quarter. Book a discovery call with the team.', is_pinned: true },
    { id: 's2', category: 'Case Study', title: 'Platform migration case study published', body: 'A recent migration cut deployment time by 60%. Ask us for the full write-up.', is_pinned: false },
    { id: 's3', category: 'Hiring', title: 'We are hiring senior engineers', body: 'Openings for backend and platform engineers. Share the role with anyone who fits.', is_pinned: false },
  ],
  real_estate: [
    { id: 's1', category: 'Launch', title: 'New project launch this month', body: '2, 3 and 4 BHK configurations. Pre-launch pricing for early bookings.', is_pinned: true },
    { id: 's2', category: 'Site Visit', title: 'Site visits open daily', body: 'Book a guided site visit with our team. Payment plans available on request.', is_pinned: false },
    { id: 's3', category: 'Possession', title: 'Possession schedule update', body: 'Handover for the first tower starts from the next quarter.', is_pinned: false },
  ],
  factory: [
    { id: 's1', category: 'Production', title: 'Bulk quotes open this week', body: 'Share the drawing and monthly quantity for a written quote. Factory visits are by appointment.', is_pinned: true },
    { id: 's2', category: 'Dispatch', title: 'Dispatch window for the current lot', body: 'The current production lot leaves the works this week. Buyers can collect inspection sheets with the invoice.', is_pinned: false },
    { id: 's3', category: 'Buyer Visit', title: 'Works open for buyer visits', body: 'Call or WhatsApp sales to fix a visit. The address is on the contact section.', is_pinned: false },
  ],
  local_service: [
    { id: 's1', category: 'Booking', title: 'Weekend slots now open', body: 'Book a date and time slot for hair, bridal or repair. The desk confirms on WhatsApp or a call.', is_pinned: true },
    { id: 's2', category: 'Offer', title: 'Seasonal package listed on the rate card', body: 'Starting prices are on the rate card. Custom work is confirmed before the service starts.', is_pinned: false },
    { id: 's3', category: 'Hours', title: 'Studio timings this week', body: 'Walk-ins are welcome during opening hours. Home visits are by booked slot.', is_pinned: false },
  ],
  pg: [
    { id: 's1', category: 'Rooms', title: 'Room visits open this week', body: 'Share the room type and a visit date. The warden confirms the slot on WhatsApp or a call.', is_pinned: true },
    { id: 's2', category: 'Meals', title: 'Dinner menu for this week', body: 'Breakfast and dinner are served in the dining hall. Sunday parent visits stay open.', is_pinned: false },
    { id: 's3', category: 'Gate', title: 'Gate locks at 9:30 PM', body: 'Late entry needs a call to the warden. Overnight guests are not allowed.', is_pinned: false },
  ],
  food: [
    { id: 's1', category: 'Menu', title: "This week's tiffin menu is posted", body: 'Lunch leaves the kitchen by 11:30 AM. Dinner drops between 7:30 PM and 8:30 PM.', is_pinned: true },
    { id: 's2', category: 'Pause', title: 'Pause a dabba the night before', body: 'Message before 8 PM and the unused day is added to the next month.', is_pinned: false },
    { id: 's3', category: 'Delivery', title: 'Sector delivery belt this week', body: 'Sector 62, 63, 18 and nearby office parks are on the lunch route.', is_pinned: false },
  ],
  professional: [
    { id: 's1', category: 'Consultation', title: 'Free consultation slots this week', body: 'Share the job on the consultation form. The desk calls back with a written package.', is_pinned: true },
    { id: 's2', category: 'Site Visit', title: 'Measurement visits by appointment', body: 'Site and shop-front measurements are booked on working days. Photos of similar work are in the portfolio.', is_pinned: false },
    { id: 's3', category: 'Handover', title: 'Handover checklist for completed jobs', body: 'Every finished job includes photos and a handover note for the client.', is_pinned: false },
  ],
  generic: [
    { id: 's1', category: 'Update', title: 'We have a new website', body: 'Browse our services and get in touch through the contact form.', is_pinned: true },
    { id: 's2', category: 'Offer', title: 'Limited-time offer', body: 'Mention this offer when you enquire this month.', is_pinned: false },
    { id: 's3', category: 'General', title: 'Holiday notice', body: 'Our office will remain closed on public holidays. Emails are monitored.', is_pinned: false },
  ],
};

const COPY = {
  school: {
    board_label: 'Notice Board',
    heading: 'Notices & Updates',
    intro: 'Examination schedules, result announcements, holidays and campus activities — published directly by the school office.',
    search_placeholder: 'Search notices…',
    empty: 'No notices in this category yet.',
    types: ['Exam', 'Result', 'Event', 'Holiday', 'Admission', 'Circular', 'General'],
  },
  coaching: {
    board_label: 'Notice Board',
    heading: 'Batch Notices & Updates',
    intro: 'Test schedules, result announcements, batch timings and centre circulars — published directly by the academic office.',
    search_placeholder: 'Search notices…',
    empty: 'No notices in this batch yet.',
    types: ['Test', 'Result', 'Batch', 'Holiday', 'Admission', 'Circular', 'General'],
  },
  university: {
    board_label: 'Notice Board',
    heading: 'Notices & Circulars',
    intro: "Examination schedules, result declarations, admission circulars and campus events — published directly by the registrar's office.",
    search_placeholder: 'Search notices…',
    empty: 'No notices in this department yet.',
    types: ['Exam', 'Result', 'Admission', 'Event', 'Circular', 'Holiday', 'General'],
  },
  gym: {
    board_label: 'Announcements',
    heading: 'Studio Updates',
    intro: 'Batch timings, class changes, offers and studio holidays — posted by your coaches.',
    search_placeholder: 'Search studio updates…',
    empty: 'No studio updates yet.',
    types: ['Batch', 'Timetable', 'Offer', 'Event', 'Holiday', 'General'],
  },
  hospital: {
    board_label: 'Announcements',
    heading: 'Hospital Notices',
    intro: 'OPD timings, health camps, doctor availability and circulars — posted by the hospital office.',
    search_placeholder: 'Search hospital notices…',
    empty: 'No hospital notices yet.',
    types: ['OPD', 'Camp', 'Doctor Roster', 'Circular', 'Holiday', 'General'],
  },
  pathology: {
    board_label: 'Announcements',
    heading: 'Lab Notices',
    intro: 'Home collection timings, turnaround updates, camp schedules and circulars — posted by the lab.',
    search_placeholder: 'Search lab notices…',
    empty: 'No lab notices yet.',
    types: ['Collection', 'Report Update', 'Camp', 'Circular', 'Holiday', 'General'],
  },
  pharmacy: {
    board_label: 'Announcements',
    heading: 'Store Updates',
    intro: 'Stock and refill updates, delivery timings, offers and circulars — posted by the store.',
    search_placeholder: 'Search store updates…',
    empty: 'No store updates yet.',
    types: ['Stock', 'Delivery', 'Offer', 'Circular', 'Holiday', 'General'],
  },
  tax: {
    board_label: 'Announcements',
    heading: 'Deadlines & Client Updates',
    intro: 'Compliance deadlines, service updates, notices and circulars — posted by the firm.',
    search_placeholder: 'Search announcements…',
    empty: 'No announcements yet.',
    types: ['Deadline', 'Compliance', 'Service Update', 'Circular', 'Holiday', 'General'],
  },
  it_consultancy: {
    board_label: 'Announcements',
    heading: 'Firm Updates',
    intro: 'Service updates, case studies, hiring notes and circulars — posted by the firm.',
    search_placeholder: 'Search firm updates…',
    empty: 'No firm updates yet.',
    types: ['Service Update', 'Case Study', 'Hiring', 'Circular', 'Holiday', 'General'],
  },
  real_estate: {
    board_label: 'Announcements',
    heading: 'Project Updates',
    intro: 'Project launches, possession schedules, site-visit windows and circulars — posted by the developer.',
    search_placeholder: 'Search project updates…',
    empty: 'No project updates yet.',
    types: ['Launch', 'Site Visit', 'Possession', 'Circular', 'Holiday', 'General'],
  },
  digital_marketing: {
    board_label: 'Announcements',
    heading: 'Agency Updates',
    intro: 'Service updates, campaign notes, hiring updates and circulars — posted by the agency.',
    search_placeholder: 'Search agency updates…',
    empty: 'No agency updates yet.',
    types: ['Service Update', 'Case Study', 'Hiring', 'Circular', 'Holiday', 'General'],
  },
  factory: {
    board_label: 'Announcements',
    heading: 'Factory & Dispatch Updates',
    intro: 'Production slots, dispatch dates, buyer visits and holiday notices — posted by the works office.',
    search_placeholder: 'Search factory updates…',
    empty: 'No factory updates yet.',
    types: ['Dispatch', 'Production', 'Buyer Visit', 'Holiday', 'General'],
  },
  local_service: {
    board_label: 'Announcements',
    heading: 'Studio & Service Updates',
    intro: 'Opening hours, seasonal offers, menu changes and holiday notices — posted by the studio.',
    search_placeholder: 'Search studio updates…',
    empty: 'No studio updates yet.',
    types: ['Offer', 'Hours', 'Booking', 'Menu', 'Holiday', 'General'],
  },
  pg: {
    board_label: 'Announcements',
    heading: 'PG & Hostel Notices',
    intro: 'Gate timings, meal changes, visitor hours and holiday notices — posted by the warden.',
    search_placeholder: 'Search PG notices…',
    empty: 'No PG notices yet.',
    types: ['Rooms', 'Meals', 'Visitors', 'Gate', 'Holiday', 'General'],
  },
  food: {
    board_label: 'Announcements',
    heading: 'Kitchen & Delivery Updates',
    intro: 'Weekly menus, pause rules, delivery slots and holiday notices — posted by the kitchen.',
    search_placeholder: 'Search kitchen updates…',
    empty: 'No kitchen updates yet.',
    types: ['Menu', 'Delivery', 'Pause', 'Catering', 'Holiday', 'General'],
  },
  professional: {
    board_label: 'Announcements',
    heading: 'Project & Consultation Updates',
    intro: 'Site visits, package changes, handover notes and holiday notices — posted by the practice.',
    search_placeholder: 'Search project updates…',
    empty: 'No project updates yet.',
    types: ['Consultation', 'Site Visit', 'Handover', 'Holiday', 'General'],
  },
  local: {
    board_label: 'Announcements',
    heading: 'Shop & Service Updates',
    intro: 'Opening hours, seasonal offers, new arrivals and holiday notices — posted by the business.',
    search_placeholder: 'Search updates…',
    empty: 'No updates yet.',
    types: ['Offer', 'Hours', 'New Stock', 'Booking', 'Holiday', 'General'],
  },
};

const GENERIC_COPY = {
  board_label: 'Announcements',
  heading: 'News & Updates',
  intro: 'Service updates, deadlines and announcements — published directly by our team.',
  search_placeholder: 'Search announcements…',
  empty: 'No announcements yet.',
  types: ['General', 'Update', 'Offer', 'Circular', 'Holiday'],
};

const EDU = ['school', 'coaching', 'university'];

export function noticeKey(category) {
  return String(category || 'school').trim().toLowerCase() || 'school';
}

/** Built-in notice wording for one vertical (generic fallback). */
export function noticeCopy(category) {
  const key = noticeKey(category);
  return { ...GENERIC_COPY, ...(COPY[key] || {}) };
}

export function noticeTypes(category) {
  return noticeCopy(category).types;
}

export function isEduNoticeCategory(category) {
  return EDU.includes(noticeKey(category));
}

/**
 * Sample notices for theme previews only — never for a live site with no rows.
 * `category` may be any vertical; unknown ones get the generic set.
 */
export function sampleNotices(category) {
  const key = noticeKey(category);
  return SAMPLE_NOTICES[key] || SAMPLE_NOTICES.generic;
}

/**
 * Merge, in order of precedence: per-client Theme Controls override → the
 * Super Admin catalog row → built-in defaults.
 */
export function resolveNoticeMeta({ category, catalogRow, controls } = {}) {
  const base = noticeCopy(category);
  const row = catalogRow || null;
  const rowCopy = row?.notice_copy || null;
  const clientRow = controls?.lists?.notice_types;
  const types = Array.isArray(clientRow) && clientRow.length
    ? clientRow.map(String)
    : Array.isArray(row?.notice_types) && row.notice_types.length
      ? row.notice_types.map(String)
      : base.types;
  return {
    ...base,
    ...(rowCopy && typeof rowCopy === 'object' ? pickWording(rowCopy) : {}),
    types,
  };
}

function pickWording(src) {
  const out = {};
  ['board_label', 'heading', 'intro', 'search_placeholder', 'empty'].forEach((k) => {
    const v = src[k];
    if (v && String(v).trim()) out[k] = String(v);
  });
  return out;
}
