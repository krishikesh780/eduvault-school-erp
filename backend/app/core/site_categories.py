"""Industry categories for SmartWeb (schools, coaching, universities, agencies…).

Single source of truth for:
- the category pickers in Super Admin (AI theme designer, client control)
- the categorized Design Portfolio on the public landing page
- the shipped starter themes (ready-made designs per category)

Each starter theme is a full `layout_spec` + demo `content` payload, so it renders
through `GenericThemeView` with zero React changes and can be previewed without a
real client (see `GET /public/theme-samples/{key}`).
"""

from __future__ import annotations

from typing import Any, Dict, List

from app.core.lead_theme_variants import (
    EXTRA_COACHING_VARIANTS,
    EXTRA_PATHOLOGY_VARIANTS,
    FACTORY_VARIANTS,
    FOOD_VARIANTS,
    LOCAL_SERVICE_VARIANTS,
    PG_VARIANTS,
    PROFESSIONAL_VARIANTS,
)
from app.core.theme_looks import apply_theme_look

# ---------------------------------------------------------------------------
# Category catalog (order drives the portfolio tabs)
# ---------------------------------------------------------------------------
CATEGORIES: List[Dict[str, str]] = [
    {
        "key": "school",
        "label": "Schools",
        "short": "K-12 School",
        "blurb": "CBSE, ICSE and IB campus websites with admissions, academics and circulars.",
    },
    {
        "key": "coaching",
        "label": "Coaching",
        "short": "Coaching / Test Prep",
        "blurb": "JEE, NEET, CUET and board-exam institutes built around results and batches.",
    },
    {
        "key": "university",
        "label": "Universities",
        "short": "University / College",
        "blurb": "Higher-education portals with programmes, placements and research.",
    },
    {
        "key": "digital_marketing",
        "label": "Digital Marketing",
        "short": "Digital Marketing Agency",
        "blurb": "Agency sites with services, case studies, process and lead capture.",
    },
    {
        "key": "real_estate",
        "label": "Real Estate",
        "short": "Real Estate",
        "blurb": "Property listings, project walkthroughs and site-visit enquiries.",
    },
    {
        "key": "pharmacy",
        "label": "Pharmacy",
        "short": "Pharmacy",
        "blurb": "Pharmacy stores and distributors with catalogue, delivery and compliance.",
    },
    {
        "key": "pathology",
        "label": "Pathology",
        "short": "Pathology Lab",
        "blurb": "Diagnostic labs with test menu, home collection and report delivery.",
    },
    {
        "key": "tax",
        "label": "Tax & Accounting",
        "short": "Tax & Accounting",
        "blurb": "Tax preparers, CPAs and bookkeepers with filings, pricing and secure intake.",
    },
    {
        "key": "it_consultancy",
        "label": "IT & Consultancy",
        "short": "IT / Consultancy",
        "blurb": "Software, cloud and management consultancies with services, case studies and discovery calls.",
    },
    {
        "key": "gym",
        "label": "Gym & Fitness",
        "short": "Gym / Fitness Studio",
        "blurb": "Gyms, personal trainers and studios with programmes, plans and trial bookings.",
    },
    {
        "key": "hospital",
        "label": "Hospital & Clinic",
        "short": "Hospital / Clinic",
        "blurb": "Hospitals, clinics and polyclinics with departments, doctors and appointments.",
    },
    {
        "key": "factory",
        "label": "MSME Factory",
        "short": "Factory / Manufacturer",
        "blurb": "Transformer, panel, mill, fabrication and auto-parts units with catalogues and bulk quotes.",
    },
    {
        "key": "local_service",
        "label": "Salon & Local Service",
        "short": "Salon / Local Service",
        "blurb": "Salons, boutiques, restaurants, car wash and appliance repair with rates and booking.",
    },
    {
        "key": "professional",
        "label": "Solo Professional",
        "short": "Trade / Professional",
        "blurb": "Construction, interiors, glass, CCTV, laptop and travel practices with packages and portfolios.",
    },
    {
        "key": "pg",
        "label": "PG & Hostel",
        "short": "PG / Hostel",
        "blurb": "Paying-guest homes and hostels with room types, rent, amenities and visit bookings.",
    },
    {
        "key": "food",
        "label": "Food, Tiffin & Catering",
        "short": "Food / Tiffin",
        "blurb": "Home tiffin kitchens and caterers with weekly menus, meal plans and delivery areas.",
    },
    {
        "key": "local",
        "label": "Local & Professional",
        "short": "Local Business",
        "blurb": "Law firms, photography, hotels and every other local business not covered by a named vertical.",
    },
]

CATEGORY_KEYS = tuple(c["key"] for c in CATEGORIES)

CATEGORY_BY_KEY: Dict[str, Dict[str, str]] = {c["key"]: c for c in CATEGORIES}

# Family grouping so an education client is not shown Real Estate and Pharmacy as
# if they were peers. The picker renders the detected family first, then collapses
# the rest — the catalogue itself still lists every industry.
CATEGORY_GROUP: Dict[str, str] = {
    # Education first: this product's home market, and the three verticals a
    # school/coaching client would actually switch between.
    "school": "Education",
    "coaching": "Education",
    "university": "Education",
    # Adjacent-care verticals share a family so a pharmacy is suggested a lab or
    # a clinic — never a digital marketing agency.
    "pharmacy": "Health & care",
    "pathology": "Health & care",
    "hospital": "Health & care",
    "digital_marketing": "Business & finance",
    "tax": "Business & finance",
    "it_consultancy": "Business & finance",
    "real_estate": "Business & finance",
    "gym": "Local & lifestyle",
    "local_service": "Local & lifestyle",
    "local": "Local & lifestyle",
    "factory": "Business & finance",
    "professional": "Business & finance",
    "pg": "Local & lifestyle",
    "food": "Local & lifestyle",
}
DEFAULT_CATEGORY_GROUP = "Business & services"


def category_group(key: str) -> str:
    return CATEGORY_GROUP.get((key or "").strip().lower(), DEFAULT_CATEGORY_GROUP)


def category_choices_grouped(db: Any = None, detected: str = "") -> List[Dict[str, Any]]:
    """Categories ordered detected → same family → rest, each tagged for the UI.

    Order is the only signal the picker needs: the client sees their own industry
    first without the server inventing a shortlist or hiding the catalogue.
    """
    det = (detected or "").strip().lower()
    det_group = category_group(det) if det else ""
    rows: List[Dict[str, Any]] = []
    for index, cat in enumerate(CATEGORIES):
        key = cat["key"]
        group = category_group(key)
        rows.append(
            {
                **cat,
                "group": group,
                "suggested": bool(det) and (key == det or group == det_group),
                "detected": key == det,
                "index": index,
            }
        )
    rows.sort(
        key=lambda r: (
            0 if r["detected"] else 1 if (det and r["group"] == det_group) else 2,
            r["index"],
        )
    )
    return rows


def category_label(key: str) -> str:
    return CATEGORY_BY_KEY.get((key or "").strip().lower(), CATEGORY_BY_KEY["school"])["label"]


# ---------------------------------------------------------------------------
# Starter theme blueprints: 4 designs per category
# ---------------------------------------------------------------------------
def _nav(*items: str) -> List[str]:
    return list(items)


# Per-category demo copy. `variants` only changes design + hero angle.
CATEGORY_COPY: Dict[str, Dict[str, Any]] = {
    "school": {
        "brand": "Greenwood International School",
        "tagline": "Where curiosity becomes character",
        "hero_title": "A campus built for curious, confident learners",
        "hero_subtitle": "CBSE and Cambridge pathways, STEM labs, sports academies and mentors who know every child by name.",
        "primary_cta": "Apply for Admission",
        "secondary_cta": "Book a Campus Tour",
        "nav": _nav("Home", "About", "Academics", "Gallery", "Admissions", "Contact"),
        "about_title": "Learning that feels personal",
        "about": "With 18 years of academic excellence, Greenwood blends strong board results with studios, labs and outdoor learning. Small class groups keep every child visible and supported.",
        "stats": [
            {"value": "98%", "label": "Board pass rate"},
            {"value": "1:18", "label": "Teacher–student ratio"},
            {"value": "42", "label": "Clubs & academies"},
        ],
        "programmes": [
            {"title": "Pre-Primary (Nursery – KG)", "description": "Play-based literacy, phonics and motor-skill studios.", "meta": "Age 3–6 · Day scholars"},
            {"title": "Primary (I – V)", "description": "Inquiry units, reading programme and daily activity slots.", "meta": "Age 6–11"},
            {"title": "Middle & Senior (VI – XII)", "description": "Science, Commerce and Humanities with competitive-exam coaching.", "meta": "CBSE · Cambridge IGCSE"},
            {"title": "Beyond the Classroom", "description": "Robotics, debate, swimming and inter-school sport.", "meta": "All grades"},
        ],
        "highlights": ["Smart classrooms", "STEM & robotics lab", "GPS-tracked transport", "Counsellor on campus"],
        "faqs": [
            {"question": "What is the admission process?", "answer": "Submit the online enquiry, visit the campus, and complete the interaction and document check."},
            {"question": "Do you provide transport?", "answer": "Yes, GPS-tracked buses cover all major city routes with trained attendants."},
            {"question": "Which boards do you offer?", "answer": "CBSE from Nursery to Class XII, plus Cambridge IGCSE at the middle-school level."},
        ],
        "contact": {"phone": "+91 90000 10001", "email": "admissions@greenwood.edu.in", "address": "Knowledge Park, Bengaluru, Karnataka"},
        "footer_note": "Admissions open for the 2026–27 session.",
        "sections_titles": {"programmes": "Academic Programmes", "gallery": "Campus Life", "faq": "Parent Questions"},
    },
    "coaching": {
        "brand": "Aakash Prime Academy",
        "tagline": "Selected minds. Proven results.",
        "hero_title": "Your rank begins with the right mentor",
        "hero_subtitle": "JEE, NEET and CUET coaching with small batches, daily practice and doubt sessions led by national-level faculty.",
        "primary_cta": "Book a Free Demo Class",
        "secondary_cta": "Download Batch Schedule",
        "nav": _nav("Home", "Results", "Courses", "Faculty", "Demo Class", "Contact"),
        "about_title": "Coaching that measures what matters",
        "about": "Our classroom model keeps batches to 24 students so every doubt is heard. Weekly tests, ranked analytics and parent reports make progress visible from day one.",
        "stats": [
            {"value": "2,140", "label": "Selections in 2025"},
            {"value": "24", "label": "Students per batch"},
            {"value": "11", "label": "Years of teaching"},
        ],
        "programmes": [
            {"title": "JEE Main + Advanced", "description": "Two-year and one-year classroom tracks with daily problem sets.", "meta": "Class XI–XII · 2 yrs"},
            {"title": "NEET Achiever", "description": "NCERT-first biology, physics and chemistry with weekly mock tests.", "meta": "Class XI–XII · 2 yrs"},
            {"title": "CUET & Board Booster", "description": "Domain-subject preparation with board-aligned revision.", "meta": "Class XII · 8 months"},
            {"title": "Foundation (VIII – X)", "description": "Concept building, Olympiad practice and study habits.", "meta": "Class VIII–X"},
        ],
        "highlights": ["Top 100 AIR mentors", "Daily doubt desk", "Ranked mock analytics", "Parent progress reports"],
        "faqs": [
            {"question": "Can I attend a demo class first?", "answer": "Yes, every batch starts with a free demo class and diagnostic test."},
            {"question": "Are online batches available?", "answer": "Hybrid batches stream live with recorded revision available for 6 months."},
            {"question": "Is there a scholarship test?", "answer": "Up to 60% fee waivers are offered through the monthly scholarship test."},
        ],
        "contact": {"phone": "+91 90000 20002", "email": "admissions@aakashprime.in", "address": "MG Road, Pune, Maharashtra"},
        "footer_note": "New batches begin every month.",
        "sections_titles": {"programmes": "Courses & Batches", "gallery": "Toppers & Campus", "faq": "Admission FAQs"},
    },
    "university": {
        "brand": "Northfield University",
        "tagline": "Research-led learning. Industry-ready graduates.",
        "hero_title": "Shape the next decade of your career",
        "hero_subtitle": "UGC-recognised degrees across engineering, management, health sciences and design with placement support from day one.",
        "primary_cta": "Apply for 2026 Intake",
        "secondary_cta": "Download Brochure",
        "nav": _nav("Home", "Programmes", "Placements", "Campus", "Research", "Contact"),
        "about_title": "A university connected to industry",
        "about": "Northfield runs 24 programmes with 180+ recruiting partners, funded research labs and international exchange semesters. Every course includes an industry internship.",
        "stats": [
            {"value": "92%", "label": "Placement rate"},
            {"value": "180+", "label": "Recruiting partners"},
            {"value": "24", "label": "Degree programmes"},
        ],
        "programmes": [
            {"title": "B.Tech — CSE / AI & ML", "description": "Industry-certified labs, capstones and a paid internship semester.", "meta": "4 years · Full time"},
            {"title": "MBA — Finance / Marketing", "description": "Case-based learning with live consulting projects.", "meta": "2 years · Full time"},
            {"title": "B.Sc — Nursing & Allied Health", "description": "Hospital rotations from the second year.", "meta": "3–4 years"},
            {"title": "B.Des — Communication Design", "description": "Studio-led programme with portfolio reviews.", "meta": "4 years"},
        ],
        "highlights": ["UGC recognised", "Global exchange", "24×7 library", "Dedicated placement cell"],
        "faqs": [
            {"question": "Which entrance exams are accepted?", "answer": "JEE Main, CUET, CAT and our own Northfield Aptitude Test."},
            {"question": "Are scholarships available?", "answer": "Merit and need-based waivers up to 100% tuition are offered each intake."},
            {"question": "Is hostel accommodation guaranteed?", "answer": "Hostel seats are allotted on a first-come basis with separate wings."},
        ],
        "contact": {"phone": "+91 90000 30003", "email": "admissions@northfield.ac.in", "address": "Sector 21, Hyderabad, Telangana"},
        "footer_note": "Applications close on 30 June 2026.",
        "sections_titles": {"programmes": "Programmes & Eligibility", "gallery": "Campus & Placements", "faq": "Admission FAQs"},
    },
    "digital_marketing": {
        "brand": "Pixelforge Digital",
        "tagline": "Performance marketing that compounds",
        "hero_title": "Turn attention into predictable revenue",
        "hero_subtitle": "SEO, paid media, content and marketing automation run by a senior-only team, reported against pipeline — not vanity metrics.",
        "primary_cta": "Get a Free Growth Audit",
        "secondary_cta": "View Case Studies",
        "nav": _nav("Home", "Services", "Work", "Process", "Pricing", "Contact"),
        "about_title": "A senior team, no juniors learning on your budget",
        "about": "Pixelforge has shipped 240+ growth programmes for D2C, SaaS and education brands. Every engagement starts with measurement, not mood boards.",
        "stats": [
            {"value": "3.4×", "label": "Average ROAS lift"},
            {"value": "240+", "label": "Campaigns shipped"},
            {"value": "68%", "label": "Clients on retainer"},
        ],
        "programmes": [
            {"title": "Performance Media", "description": "Google, Meta and LinkedIn campaigns built around CAC targets.", "meta": "Monthly retainer"},
            {"title": "SEO & Content Engines", "description": "Topical clusters, technical fixes and editorial production.", "meta": "3–6 month sprint"},
            {"title": "Marketing Automation", "description": "Lifecycle email, CRM flows and lead scoring.", "meta": "Setup + retain"},
            {"title": "Brand & Creative Studio", "description": "Ad creatives, landing pages and motion assets.", "meta": "Retainer"},
        ],
        "highlights": ["Senior-only pods", "Pipeline dashboards", "Weekly experiment cadence", "No lock-in contracts"],
        "faqs": [
            {"question": "How soon can we start?", "answer": "Onboarding takes 5 working days after the audit is approved."},
            {"question": "Do you work with small brands?", "answer": "We work with teams spending at least ₹1.5L per month on growth."},
            {"question": "Who owns the ad accounts?", "answer": "You do. We work inside your accounts and hand over every asset."},
        ],
        "contact": {"phone": "+91 90000 40004", "email": "growth@pixelforge.agency", "address": "Indiranagar, Bengaluru, Karnataka"},
        "footer_note": "Book a 30-minute growth audit.",
        "sections_titles": {"programmes": "What We Do", "gallery": "Selected Work", "faq": "Working With Us"},
    },
    "real_estate": {
        "brand": "Meridian Estates",
        "tagline": "Homes chosen with evidence, not pressure",
        "hero_title": "Find an address worth growing into",
        "hero_subtitle": "RERA-verified apartments, villas and plots with price benchmarks, legal checks and site visits arranged in 24 hours.",
        "primary_cta": "Schedule a Site Visit",
        "secondary_cta": "Browse Listings",
        "nav": _nav("Home", "Listings", "Projects", "Locations", "EMI", "Contact"),
        "about_title": "Advisory first, sales second",
        "about": "Meridian Estates reviews title deeds, approvals and resale trends before recommending a property. Our advisors are paid by you deciding well, not by closing fast.",
        "stats": [
            {"value": "1,850", "label": "Families settled"},
            {"value": "100%", "label": "RERA-verified inventory"},
            {"value": "24h", "label": "Site-visit scheduling"},
        ],
        "programmes": [
            {"title": "Ready-to-move Apartments", "description": "2, 3 and 4 BHK homes with verified occupancy.", "meta": "₹65L – ₹2.4Cr"},
            {"title": "Gated Villas", "description": "Clubhouse communities with private gardens.", "meta": "₹1.8Cr – ₹4Cr"},
            {"title": "Plots & Land", "description": "Approved layouts with clear titles.", "meta": "₹28L onwards"},
            {"title": "Investment Advisory", "description": "Rental yield and exit analysis for buyers.", "meta": "Consultation"},
        ],
        "highlights": ["RERA verified", "Legal title checks", "Loan partners", "Post-sale support"],
        "faqs": [
            {"question": "Can I visit before deciding?", "answer": "Yes — pick a slot and our advisor arranges the site visit with documents on hand."},
            {"question": "Do you help with home loans?", "answer": "We coordinate with eight lenders and compare sanctioned rates for you."},
            {"question": "Are prices negotiable?", "answer": "We benchmark against recent registrations in the same project and locality."},
        ],
        "contact": {"phone": "+91 90000 50005", "email": "hello@meridianestates.in", "address": "Golf Course Road, Gurugram, Haryana"},
        "footer_note": "Site visits available all seven days.",
        "sections_titles": {"programmes": "Featured Listings", "gallery": "Project Gallery", "faq": "Buyer Questions"},
    },
    "pharmacy": {
        "brand": "Carewell Pharmacy",
        "tagline": "Genuine medicines, delivered with care",
        "hero_title": "Your neighbourhood pharmacy, now at your door",
        "hero_subtitle": "Licensed pharmacists, genuine stock and same-day delivery for prescriptions, wellness essentials and chronic-care refills.",
        "primary_cta": "Order on WhatsApp",
        "secondary_cta": "Upload Prescription",
        "nav": _nav("Home", "Medicines", "Wellness", "Delivery", "Refill", "Contact"),
        "about_title": "Licensed, audited and local",
        "about": "Carewell operates retail counters and a temperature-controlled delivery fleet. Every order is verified by a registered pharmacist before dispatch.",
        "stats": [
            {"value": "12,000+", "label": "SKUs in stock"},
            {"value": "Same day", "label": "Local delivery"},
            {"value": "100%", "label": "Genuine sourcing"},
        ],
        "programmes": [
            {"title": "Prescription Medicines", "description": "Verified dispensing with dosage counselling.", "meta": "Rx required"},
            {"title": "Chronic Care Refills", "description": "Monthly refill reminders for diabetes and BP care.", "meta": "Auto-refill"},
            {"title": "Wellness & Nutrition", "description": "Supplements, baby care and personal hygiene.", "meta": "In store & online"},
            {"title": "Health Devices", "description": "BP monitors, glucose meters and nebulisers.", "meta": "With warranty"},
        ],
        "highlights": ["Registered pharmacists", "Batch-checked stock", "Cold-chain delivery", "GST invoices"],
        "faqs": [
            {"question": "Can I order without a prescription?", "answer": "OTC and wellness products yes; scheduled medicines need a valid prescription."},
            {"question": "How long does delivery take?", "answer": "Local orders placed before 6 PM are delivered the same day."},
            {"question": "Do you accept insurance?", "answer": "We issue GST invoices and receipts for reimbursement claims."},
        ],
        "contact": {"phone": "+91 90000 60006", "email": "care@carewellpharmacy.in", "address": "Civil Lines, Jaipur, Rajasthan"},
        "footer_note": "Licence No. RJ-PHR-2026-0184.",
        "sections_titles": {"programmes": "Our Services", "gallery": "Store & Team", "faq": "Ordering Help"},
    },
    "pathology": {
        "brand": "AccuLab Diagnostics",
        "tagline": "Reports you can act on, faster",
        "hero_title": "Accurate diagnostics with home collection",
        "hero_subtitle": "NABL-accredited pathology and radiology with same-day reports, digital delivery and expert pathologist review.",
        "primary_cta": "Book a Test",
        "secondary_cta": "Home Collection",
        "nav": _nav("Home", "Tests", "Packages", "Home Collection", "Reports", "Contact"),
        "about_title": "Precision at every step",
        "about": "AccuLab runs NABL-accredited labs with automated analysers and dual pathologist verification. Reports are released digitally with reference ranges explained.",
        "stats": [
            {"value": "NABL", "label": "Accredited lab"},
            {"value": "6 hrs", "label": "Average TAT"},
            {"value": "1.2L", "label": "Tests per month"},
        ],
        "programmes": [
            {"title": "Full Body Checkup", "description": "82 parameters covering blood, liver, kidney and thyroid.", "meta": "Fasting 10 hrs"},
            {"title": "Diabetes & Cardiac Panel", "description": "HbA1c, lipid profile and inflammation markers.", "meta": "Fasting 10 hrs"},
            {"title": "Women's Wellness", "description": "Hormone, vitamin and anaemia screening.", "meta": "Any day"},
            {"title": "Home Sample Collection", "description": "Trained phlebotomist at your doorstep.", "meta": "6 AM – 8 PM"},
        ],
        "highlights": ["NABL accredited", "Digital reports", "Trained phlebotomists", "Doctor-reviewed"],
        "faqs": [
            {"question": "Is fasting required?", "answer": "Most blood panels need 10–12 hours of fasting; water is allowed."},
            {"question": "When will I get my report?", "answer": "Routine tests are released within 6 hours on WhatsApp and email."},
            {"question": "Do you collect samples at home?", "answer": "Yes, home collection is available between 6 AM and 8 PM across the city."},
        ],
        "contact": {"phone": "+91 90000 70007", "email": "care@acculab.in", "address": "Vashi, Navi Mumbai, Maharashtra"},
        "footer_note": "Reports delivered on WhatsApp within 6 hours.",
        "sections_titles": {"programmes": "Tests & Packages", "gallery": "Our Lab", "faq": "Test Questions"},
    },
    "tax": {
        "brand": "LedgerLine Tax & Accounting",
        "tagline": "Taxes filed right, refunds on time",
        "hero_title": "Tax season handled by people who answer the phone",
        "hero_subtitle": "CPA-led US tax preparation and bookkeeping for individuals, freelancers and small businesses — plus ITR filing for Indian and NRI clients.",
        "primary_cta": "Book a Free Tax Review",
        "secondary_cta": "Upload Prior-Year Return",
        "nav": _nav("Home", "Services", "Individuals", "Business", "Pricing", "Contact"),
        "about_title": "A firm that answers the phone",
        "about": "LedgerLine is a licensed tax and accounting practice handling US federal and state filings as well as Indian income-tax returns. Every return is prepared by a credentialed accountant and reviewed by a CPA before it is e-filed.",
        "stats": [
            {"value": "2,400+", "label": "Returns filed"},
            {"value": "12 yrs", "label": "Practice experience"},
            {"value": "4.9/5", "label": "Client rating"},
        ],
        "programmes": [
            {"title": "Individual Tax Preparation", "description": "Form 1040 with schedules, credits and e-file for federal and state.", "meta": "Federal + state"},
            {"title": "Business & LLC Filings", "description": "1120, 1120-S and 1065 returns with quarterly estimates.", "meta": "S-corp & partnership"},
            {"title": "Bookkeeping & Payroll", "description": "Monthly reconciliation in QuickBooks or Xero, W-2 and 1099 filings.", "meta": "Monthly retainer"},
            {"title": "ITR & NRI Filing", "description": "ITR-1 to ITR-4, DTAA relief and NRI capital-gains reporting.", "meta": "India + US"},
        ],
        "highlights": ["CPA-reviewed returns", "IRS e-file provider", "Year-round support", "Audit representation"],
        "faqs": [
            {"question": "What documents do I need?", "answer": "Photo ID, last year's return, W-2s or 1099s and expense records. We send a secure checklist once your slot is booked."},
            {"question": "Can you work with clients in other states?", "answer": "Yes — we prepare federal returns and file state returns for all 50 states entirely online."},
            {"question": "Can you fix a notice or an old return?", "answer": "We handle IRS notices, amended returns and prior-year filings, including late-filing penalty relief."},
        ],
        "contact": {"phone": "+1 (302) 555-0142", "email": "hello@ledgerlinetax.com", "address": "Wilmington, Delaware, United States · Remote across the US & India"},
        "footer_note": "IRS e-file provider · Secure document portal · Free 20-minute consultation.",
        "sections_titles": {"programmes": "Services", "gallery": "Our Practice", "faq": "Tax Questions"},
    },
    "gym": {
        "brand": "IronCore Strength Club",
        "tagline": "Stronger every single session",
        "hero_title": "Train with a plan, not a guess",
        "hero_subtitle": "Strength coaching, bodybuilding splits and fat-loss programmes with certified trainers, a full free-weights floor and tracked progress.",
        "primary_cta": "Claim a Free Trial Session",
        "secondary_cta": "View Membership Plans",
        "nav": _nav("Home", "Programmes", "Trainers", "Membership", "Gallery", "Contact"),
        "about_title": "Coach-led, equipment-first",
        "about": "IronCore is a strength-first gym with capped class sizes and the equipment lifters actually need. Every new member starts with a movement screen and a 12-week plan built around their goal.",
        "stats": [
            {"value": "1,200+", "label": "Active members"},
            {"value": "28", "label": "Certified coaches"},
            {"value": "6 AM–11 PM", "label": "Open daily"},
        ],
        "programmes": [
            {"title": "Strength & Powerlifting", "description": "Squat, bench and deadlift progression with technique reviews.", "meta": "Small group"},
            {"title": "Bodybuilding & Hypertrophy", "description": "Push-pull-legs splits with volume tracking and nutrition support.", "meta": "8–12 weeks"},
            {"title": "Fat Loss & Conditioning", "description": "Metcon circuits, HIIT blocks and weekly body-composition scans.", "meta": "45 min"},
            {"title": "1:1 Personal Training", "description": "Dedicated coach, custom plan and form checks every session.", "meta": "Per session"},
        ],
        "highlights": ["Certified coaches", "Full free-weights floor", "InBody scans", "Showers & lockers"],
        "faqs": [
            {"question": "Can complete beginners join?", "answer": "Yes. Beginners start with a movement screen and a coach-led onboarding week before any heavy lifting."},
            {"question": "Is there a joining fee?", "answer": "No joining fee. Monthly, quarterly and annual plans are available, and you can pause once a year."},
            {"question": "Do you offer trial sessions?", "answer": "Your first session is free and includes a body-composition scan plus a plan walkthrough with a coach."},
        ],
        "contact": {"phone": "+91 90000 90009", "email": "train@ironcore.fit", "address": "Sector 29, Gurugram, Haryana"},
        "footer_note": "Open 6 AM – 11 PM, all seven days.",
        "sections_titles": {"programmes": "Programmes", "gallery": "Inside the Gym", "faq": "Membership Questions"},
    },
    "hospital": {
        "brand": "Aarogya Multispeciality Hospital",        "tagline": "Expert care, close to home",
        "hero_title": "Specialist doctors, 24×7 emergency, one campus",
        "hero_subtitle": "Cardiology, orthopaedics, paediatrics and diagnostics under one roof, with cashless insurance, digital reports and same-day appointments.",
        "primary_cta": "Book an Appointment",
        "secondary_cta": "Call Emergency",
        "nav": _nav("Home", "Departments", "Doctors", "Services", "Insurance", "Contact"),
        "about_title": "Clinical care with a human pace",
        "about": "Aarogya is a NABH-accredited multispeciality hospital with 120 beds, modular operation theatres and an in-house ICU. Consultants sit in one place with diagnostics, so patients get a plan the same day.",
        "stats": [
            {"value": "120", "label": "Beds & ICU"},
            {"value": "45+", "label": "Consultants"},
            {"value": "24×7", "label": "Emergency & ambulance"},
        ],
        "programmes": [
            {"title": "Cardiology & Cardiac Care", "description": "ECG, echo, angiography and post-surgical follow-up.", "meta": "OPD + Cath lab"},
            {"title": "Orthopaedics & Joint Replacement", "description": "Knee and hip replacement, sports injury and physiotherapy.", "meta": "Modular OT"},
            {"title": "Paediatrics & Neonatal", "description": "Vaccination, growth monitoring and level-II NICU.", "meta": "0–16 yrs"},
            {"title": "Health Checkup Packages", "description": "Preventive panels with same-day digital reports.", "meta": "Fasting 10 hrs"},
        ],
        "highlights": ["NABH accredited", "Cashless insurance", "24×7 emergency", "Digital reports"],
        "faqs": [
            {"question": "Do you accept insurance?", "answer": "Yes — we are empanelled for cashless treatment with major TPAs and insurers. Carry your policy card and ID."},
            {"question": "How do I book an appointment?", "answer": "Use the booking form or call the reception; OPD slots open from 8 AM to 9 PM, seven days a week."},
            {"question": "Is emergency care available at night?", "answer": "Our emergency department, ICU and ambulance service operate 24×7 with an on-call specialist team."},
        ],
        "contact": {"phone": "+91 90000 80008", "email": "care@aarogyahospital.in", "address": "Sector 44, Noida, Uttar Pradesh"},
        "footer_note": "NABH accredited · 24×7 emergency: +91 90000 80008",
        "sections_titles": {"programmes": "Departments & Services", "gallery": "Our Hospital", "faq": "Patient Questions"},
    },
    "local": {
        "brand": "Mangal Bazaar & Co.",
        "tagline": "The neighbourhood business you can rely on",
        "hero_title": "Local expertise, done properly the first time",
        "hero_subtitle": "A family-run business serving the neighbourhood for over a decade, with upfront pricing, trained staff and a promise to fix anything that falls short.",
        "primary_cta": "Book a Visit",
        "secondary_cta": "Call Us Now",
        "nav": _nav("Home", "About", "Services", "Gallery", "Reviews", "Contact"),
        "about_title": "Built on repeat customers, not one-time sales",
        "about": "We have served our locality for over a decade, and most of our work comes from people who were referred by a neighbour. Every job is quoted before it starts, every member of the team is trained in-house, and the person who takes your booking is the one who stays answerable for it.",
        "stats": [
            {"value": "12", "label": "Years in business"},
            {"value": "4,000+", "label": "Happy customers"},
            {"value": "4.8/5", "label": "Average rating"},
        ],
        "programmes": [
            {"title": "Walk-in Service", "description": "Visit the shop during working hours; most requests are handled the same day.", "meta": "Mon – Sat"},
            {"title": "Home Visit", "description": "Our team reaches your address at the slot you pick, with the materials included.", "meta": "By appointment"},
            {"title": "Custom Package", "description": "Tell us the scope and budget — you get a written quote before any work begins.", "meta": "On request"},
            {"title": "After-sales Support", "description": "Anything we supply or fix is covered by a service guarantee and a phone line.", "meta": "Included"},
        ],
        "highlights": ["Upfront pricing", "Trained in-house team", "Same-day slots", "Service guarantee"],
        "faqs": [
            {"question": "Do I need an appointment?", "answer": "Walk-ins are welcome during business hours. For a home visit or a larger job, message us and we will confirm a slot."},
            {"question": "How is pricing decided?", "answer": "You get a written quote before any work starts, based on the scope you describe. There are no hidden charges later."},
            {"question": "Which areas do you cover?", "answer": "We cover the surrounding neighbourhood and nearby localities. Share your area on call and we will confirm the same day."},
        ],
        "contact": {"phone": "+91 90000 12012", "email": "hello@mangalbazaar.in", "address": "Main Market Road, Indore, Madhya Pradesh"},
        "footer_note": "Walk in or book a home visit · Same-day slots available.",
        "sections_titles": {"programmes": "What We Offer", "gallery": "Our Work", "faq": "Common Questions"},
    },
    "factory": {
        "brand": "Shree Balaji Transformers & Industrial Works",
        "tagline": "Product catalogue and bulk buyer quotes",
        "hero_title": "MSME manufacturing with a catalogue buyers can quote from",
        "hero_subtitle": "Transformers, panels, sheet-metal and machined parts for OEMs and traders. Share quantity, drawing and delivery city — the sales desk sends a bulk quote.",
        "primary_cta": "Request Bulk Quote",
        "secondary_cta": "WhatsApp Sales",
        "nav": _nav("Home", "Capabilities", "Catalogue", "Gallery", "Quote", "Contact"),
        "about_title": "Factory capabilities and certifications",
        "about": "The unit runs winding, CNC, laser cutting and powder coating under one roof. Incoming material is checked against the drawing, and every dispatch lot carries an inspection sheet.",
        "stats": [
            {"value": "ISO 9001", "label": "Quality system"},
            {"value": "40+", "label": "OEM buyers"},
            {"value": "12 days", "label": "Typical first lot"},
        ],
        "programmes": [
            {"title": "Distribution Transformers", "description": "Oil-cooled units built to the buyer drawing and routine-tested before dispatch.", "meta": "Quote on rating", "category": "Catalogue"},
            {"title": "LT Panels", "description": "MCC, APFC and distribution panels wired and tested in-house.", "meta": "Bulk lots", "category": "Catalogue"},
            {"title": "CNC & Fabrication", "description": "Turned parts, laser-cut sheet and welded frames to drawing.", "meta": "MOQ on request", "category": "Catalogue"},
            {"title": "Custom Job Work", "description": "First-article approval before the production lot starts.", "meta": "Quote on drawing", "category": "Catalogue"},
        ],
        "highlights": ["ISO 9001 certified", "In-house inspection", "Bulk MOQ pricing", "Dispatch across India"],
        "faqs": [
            {"question": "How do I get a bulk quote?", "answer": "Send the product, quantity, drawing if you have one, and delivery city. Sales replies with price and lead time."},
            {"question": "Can I visit the factory?", "answer": "Yes. Call or WhatsApp to fix a visit. The address is on the contact section."},
            {"question": "Do you share certifications?", "answer": "ISO 9001 and routine test certificates are shared with the quotation for qualified buyers."},
        ],
        "contact": {"phone": "+91 90000 16016", "email": "sales@shreebalajiworks.in", "address": "MIDC Bhosari, Pune, Maharashtra"},
        "footer_note": "Bulk quotes · Factory visits by appointment · Call or WhatsApp sales.",
        "sections_titles": {"programmes": "Product Catalogue", "gallery": "Factory Floor", "faq": "Buyer Questions"},
    },
    "local_service": {
        "brand": "Roopkala Beauty Salon & Studio",
        "tagline": "Service menu, rates and appointment slots",
        "hero_title": "Hair, skin and occasion styling with a clear rate card",
        "hero_subtitle": "Walk in for a consult or book a date and time slot. Prices are listed before you sit down, and the desk confirms on WhatsApp or a call.",
        "primary_cta": "Book Appointment",
        "secondary_cta": "WhatsApp the Studio",
        "nav": _nav("Home", "Services", "Rates", "Gallery", "Reviews", "Book", "Contact"),
        "about_title": "A neighbourhood studio with published prices",
        "about": "Stylists work from a written rate card for cuts, colour, bridal makeup and boutique draping. You pick a slot, and the same artist stays with you for the service.",
        "stats": [
            {"value": "4.8", "label": "Client rating"},
            {"value": "45 min", "label": "Average cut"},
            {"value": "Same day", "label": "Slot confirmation"},
        ],
        "programmes": [
            {"title": "Haircut & Blow Dry", "description": "Consultation, cut and finish for everyday wear.", "meta": "From ₹499", "category": "Hair"},
            {"title": "Global Colour", "description": "Ammonia-free colour with a strand test before the appointment.", "meta": "From ₹2,499", "category": "Hair"},
            {"title": "Party Makeup", "description": "Skin prep, makeup and hair setting for the evening.", "meta": "From ₹3,499", "category": "Beauty"},
            {"title": "Bridal Package", "description": "Trial, wedding-day makeup, hair and draping.", "meta": "From ₹14,999", "category": "Bridal"},
        ],
        "highlights": ["Published rate card", "Date and time slots", "Bridal trials", "WhatsApp confirmation"],
        "faqs": [
            {"question": "How do I book?", "answer": "Choose a preferred date and time slot on the booking form. We confirm the artist on WhatsApp or a call."},
            {"question": "Are the rates final?", "answer": "The rate card lists starting prices. Hair length or a custom bridal look is confirmed before the service starts."},
            {"question": "Can I see previous work?", "answer": "The gallery shows recent cuts, colour and bridal looks from the studio."},
        ],
        "contact": {"phone": "+91 90000 17017", "email": "hello@roopkalasalon.in", "address": "Market Road, Lucknow, Uttar Pradesh"},
        "footer_note": "Book a slot · Rate card on this page · Call or WhatsApp the studio.",
        "sections_titles": {"programmes": "Service Menu & Rate Card", "gallery": "Look Gallery", "faq": "Booking Questions"},
    },
    "professional": {
        "brand": "Prime Construction & Glass Works",
        "tagline": "Services, packages and a direct consultation",
        "hero_title": "Site work and glass packages you can compare",
        "hero_subtitle": "Construction coordination, interiors, aluminium and glass, CCTV and laptop supply — each with a starting package and a free consultation.",
        "primary_cta": "Free Consultation",
        "secondary_cta": "Call or WhatsApp",
        "nav": _nav("Home", "Services", "Packages", "Projects", "Consult", "Contact"),
        "about_title": "One desk for advice, quotes and delivery",
        "about": "The practice handles residential and shop-front projects, glass and aluminium, and CCTV fit-outs. Every engagement starts with a free consultation, a written package and a named person who answers the phone.",
        "stats": [
            {"value": "180+", "label": "Sites handed over"},
            {"value": "24 hrs", "label": "Consult callback"},
            {"value": "Written", "label": "Package quotes"},
        ],
        "programmes": [
            {"title": "Site Visit & Estimate", "description": "Measurement and a written estimate for renovation or new work.", "meta": "Free first visit", "category": "Projects"},
            {"title": "Shop-front & Glass Work", "description": "Toughened glass, partitions and aluminium frames for retail.", "meta": "Quote on measure", "category": "Glass"},
            {"title": "CCTV & Network Fit-out", "description": "Camera layout, installation and a handover checklist.", "meta": "From ₹8,999", "category": "Electronics"},
            {"title": "Turnkey Coordination", "description": "Vendor follow-up, material tracking and handover photos.", "meta": "Project fee", "category": "Projects"},
        ],
        "highlights": ["Free consultation", "Package pricing", "Project photos", "Direct call and WhatsApp"],
        "faqs": [
            {"question": "Is the first consultation free?", "answer": "Yes. Share the service you need on the consultation form. We call back with the matching package."},
            {"question": "Do you handle both site work and glass?", "answer": "Yes. Choose the package that matches the job. Unrelated work is quoted separately."},
            {"question": "Can I see past projects?", "answer": "The portfolio section shows recent shop fronts, glass work and site handovers."},
        ],
        "contact": {"phone": "+91 90000 18018", "email": "hello@primeglassworks.in", "address": "Station Road, Ahmedabad, Gujarat"},
        "footer_note": "Free consultation · Written packages · Call or WhatsApp the desk.",
        "sections_titles": {"programmes": "Services & Packages", "gallery": "Projects & Portfolio", "faq": "Consultation Questions"},
    },
    "it_consultancy": {
        "brand": "Northstar Technology Consulting",
        "tagline": "Systems that scale, advice you can ship",
        "hero_title": "Software and cloud delivery without the guesswork",
        "hero_subtitle": "Custom applications, cloud migration and fractional CTO advisory for growing businesses — fixed scopes, senior engineers and weekly demos.",
        "primary_cta": "Book a Discovery Call",
        "secondary_cta": "See Case Studies",
        "nav": _nav("Home", "Services", "Work", "Process", "Pricing", "Contact"),
        "about_title": "Senior engineers, written scope, weekly demos",
        "about": "Northstar builds web platforms, data pipelines and cloud infrastructure for teams of 10 to 500. Every engagement starts with a written scope and a two-week discovery, then ships in weekly increments you can actually review.",
        "stats": [
            {"value": "140+", "label": "Products shipped"},
            {"value": "9 yrs", "label": "Average team experience"},
            {"value": "6 wks", "label": "Average time to launch"},
        ],
        "programmes": [
            {"title": "Custom Software & Web Apps", "description": "React, Node and Python products built around your workflow, with tests and CI from day one.", "meta": "Sprint-based"},
            {"title": "Cloud & DevOps Migration", "description": "AWS or GCP migration, infrastructure as code, observability and cost reduction.", "meta": "4–8 weeks"},
            {"title": "Data & AI Engineering", "description": "Pipelines, warehouses and applied AI features shipped to production, not slide decks.", "meta": "Retainer"},
            {"title": "Fractional CTO & Advisory", "description": "Architecture reviews, hiring support and roadmap ownership for founders.", "meta": "Monthly"},
        ],
        "highlights": ["Fixed-scope proposals", "Senior-only engineers", "Weekly demos", "Full handover documentation"],
        "faqs": [
            {"question": "How does an engagement start?", "answer": "A 30-minute discovery call, then a written scope with milestones, team and price. Nothing is billed before you approve it."},
            {"question": "Do you take over an existing codebase?", "answer": "Yes. We begin with a two-week audit covering architecture, security and delivery risk, then agree a stabilisation plan."},
            {"question": "Who owns the code and cloud accounts?", "answer": "You do. Repositories, cloud accounts and documentation are transferred to your organisation at handover."},
        ],
        "contact": {"phone": "+91 90000 13013", "email": "hello@northstarconsulting.io", "address": "HSR Layout, Bengaluru, Karnataka · Remote across India & US"},
        "footer_note": "Discovery call · Written scope · Weekly demos.",
        "sections_titles": {"programmes": "Services", "gallery": "Selected Work", "faq": "Working With Us"},
    },
    "pg": {
        "brand": "Saket Girls PG, New Delhi",
        "tagline": "Girls PG rooms near Saket metro",
        "hero_title": "Furnished girls PG in Saket with meals, Wi-Fi and a warden",
        "hero_subtitle": "Single, double and triple sharing for students and working women. Rent starts at ₹9,500. Book a visit, see the room, and move in the same week.",
        "primary_cta": "Book a Room Visit",
        "secondary_cta": "WhatsApp the Warden",
        "nav": _nav("Home", "Rooms", "About", "Gallery", "Reviews", "Visit", "Contact"),
        "about_title": "A supervised girls PG two lanes from Saket metro",
        "about": "Saket Girls PG keeps the floors women-only, serves home-style breakfast and dinner, and locks the gate at 10 PM. Parents can visit on Sunday. Electricity, Wi-Fi and laundry sit inside the monthly rent.",
        "stats": [
            {"value": "₹9,500", "label": "Rent from"},
            {"value": "28", "label": "Beds"},
            {"value": "10 PM", "label": "Gate lock"},
        ],
        "programmes": [
            {"title": "Single sharing", "description": "Attached washroom, study table and a cupboard with a lock.", "meta": "₹16,500 / month", "category": "Rooms"},
            {"title": "Double sharing", "description": "Two beds, shared wardrobe and a window facing the lane.", "meta": "₹12,000 / month", "category": "Rooms"},
            {"title": "Triple sharing", "description": "Three beds for students who want the lowest monthly rent.", "meta": "₹9,500 / month", "category": "Rooms"},
            {"title": "Home meals", "description": "Breakfast and dinner cooked in the PG kitchen, six days a week.", "meta": "Included", "category": "Amenities"},
            {"title": "Wi-Fi and laundry", "description": "Campus Wi-Fi and a washing machine on each floor.", "meta": "Included", "category": "Amenities"},
            {"title": "Warden and CCTV", "description": "Resident warden, visitor register and cameras at the gate and stairs.", "meta": "On site", "category": "Amenities"},
        ],
        "highlights": ["Meals included", "Women-only floors", "Sunday parent visits", "Walk to Saket metro"],
        "faqs": [
            {"question": "Who can stay here?", "answer": "Students and working women. Male visitors are received only in the ground-floor sitting room."},
            {"question": "What is included in the rent?", "answer": "Bed, meals, Wi-Fi, laundry and electricity up to the monthly unit cap. AC rooms add a fixed summer charge."},
            {"question": "Can parents visit?", "answer": "Parents may visit on Sunday between 11 AM and 5 PM. Other visits are logged at the gate with the warden."},
            {"question": "What are the house rules?", "answer": "The gate locks at 10 PM. Overnight guests are not allowed. Cooking in rooms is not permitted because meals are served in the dining hall."},
            {"question": "How do I book a visit?", "answer": "Share the room type and a visit date on the form, or WhatsApp the warden. A bed is held only after the token amount."},
        ],
        "contact": {"phone": "+91 90000 17017", "email": "warden@saketgirlspg.in", "address": "Paryavaran Complex, near Saket metro, New Delhi"},
        "footer_note": "Room visits by appointment · Gate locks at 10 PM · Call or WhatsApp the warden.",
        "sections_titles": {"programmes": "Rooms and Amenities", "gallery": "Rooms and Common Areas", "faq": "Stay Questions"},
        "hero_badge": "Rent from ₹9,500",
        "hero_tag": "Girls · Saket",
    },
    "food": {
        "brand": "Annapurna Home Tiffin, Noida",
        "tagline": "Pure veg lunch and dinner delivered to offices and homes",
        "hero_title": "Home-style veg tiffin cooked fresh for Noida sectors",
        "hero_subtitle": "Weekly lunch and dinner menus, monthly meal plans, and office catering. Tell us your sector and start date — the kitchen confirms the first dabba the same day.",
        "primary_cta": "Start a Meal Plan",
        "secondary_cta": "WhatsApp the Kitchen",
        "nav": _nav("Home", "Menu", "Plans", "Gallery", "Reviews", "Order", "Contact"),
        "about_title": "A Sector 62 kitchen that packs lunch before 11 AM",
        "about": "Annapurna cooks pure veg meals in a home kitchen, packs steel-style dabbas, and delivers to Sector 62, 63, 18 and nearby offices. The weekly menu is posted on Sunday. Jain and less-oil meals are marked on the order.",
        "stats": [
            {"value": "Pure veg", "label": "Kitchen"},
            {"value": "₹90", "label": "Lunch from"},
            {"value": "11:30 AM", "label": "Lunch drop"},
        ],
        "programmes": [
            {"title": "Monday lunch and dinner", "description": "Dal, seasonal sabzi, roti, rice and salad at lunch. Khichdi or paneer with roti at dinner.", "meta": "₹90 lunch", "category": "Monday"},
            {"title": "Tuesday lunch and dinner", "description": "Rajma chawal lunch. Mixed veg, roti and curd at dinner.", "meta": "₹90 lunch", "category": "Tuesday"},
            {"title": "Wednesday lunch and dinner", "description": "Chole with rice. Lauki kofta and roti for dinner.", "meta": "₹90 lunch", "category": "Wednesday"},
            {"title": "Thursday lunch and dinner", "description": "Kadhi chawal. Aloo gobhi, roti and dal for dinner.", "meta": "₹90 lunch", "category": "Thursday"},
            {"title": "Friday lunch and dinner", "description": "Veg pulao and raita. Paneer bhurji with roti at dinner.", "meta": "₹95 lunch", "category": "Friday"},
            {"title": "Saturday lunch and dinner", "description": "Poori bhaji lunch. Light dal, roti and sabzi at dinner.", "meta": "₹95 lunch", "category": "Saturday"},
            {"title": "Weekday lunch plan", "description": "Monday to Friday lunch delivered to your office desk.", "meta": "₹1,900 / month", "category": "Meal plans"},
            {"title": "Lunch and dinner plan", "description": "Two meals a day for homes and PG residents in the delivery belt.", "meta": "₹3,400 / month", "category": "Meal plans"},
            {"title": "Office catering tray", "description": "Party trays for 10 to 40 people, ordered a day ahead.", "meta": "Quote on menu", "category": "Meal plans"},
        ],
        "highlights": ["Pure veg kitchen", "Sunday menu post", "Sector delivery", "Jain meals on request"],
        "faqs": [
            {"question": "Which areas do you deliver?", "answer": "Sector 62, 63, 18, 15 and nearby office parks in Noida. Share your pin on the form and the kitchen confirms the slot."},
            {"question": "When is lunch delivered?", "answer": "Office lunch leaves the kitchen by 11:30 AM. Dinner drops between 7:30 PM and 8:30 PM."},
            {"question": "Is the kitchen pure veg?", "answer": "Yes. The kitchen is pure veg. Jain meals skip onion and garlic when you mark that on the order."},
            {"question": "Can I pause a meal plan?", "answer": "Pause with a WhatsApp message before 8 PM the previous day. Unused days are added to the next month."},
            {"question": "Do you take party orders?", "answer": "Office trays need one day's notice. Share headcount, veg preference and delivery time."},
        ],
        "contact": {"phone": "+91 90000 18018", "email": "kitchen@annapurnatiffin.in", "address": "Sector 62, Noida, Uttar Pradesh"},
        "footer_note": "Lunch by 11:30 AM · Dinner 7:30–8:30 PM · Pause on WhatsApp before 8 PM.",
        "sections_titles": {"programmes": "Weekly Menu and Meal Plans", "gallery": "Kitchen and Dabbas", "faq": "Order Questions"},
        "hero_badge": "Pure Veg",
        "hero_tag": "Lunch from ₹90",
    },
}

ADMISSION_CTA = {
    "school": "Admissions open for 2026–27",
    "coaching": "Book a free demo class",
    "university": "Apply for the 2026 intake",
    "digital_marketing": "Get a free growth audit",
    "real_estate": "Schedule a site visit",
    "pharmacy": "Upload your prescription",
    "pathology": "Book a test or home collection",
    "tax": "Book a free tax review",
    "it_consultancy": "Book a discovery call",
    "gym": "Claim a free trial session",
    "hospital": "Book an appointment",
    "factory": "Request a bulk quote",
    "local_service": "Book a slot or call us",
    "professional": "Book a free consultation",
    "pg": "Book a room visit",
    "food": "Start a meal plan",
    "local": "Book a visit or call us",
}

for _key, _copy in CATEGORY_COPY.items():
    _copy["sections_titles"].setdefault("contact", "Get in touch")
    _copy["sections_titles"].setdefault("admissions", ADMISSION_CTA[_key])

# ---------------------------------------------------------------------------
# About → Leader / leadership message + team, and customer review copy.
# Every category ships a leader profile and a review section so no theme is
# ever missing them; clients can override every field from their dashboard.
# ---------------------------------------------------------------------------
LEADER_COPY: Dict[str, Dict[str, str]] = {
    "school": {
        "name": "Dr. Ananya Rao",
        "designation": "Principal",
        "experience": "22 years in K-12 education",
        "message": "Every child who walks through our gate deserves to be seen, challenged and believed in. We build strong results without sacrificing curiosity or kindness.",
    },
    "coaching": {
        "name": "Prof. Rajeev Menon",
        "designation": "Founder & Academic Director",
        "experience": "18 years coaching JEE & NEET",
        "message": "Ranks are built in the quiet hours of daily practice. Our job is to make every one of those hours count with mentors who stay answerable for outcomes.",
    },
    "university": {
        "name": "Prof. Meera Krishnan",
        "designation": "Vice-Chancellor",
        "experience": "25 years in higher education & research",
        "message": "A degree should outlast the syllabus. We teach students to ask better questions, work across disciplines and graduate ready for an industry that is still being built.",
    },
    "digital_marketing": {
        "name": "Ishaan Kapoor",
        "designation": "Founder & Growth Lead",
        "experience": "11 years in performance marketing",
        "message": "We don't sell impressions. We take responsibility for the pipeline — every campaign is judged on qualified leads and revenue, not vanity dashboards.",
    },
    "real_estate": {
        "name": "Vikram Sethi",
        "designation": "Managing Partner",
        "experience": "16 years in property advisory",
        "message": "A home is the largest decision most families make. We start with title checks and honest price comparisons before we ever talk about booking.",
    },
    "pharmacy": {
        "name": "Dr. Nisha Verma",
        "designation": "Chief Pharmacist",
        "experience": "14 years in retail pharmacy",
        "message": "Genuine medicine and clear dosage advice are not premium services — they are the minimum standard we hold every single order to.",
    },
    "pathology": {
        "name": "Dr. Arjun Nair",
        "designation": "Lab Director",
        "experience": "17 years in diagnostic pathology",
        "message": "Behind every report is a person waiting for an answer. That is why every sample runs through automated analysers and a second pathologist review.",
    },
    "tax": {
        "name": "Sarah Whitfield, CPA",
        "designation": "Managing Partner",
        "experience": "15 years in tax & accounting",
        "message": "Tax filing is a relationship, not a transaction. We answer the phone in July, not just in April, and every return is reviewed by a credentialed CPA.",
    },
    "it_consultancy": {
        "name": "Arun Prakash",
        "designation": "Managing Partner",
        "experience": "18 years in software delivery & cloud",
        "message": "Most technology projects fail on scope, not on talent. We write the scope down, ship something you can click every week, and hand over the keys at the end.",
    },
    "gym": {
        "name": "Karan Malhotra",
        "designation": "Head Coach",
        "experience": "12 years in strength & conditioning",
        "message": "No crash programmes, no guesswork. Every member starts with a movement screen and a plan we adjust as they get stronger — technique always comes before load.",
    },
    "hospital": {
        "name": "Dr. Ritu Sharma",
        "designation": "Medical Director",
        "experience": "20 years in clinical practice",
        "message": "Emergency care should never wait for paperwork. Our consultants, diagnostics and ICU sit on one campus so patients get clarity and a treatment plan the same day.",
    },
    "factory": {
        "name": "Balaji Sharma",
        "designation": "Works Director",
        "experience": "18 years in transformer and panel manufacturing",
        "message": "Buyers should see the process, the tolerance we hold and the test certificate before a trial order. Send the drawing and monthly quantity, and we will quote the lot.",
    },
    "local_service": {
        "name": "Roopkala Verma",
        "designation": "Founder & Lead Stylist",
        "experience": "12 years in salon and bridal styling",
        "message": "A good visit starts with the price and the time. Book the slot that suits you, and the same artist or technician stays with the job until it is done.",
    },
    "pg": {
        "name": "Kavita Mehra",
        "designation": "Resident Warden",
        "experience": "11 years running girls' PGs in South Delhi",
        "message": "Parents should see the room, the kitchen and the gate timing before a token is paid. Call me for a visit, and I will walk you through the floor that matches the stay.",
    },
    "food": {
        "name": "Meena Joshi",
        "designation": "Head Cook",
        "experience": "14 years cooking home tiffin in Noida",
        "message": "A tiffin should taste like the meal you would pack at home. We post the week on Sunday, cook the same morning, and pause a dabba when you tell us the night before.",
    },
    "professional": {
        "name": "Arvind Mehta",
        "designation": "Principal Contractor",
        "experience": "15 years in construction and glass works",
        "message": "Clients should know the package, the timeline and who will call them back. The first consultation is free, and the quote stays written.",
    },
    "local": {
        "name": "Sunil Deshpande",
        "designation": "Founder",
        "experience": "12 years running the business",
        "message": "We are not trying to be the biggest business in the city — just the one your neighbour recommends. That means honest quotes, work we would accept in our own home, and a phone that stays reachable after the job is done.",
    },
}

REVIEW_COPY: Dict[str, List[Dict[str, Any]]] = {
    "school": [
        {"name": "Priya Sharma", "role": "Parent · Class VII", "rating": 5, "quote": "Teachers actually know my daughter's strengths and share them with us every term, not just her marks."},
        {"name": "Amit Deshpande", "role": "Parent · Class III", "rating": 5, "quote": "The admission process was transparent from the first enquiry to the campus tour. Fee receipts land instantly."},
        {"name": "Neha Gupta", "role": "Alumna · Batch 2019", "rating": 5, "quote": "The labs and debate club gave me confidence I still use in college. It never felt like a factory of grades."},
    ],
    "coaching": [
        {"name": "Rohit Agarwal", "role": "JEE 2025 · AIR 412", "rating": 5, "quote": "The daily doubt desk is the reason I cracked it. Faculty stayed after 9 PM for weeks before mains."},
        {"name": "Sneha Patil", "role": "NEET 2025 · 689/720", "rating": 5, "quote": "Small batches meant my mentor noticed when I slipped. Ranked mocks made the real exam feel routine."},
        {"name": "Manish Verma", "role": "Parent · Class XII", "rating": 4, "quote": "Weekly parent reports told us exactly where our son was, without us having to chase anyone."},
    ],
    "university": [
        {"name": "Aditya Menon", "role": "B.Tech CSE · 2025", "rating": 5, "quote": "The capstone project with a live company became my first job offer. All the theory finally had a place to land."},
        {"name": "Fatima Khan", "role": "MBA · Alumna", "rating": 5, "quote": "Consulting projects and the placement cell were genuinely well run, not just names on a brochure."},
        {"name": "Joseph Thomas", "role": "B.Sc Nursing · 2024", "rating": 4, "quote": "Hospital rotations started early, which meant I graduated already comfortable with patients."},
    ],
    "digital_marketing": [
        {"name": "Ananya Iyer", "role": "Founder · D2C Skincare", "rating": 5, "quote": "Our CAC dropped 41% in one quarter. They report on pipeline, not impressions, and it shows."},
        {"name": "Rahul Bansal", "role": "Growth Head · SaaS", "rating": 5, "quote": "Senior-only pods are real here. Every strategist in the room had shipped campaigns themselves."},
        {"name": "Meenal Shah", "role": "CMO · Education Brand", "rating": 4, "quote": "They handed back every ad account and asset at the end. Being accountable for deliverables is rare."},
    ],
    "real_estate": [
        {"name": "Arvind & Sonakshi Rao", "role": "Bought a 3BHK", "rating": 5, "quote": "They flagged two properties with title problems before we could get attached. That honesty earned our purchase."},
        {"name": "Harpreet Singh", "role": "Investor", "rating": 5, "quote": "Rental-yield and exit analysis for each shortlisted project made the decision feel mathematical, not emotional."},
        {"name": "Latha Menon", "role": "First-time Buyer", "rating": 4, "quote": "Site visits were arranged in 24 hours with documents ready. No pressure, no chasing brokers."},
    ],
    "pharmacy": [
        {"name": "Suman Joshi", "role": "Monthly refill customer", "rating": 5, "quote": "Refill reminders arrive before my medicines run out, and the delivery is temperature-controlled. Reliable."},
        {"name": "Dr. Ravi Kulkarni", "role": "Prescriber", "rating": 5, "quote": "I trust them to flag dosage questions instead of just dispensing. Pharmacist verification is not a formality here."},
        {"name": "Anjali Bose", "role": "Family customer", "rating": 4, "quote": "Genuine stock and clean GST invoices. I never have to wonder whether a substitute is legitimate."},
    ],
    "pathology": [
        {"name": "Kavita Reddy", "role": "Home collection patient", "rating": 5, "quote": "The phlebotomist arrived on time, and the report reached WhatsApp in under six hours with ranges explained."},
        {"name": "Dr. Suresh Pillai", "role": "Referring physician", "rating": 5, "quote": "Reports are consistent and turnaround is dependable. I don't have to second-guess the numbers before acting."},
        {"name": "Mohan Das", "role": "Full body checkup", "rating": 4, "quote": "Everything was explained before the test, and the digital report was easy to share with my doctor."},
    ],
    "tax": [
        {"name": "Rebecca Allen", "role": "Individual filer · Delaware", "rating": 5, "quote": "The CPA caught a prior-year carryover I had missed, and my refund came weeks earlier than usual."},
        {"name": "Daniel Osei", "role": "Founder · LLC", "rating": 5, "quote": "Quarterly estimates and bookkeeping are handled together, so year-end stopped being a scramble."},
        {"name": "Priya Nambiar", "role": "NRI client", "rating": 4, "quote": "They managed DTAA relief on my NRI capital gains without me having to explain it twice."},
    ],
    "it_consultancy": [
        {"name": "Nikhil Rao", "role": "CTO · Fintech startup", "rating": 5, "quote": "They took over a half-built platform and shipped it in six weeks. The weekly demo habit alone changed how our team works."},
        {"name": "Shalini Menon", "role": "COO · Logistics", "rating": 5, "quote": "The cloud migration cut our bill by 38% and nothing went down. Every step was documented before we asked."},
        {"name": "Farhan Qureshi", "role": "Founder · SaaS", "rating": 4, "quote": "Fractional CTO advice was blunt and useful — they told us what not to build, which saved a quarter."},
    ],
    "gym": [
        {"name": "Yash Khanna", "role": "Member · 9 months", "rating": 5, "quote": "My coach adjusted my programme every three weeks and my deadlift went from 60 to 120 kg safely."},
        {"name": "Divya Menon", "role": "Member · Fat-loss programme", "rating": 5, "quote": "InBody scans and honest nutrition guidance — no crash diets, and the results have stuck."},
        {"name": "Rakesh Sharma", "role": "Personal training client", "rating": 4, "quote": "Equipment is genuinely good and the floor is never so crowded that my session gets cut short."},
    ],
    "hospital": [
        {"name": "Meenakshi Tata", "role": "Cardiology patient", "rating": 5, "quote": "Diagnostics, the cardiologist and the ICU were all under one roof, so my mother's plan was decided the same day."},
        {"name": "Imran Shaikh", "role": "Emergency patient", "rating": 5, "quote": "We reached at 2 AM and were triaged immediately. The ambulance team was calm and quick."},
        {"name": "Sunita Rao", "role": "Cashless insurance patient", "rating": 4, "quote": "Insurance paperwork was handled by their desk without us running between departments."},
    ],
    "factory": [
        {"name": "Nikhil Shah", "role": "Purchase · Auto ancillaries", "rating": 5, "quote": "The first-article report matched the drawing, and the bulk price held for the quarter."},
        {"name": "Farah Khan", "role": "Trader · Electrical panels", "rating": 5, "quote": "They quoted from the catalogue the same day and dispatched the trial lot in two weeks."},
        {"name": "Vivek Rao", "role": "OEM buyer", "rating": 4, "quote": "Factory visit was straightforward. Inspection sheets came with every carton."},
    ],
    "local_service": [
        {"name": "Sneha Pillai", "role": "Regular · Hair colour", "rating": 5, "quote": "The rate was the same as the website, and my slot started on time."},
        {"name": "Aditi Sharma", "role": "Bridal client", "rating": 5, "quote": "The trial used the same products as the wedding day. Booking on WhatsApp was easy."},
        {"name": "Ritu Malhotra", "role": "Home service", "rating": 4, "quote": "I booked an evening slot after work and the technician arrived with the parts listed."},
    ],
    "pg": [
        {"name": "Ananya Kapoor", "role": "DU student · Double sharing", "rating": 5, "quote": "The warden showed my parents the room and the dinner menu before we paid the token."},
        {"name": "Ritika Malhotra", "role": "Working professional · Single room", "rating": 5, "quote": "Saket metro is a short walk, and the gate timing is written on the notice board."},
        {"name": "Pooja Bansal", "role": "Parent · South Delhi", "rating": 4, "quote": "Sunday visits are calm. I could see the kitchen and the visitor register myself."},
    ],
    "food": [
        {"name": "Karan Bhatia", "role": "Office lunch · Sector 62", "rating": 5, "quote": "The dabba reaches the desk before 12, and Friday pulao is the reason I renewed."},
        {"name": "Shreya Nanda", "role": "Lunch and dinner plan", "rating": 5, "quote": "I paused two days on WhatsApp and those meals were added to the next month."},
        {"name": "Imran Qureshi", "role": "Team catering · 18 plates", "rating": 4, "quote": "They confirmed the Jain count the evening before and the trays arrived warm."},
    ],
    "professional": [
        {"name": "Manish Gupta", "role": "Shop owner · fit-out", "rating": 5, "quote": "The consultation mapped the glass work to one written package. No surprise invoices."},
        {"name": "Leena Joseph", "role": "Homeowner · renovation", "rating": 5, "quote": "They measured the site, sent photos of similar work, and called the same evening."},
        {"name": "Harish Patel", "role": "Retail · CCTV", "rating": 4, "quote": "WhatsApp updates continued until the cameras were handed over."},
    ],
    "local": [
        {"name": "Rekha Nair", "role": "Repeat customer", "rating": 5, "quote": "They quoted a price on the phone and it was the exact amount on the bill. That alone makes me come back."},
        {"name": "Faisal Ahmed", "role": "First-time customer", "rating": 5, "quote": "Booked a slot in the morning and the team arrived on time with everything needed. No follow-up trips."},
        {"name": "Priyanka Jain", "role": "Neighbourhood resident", "rating": 4, "quote": "A small issue showed up a week later and they fixed it without charging again. Genuinely rare."},
    ],
}

REVIEW_LABELS: Dict[str, str] = {
    "school": "Parents & Students",
    "coaching": "Students & Parents",
    "university": "Alumni & Students",
    "digital_marketing": "Clients",
    "real_estate": "Home Buyers",
    "pharmacy": "Customers",
    "pathology": "Patients",
    "tax": "Clients",
    "it_consultancy": "Clients",
    "gym": "Members",
    "hospital": "Patients",
    "factory": "Buyers",
    "local_service": "Clients",
    "professional": "Clients",
    "pg": "Residents & Parents",
    "food": "Subscribers",
    "local": "Customers",
}


VARIANTS: Dict[str, List[Dict[str, Any]]] = {
    "school": [
        {"key": "school-heritage", "name": "Heritage Green", "layout": "emerald", "primary": "#0b5d3b", "accent": "#f0c14b", "font": "classic", "density": "airy", "card": "soft", "hero": "full-image", "sections": ["hero", "trust-stats", "about", "programmes", "gallery", "testimonials", "faq", "contact"], "tagline": "Where curiosity becomes character"},
        {"key": "school-legacy", "name": "Legacy Crimson", "layout": "crimson", "primary": "#8a0f2a", "accent": "#f2b544", "font": "editorial", "density": "balanced", "card": "sharp", "hero": "split", "sections": ["hero", "about", "programmes", "trust-stats", "gallery", "faq", "admissions", "contact"], "tagline": "A legacy of confident learners"},
        {"key": "school-navy", "name": "Institutional Navy", "layout": "royal", "primary": "#0f2f57", "accent": "#e08a3c", "font": "modern", "density": "balanced", "card": "soft", "hero": "gradient", "sections": ["hero", "trust-stats", "programmes", "about", "gallery", "testimonials", "admissions", "contact"], "tagline": "Excellence, structured for every child"},
        {"key": "school-portal", "name": "Campus Portal", "layout": "indigo", "primary": "#0b3c63", "accent": "#b91c1c", "font": "geometric", "density": "compact", "card": "glass", "hero": "minimal", "sections": ["hero", "about", "programmes", "gallery", "faq", "contact"], "tagline": "One campus. Every opportunity."},
        {
            "key": "school-campus",
            "name": "Campus Admissions",
            "layout": "royal",
            "primary": "#12355b",
            "accent": "#e0a106",
            "font": "modern",
            "density": "balanced",
            "card": "soft",
            "hero": "split",
            "sections": ["hero", "trust-stats", "about", "programmes", "gallery", "testimonials", "faq", "admissions", "contact"],
            "tagline": "Admissions, classes and campus notices in one place",
            "content": {
                "brand_name": "Sunrise Public School",
                "tagline": "Admissions, classes and campus notices in one place",
                "hero_title": "A campus parents can visit, and students can grow in",
                "hero_subtitle": "CBSE classes from Nursery to XII, experienced faculty, published results and a notice board that stays current. Send an admission enquiry and the office will call you back.",
                "primary_cta": "Admission Enquiry",
                "secondary_cta": "View Campus Gallery",
                "nav": ["Home", "About", "Classes", "Results", "Gallery", "Notices", "Contact"],
                "about_title": "Faculty who know every learner",
                "about": "Sunrise keeps sections small enough for teachers to track reading, attendance and confidence. Subject heads publish the weekly plan, and the principal's office answers admission questions on the same working day.",
                "leader": {
                    "name": "Meera Kulkarni",
                    "designation": "Principal",
                    "experience": "18 years in school leadership",
                    "message": "Admission is a conversation, not a formality. Visit the campus, meet the class teacher, and we will tell you honestly whether this is the right fit for your child.",
                },
                "section_titles": {
                    "programmes": "Classes & Courses",
                    "results": "Results & Faculty",
                    "gallery": "Campus Gallery",
                    "faq": "Admission Questions",
                    "contact": "Talk to the admission desk",
                    "admissions": "Admission enquiry",
                },
                "stats": [
                    {"value": "100%", "label": "Class X pass rate"},
                    {"value": "1:20", "label": "Teacher ratio"},
                    {"value": "36", "label": "Faculty members"},
                ],
                "programmes": [
                    {"title": "Foundational (Nursery – II)", "description": "Phonics, numeracy and play studios with a dedicated class teacher.", "meta": "Age 3–7", "category": "Classes"},
                    {"title": "Preparatory & Middle (III – VIII)", "description": "CBSE curriculum with labs, languages, sport and weekly assessments.", "meta": "Age 8–13", "category": "Classes"},
                    {"title": "Secondary & Senior (IX – XII)", "description": "Science, Commerce and Humanities with board mentoring.", "meta": "CBSE", "category": "Classes"},
                    {"title": "Board results 2026", "description": "Class X and XII results published with subject toppers and university offers.", "meta": "Results", "category": "Results"},
                    {"title": "Faculty desk", "description": "Subject heads for science, mathematics, languages and student counselling.", "meta": "Faculty", "category": "Results"},
                ],
                "highlights": ["Admission desk on campus", "Live notice board", "Faculty introductions", "GPS transport"],
                "faqs": [
                    {"question": "How do I apply for admission?", "answer": "Send the admission enquiry with the class you want. The desk calls back with the visit slot and document list."},
                    {"question": "Where are notices published?", "answer": "Circulars, holidays and exam dates appear on the website notice board as soon as the office publishes them."},
                    {"question": "Can I meet the faculty before admission?", "answer": "Yes. Campus visits include a short meeting with the class teacher or subject head."},
                ],
                "reviews": [
                    {"name": "Anita Verma", "role": "Parent · Class IV", "rating": 5, "quote": "The admission call explained fees, transport and the class teacher before we visited."},
                    {"name": "Rahul Sethi", "role": "Parent · Class IX", "rating": 5, "quote": "Notices reach the website the same day, so we stopped depending on forwarded messages."},
                    {"name": "Kavya Iyer", "role": "Alumna · 2024", "rating": 4, "quote": "Faculty stayed back for board revision and the results page listed every subject topper."},
                ],
                "review_label": "Parents & Students",
                "contact": {"phone": "+91 90000 14014", "email": "admissions@sunrisepublic.edu.in", "address": "Civil Lines, Jaipur, Rajasthan"},
                "footer_note": "Admission enquiries · Campus visits by appointment · Notices updated daily.",
            },
        },
    ],
    "coaching": [
        {"key": "coaching-result-edge", "name": "Result Edge", "layout": "crimson", "primary": "#7f1d1d", "accent": "#fbbf24", "font": "geometric", "density": "compact", "card": "sharp", "hero": "split", "sections": ["hero", "trust-stats", "results", "programmes", "testimonials", "faq", "contact"], "tagline": "Ranks are built, not found"},
        {"key": "coaching-aspire", "name": "Aspire Blue", "layout": "royal", "primary": "#102a6b", "accent": "#f97316", "font": "modern", "density": "balanced", "card": "soft", "hero": "gradient", "sections": ["hero", "trust-stats", "programmes", "results", "testimonials", "faq", "contact"], "tagline": "Your selection story starts here"},
        {"key": "coaching-focus", "name": "Focus Teal", "layout": "emerald", "primary": "#0f4c4c", "accent": "#f2c14e", "font": "modern", "density": "compact", "card": "soft", "hero": "minimal", "sections": ["hero", "programmes", "trust-stats", "results", "about", "faq", "contact"], "tagline": "Fewer distractions. Better outcomes."},
        {"key": "coaching-midnight", "name": "Midnight Topper", "layout": "indigo", "primary": "#1e1b4b", "accent": "#f59e0b", "font": "geometric", "density": "balanced", "card": "glass", "hero": "full-image", "sections": ["hero", "results", "programmes", "testimonials", "trust-stats", "faq", "contact"], "tagline": "Top ranks need top mentors"},
    ],
    "university": [
        {"key": "university-oxford", "name": "Oxford Hall", "layout": "royal", "primary": "#14284a", "accent": "#c9a227", "font": "editorial", "density": "airy", "card": "sharp", "hero": "full-image", "sections": ["hero", "trust-stats", "about", "programmes", "gallery", "testimonials", "faq", "contact"], "tagline": "Where ambition meets scholarship"},
        {"key": "university-maroon", "name": "Senate Maroon", "layout": "crimson", "primary": "#5b1230", "accent": "#d4af37", "font": "classic", "density": "balanced", "card": "soft", "hero": "split", "sections": ["hero", "about", "programmes", "trust-stats", "gallery", "faq", "contact"], "tagline": "Knowledge that travels further"},
        {"key": "university-forest", "name": "Research Forest", "layout": "emerald", "primary": "#123b2a", "accent": "#b98a2e", "font": "editorial", "density": "balanced", "card": "soft", "hero": "gradient", "sections": ["hero", "programmes", "trust-stats", "about", "testimonials", "gallery", "contact"], "tagline": "Research-led, industry-connected"},
        {"key": "university-slate", "name": "Modern Slate", "layout": "indigo", "primary": "#1f2937", "accent": "#38bdf8", "font": "modern", "density": "compact", "card": "glass", "hero": "minimal", "sections": ["hero", "trust-stats", "programmes", "gallery", "faq", "contact"], "tagline": "Built for the next industry"},
    ],
    "digital_marketing": [
        {"key": "agency-violet", "name": "Signal Violet", "layout": "indigo", "primary": "#3b0764", "accent": "#f472b6", "font": "geometric", "density": "balanced", "card": "glass", "hero": "gradient", "sections": ["hero", "trust-stats", "programmes", "gallery", "testimonials", "faq", "contact"], "tagline": "Attention, engineered"},
        {"key": "agency-electric", "name": "Electric Growth", "layout": "royal", "primary": "#0b3fa8", "accent": "#22d3ee", "font": "modern", "density": "compact", "card": "soft", "hero": "split", "sections": ["hero", "programmes", "trust-stats", "gallery", "testimonials", "contact"], "tagline": "Marketing that moves pipeline"},
        {"key": "agency-sunset", "name": "Sunset Studio", "layout": "crimson", "primary": "#7c2d12", "accent": "#f59e0b", "font": "editorial", "density": "airy", "card": "soft", "hero": "full-image", "sections": ["hero", "about", "programmes", "gallery", "testimonials", "faq", "contact"], "tagline": "Creative that performs"},
        {"key": "agency-carbon", "name": "Carbon Performance", "layout": "emerald", "primary": "#111827", "accent": "#a3e635", "font": "geometric", "density": "compact", "card": "sharp", "hero": "minimal", "sections": ["hero", "trust-stats", "programmes", "testimonials", "faq", "contact"], "tagline": "Every rupee accountable"},
    ],
    "real_estate": [
        {"key": "estate-charcoal", "name": "Charcoal Residence", "layout": "royal", "primary": "#1f2937", "accent": "#c8a165", "font": "editorial", "density": "airy", "card": "soft", "hero": "full-image", "sections": ["hero", "trust-stats", "programmes", "gallery", "about", "faq", "contact"], "tagline": "Addresses worth arriving at"},
        {"key": "estate-emerald", "name": "Garden Estate", "layout": "emerald", "primary": "#0b3d2e", "accent": "#d4af37", "font": "classic", "density": "balanced", "card": "soft", "hero": "split", "sections": ["hero", "programmes", "trust-stats", "gallery", "testimonials", "faq", "contact"], "tagline": "Live where the city breathes"},
        {"key": "estate-navy", "name": "Skyline Navy", "layout": "indigo", "primary": "#0f2c4c", "accent": "#e0b04a", "font": "modern", "density": "compact", "card": "glass", "hero": "gradient", "sections": ["hero", "trust-stats", "programmes", "gallery", "faq", "contact"], "tagline": "Skyline living, verified"},
        {"key": "estate-sand", "name": "Sandstone", "layout": "crimson", "primary": "#4a3728", "accent": "#c98b3a", "font": "editorial", "density": "balanced", "card": "sharp", "hero": "minimal", "sections": ["hero", "about", "programmes", "gallery", "testimonials", "contact"], "tagline": "Homes built on trust"},
    ],
    "pharmacy": [
        {"key": "pharmacy-care", "name": "Carewell Teal", "layout": "emerald", "primary": "#0b4f4a", "accent": "#34d399", "font": "modern", "density": "balanced", "card": "soft", "hero": "split", "sections": ["hero", "trust-stats", "programmes", "about", "faq", "contact"], "tagline": "Genuine care, every refill"},
        {"key": "pharmacy-medic", "name": "Medic Blue", "layout": "royal", "primary": "#0b3a6b", "accent": "#38bdf8", "font": "modern", "density": "compact", "card": "soft", "hero": "gradient", "sections": ["hero", "programmes", "trust-stats", "faq", "contact"], "tagline": "Pharmacist-verified orders"},
        {"key": "pharmacy-green", "name": "Green Leaf", "layout": "crimson", "primary": "#14532d", "accent": "#fbbf24", "font": "classic", "density": "balanced", "card": "sharp", "hero": "full-image", "sections": ["hero", "about", "programmes", "trust-stats", "faq", "contact"], "tagline": "Wellness for the whole family"},
        {"key": "pharmacy-plum", "name": "Wellness Plum", "layout": "indigo", "primary": "#3b1d4e", "accent": "#c084fc", "font": "geometric", "density": "compact", "card": "glass", "hero": "minimal", "sections": ["hero", "programmes", "trust-stats", "faq", "contact"], "tagline": "Your health, in safe hands"},
    ],
    "pathology": [
        {"key": "pathology-clinical", "name": "Clinical Blue", "layout": "royal", "primary": "#0c3363", "accent": "#f97316", "font": "modern", "density": "compact", "card": "soft", "hero": "split", "sections": ["hero", "trust-stats", "programmes", "about", "faq", "contact"], "tagline": "Reports you can act on"},
        {"key": "pathology-lab", "name": "Lab Teal", "layout": "emerald", "primary": "#0f3f43", "accent": "#22d3ee", "font": "modern", "density": "balanced", "card": "soft", "hero": "gradient", "sections": ["hero", "programmes", "trust-stats", "faq", "contact"], "tagline": "Precision in every sample"},
        {"key": "pathology-crimson", "name": "Diagnostic Crimson", "layout": "crimson", "primary": "#7a1225", "accent": "#f59e0b", "font": "geometric", "density": "compact", "card": "sharp", "hero": "minimal", "sections": ["hero", "trust-stats", "programmes", "faq", "contact"], "tagline": "Same-day accurate results"},
        {"key": "pathology-indigo", "name": "AccuLab Indigo", "layout": "indigo", "primary": "#1e1b4b", "accent": "#a78bfa", "font": "modern", "density": "balanced", "card": "glass", "hero": "full-image", "sections": ["hero", "about", "programmes", "trust-stats", "faq", "contact"], "tagline": "Home collection, hospital accuracy"},
    ],
    "tax": [
        {"key": "tax-ledger", "name": "Ledger Navy", "layout": "royal", "primary": "#10233f", "accent": "#c9a227", "font": "editorial", "density": "airy", "card": "sharp", "hero": "full-image", "sections": ["hero", "trust-stats", "programmes", "about", "testimonials", "faq", "contact"], "tagline": "Numbers handled, deadlines met"},
        {"key": "tax-federal", "name": "Federal Blue", "layout": "royal", "primary": "#0b3a6b", "accent": "#f97316", "font": "modern", "density": "balanced", "card": "soft", "hero": "split", "sections": ["hero", "programmes", "trust-stats", "about", "faq", "contact"], "tagline": "Filed early, filed right"},
        {"key": "tax-shield", "name": "Audit Shield", "layout": "crimson", "primary": "#7a1225", "accent": "#f2b544", "font": "classic", "density": "balanced", "card": "sharp", "hero": "gradient", "sections": ["hero", "trust-stats", "about", "programmes", "faq", "contact"], "tagline": "Protected at every filing"},
        {"key": "tax-practitioner", "name": "Practitioner Teal", "layout": "emerald", "primary": "#0f3f3a", "accent": "#22d3ee", "font": "geometric", "density": "compact", "card": "glass", "hero": "minimal", "sections": ["hero", "programmes", "trust-stats", "faq", "contact"], "tagline": "Clean books, quiet confidence"},
        {
            "key": "tax-usa",
            "name": "US Tax & CPA",
            "layout": "royal",
            "primary": "#0b2f5e",
            "accent": "#c9a227",
            "font": "classic",
            "density": "balanced",
            "card": "sharp",
            "hero": "split",
            "sections": ["hero", "trust-stats", "programmes", "about", "testimonials", "faq", "contact"],
            "tagline": "US federal & state returns, prepared by a CPA",
            "content": {
                "brand_name": "Whitfield CPA & Tax Advisors",
                "tagline": "US federal & state returns, prepared by a CPA",
                "hero_title": "File your US return with a licensed CPA, not a seasonal preparer",
                "hero_subtitle": "Form 1040, 1120-S, 1065 and 1099 filings for US individuals, freelancers and small businesses — every return reviewed by a CPA before e-file, with year-round IRS support in USD pricing.",
                "primary_cta": "Book a Free 15-Min Tax Review",
                "secondary_cta": "Upload Last Year's Return",
                "nav": ["Home", "Services", "Individuals", "Business", "Pricing", "Contact"],
                "about_title": "A US practice that answers the phone in July",
                "about": "We prepare federal and state returns for clients in all 50 states, entirely online. Each return is prepared by an EA or accountant and reviewed by a CPA before e-file. From W-2 employees to multi-member LLCs, we handle IRS notices, amended returns and back-tax resolution — with flat USD fees quoted up front.",
                "leader": {
                    "name": "Sarah Whitfield, CPA",
                    "designation": "Managing Partner",
                    "experience": "15 years in US tax & accounting",
                    "message": "A US return is only finished when someone who signs it understands it. We quote a flat fee in dollars, review every line with you, and stay reachable long after April 15.",
                },
                "section_titles": {"programmes": "US Tax & Accounting Services", "gallery": "Our Practice", "faq": "US Tax Questions", "contact": "Talk to a CPA"},
                "stats": [
                    {"value": "2,400+", "label": "US returns filed"},
                    {"value": "50", "label": "States covered"},
                    {"value": "IRS", "label": "e-file provider"},
                ],
                "programmes": [
                    {"title": "Individual Tax Return (Form 1040)", "description": "Federal + state filing with schedules, credits, dependents and e-file. W-2, 1099-NEC, gig income and stock sales handled.", "meta": "From $199 · Federal + one state", "category": "Individuals"},
                    {"title": "Self-Employed & 1099 Filers", "description": "Schedule C, home-office deductions, quarterly estimated payments and mileage records.", "meta": "From $349", "category": "Individuals"},
                    {"title": "NRI & Dual-Status Returns", "description": "Treaty positions, foreign income reporting (FBAR / Form 8938) and ITIN applications.", "meta": "From $449", "category": "Individuals"},
                    {"title": "Corporation Returns (1120 / 1120-S)", "description": "C-Corp and S-Corp filings with reasonable-compensation review, K-1s and state franchise reports.", "meta": "From $899", "category": "Business"},
                    {"title": "Partnership & LLC (Form 1065)", "description": "Multi-member LLC and partnership returns, K-1s, basis tracking and multi-state apportionment.", "meta": "From $799", "category": "Business"},
                    {"title": "Bookkeeping & Payroll", "description": "Monthly reconciliation in QuickBooks or Xero, W-2 and 1099 filings, sales-tax returns.", "meta": "Monthly retainer · USD", "category": "Business"},
                    {"title": "IRS Notice & Audit Representation", "description": "CPAs respond to IRS letters, represent you in audits and file amended returns.", "meta": "Per notice / engagement", "category": "IRS Resolution"},
                    {"title": "Offer in Compromise & Back Taxes", "description": "Settle tax debt, set up installment agreements and release liens or levies.", "meta": "Case-based quote", "category": "IRS Resolution"},
                ],
                "highlights": ["CPA-reviewed returns", "IRS e-file provider", "Flat USD pricing", "All 50 states"],
                "faqs": [
                    {"question": "Which documents do I need for my US return?", "answer": "Photo ID, Social Security numbers for dependents, last year's return, W-2s and 1099s, mortgage interest (1098), tuition (1098-T) and records of deductible expenses. We send a secure checklist once your slot is booked."},
                    {"question": "Can you file for a state I don't live in?", "answer": "Yes. We prepare federal returns plus non-resident and part-year state returns where you worked or earned rental income."},
                    {"question": "How much does filing cost?", "answer": "Individual 1040 returns start at $199 for federal plus one state; business returns start at $799. You get a written flat quote before we start."},
                    {"question": "Can you fix an IRS notice or prior-year return?", "answer": "Yes — we handle IRS notices, amended returns (1040-X), late-filing penalty relief and unfiled prior years."},
                ],
                "reviews": [
                    {"name": "Rebecca Allen", "role": "Individual filer · Delaware", "rating": 5, "quote": "The CPA caught a prior-year carryover I had missed, and my refund came weeks earlier than usual."},
                    {"name": "Daniel Osei", "role": "Founder · LLC", "rating": 5, "quote": "Quarterly estimates and bookkeeping are handled together, so year-end stopped being a scramble."},
                    {"name": "Priya Nambiar", "role": "NRI client", "rating": 4, "quote": "They managed DTAA relief on my NRI capital gains without me having to explain it twice."},
                ],
                "review_label": "US Clients",
                "contact": {"phone": "+1 (302) 555-0142", "email": "hello@whitfieldcpa.com", "address": "Wilmington, Delaware, United States · Remote across all 50 states"},
                "footer_note": "IRS e-file provider · CPA-reviewed returns · USD flat pricing.",
            },
        },
        {
            "key": "tax-india",
            "name": "Bharat Tax & GST",
            "layout": "emerald",
            "primary": "#0e4a3a",
            "accent": "#f59e0b",
            "font": "modern",
            "density": "balanced",
            "card": "soft",
            "hero": "split",
            "sections": ["hero", "trust-stats", "programmes", "about", "testimonials", "faq", "contact"],
            "tagline": "ITR, GST aur audit — ek hi firm par bharosa",
            "content": {
                "brand_name": "Shreeji Tax & GST Associates",
                "tagline": "ITR, GST aur audit — ek hi firm par bharosa",
                "hero_title": "ITR, GST aur audit — CA-led filing, deadline se pehle",
                "hero_subtitle": "Income Tax Return (ITR-1 to ITR-7), GST returns, TDS and statutory audit for salaried employees, traders, professionals and MSMEs — transparent rupee fees and a CA who answers on WhatsApp.",
                "primary_cta": "Free ITR Document Check",
                "secondary_cta": "WhatsApp par baat karein",
                "nav": ["Home", "Services", "Individuals", "Business", "Pricing", "Contact"],
                "about_title": "Bharat ke traders aur professionals ka tax desk",
                "about": "Hum salaried employees, freelancers, traders aur MSMEs ke liye ITR, GST, TDS aur audit ka poora kaam sambhalte hain. Har return CA/CA-final ke review ke baad file hota hai, fees pehle se tay hoti hai, aur GST notice ya refund ka follow-up hum khud karte hain — PAN India clients, poora process online.",
                "leader": {
                    "name": "CA Rohan Mehta",
                    "designation": "Founding Partner",
                    "experience": "14 years in Indian tax & GST",
                    "message": "Tax filing ek relationship hai, sirf ek receipt nahi. Hum fees pehle likh kar dete hain, har entry client ke saath verify karte hain, aur notice aane par bhi wahi CA phone uthata hai.",
                },
                "section_titles": {"programmes": "Tax, GST & Audit Services", "gallery": "Our Practice", "faq": "Tax Sawaal", "contact": "Humse baat karein"},
                "stats": [
                    {"value": "3,800+", "label": "ITR filed"},
                    {"value": "250+", "label": "GST clients"},
                    {"value": "CA", "label": "Reviewed filings"},
                ],
                "programmes": [
                    {"title": "Salary ITR (ITR-1 / ITR-2)", "description": "Form 16, HRA, 80C deductions aur capital gains ke saath ITR filing. Refund tracking included.", "meta": "₹799 se · E-filing", "category": "Individuals"},
                    {"title": "Freelancer & Professional ITR (ITR-3 / 4)", "description": "Presumptive taxation (44ADA/44AD), expenses, advance tax aur GST turnover matching.", "meta": "₹1,499 se", "category": "Individuals"},
                    {"title": "NRI & Foreign Income ITR", "description": "DTAA relief, NRE/NRO interest, capital gains aur Form 15CA/CB support.", "meta": "₹2,499 se", "category": "Individuals"},
                    {"title": "GST Registration & Monthly Returns", "description": "GSTIN registration, GSTR-1 & 3B filing, reconciliation aur input credit claims.", "meta": "₹999/mahina", "category": "GST"},
                    {"title": "TDS / TCS Returns", "description": "Quarterly 24Q, 26Q, 27Q filings, challans aur correction statements.", "meta": "₹1,200/quarter", "category": "GST"},
                    {"title": "Company & LLP ITR (ITR-6 / 5)", "description": "Private limited aur LLP ke returns, ROC annual filings aur balance sheet finalisation.", "meta": "₹4,999 se", "category": "Business"},
                    {"title": "Statutory & Tax Audit", "description": "CA-signed audit report, Form 3CD, GST audit aur internal review.", "meta": "Turnover ke hisaab se", "category": "Audit"},
                    {"title": "Income Tax & GST Notice Reply", "description": "Scrutiny, defective return, GST mismatch aur refund notices ka professional reply.", "meta": "Case-based quote", "category": "Audit"},
                ],
                "highlights": ["CA-reviewed ITR", "GST + TDS ek hi desk", "PAN India, online", "Notice support"],
                "faqs": [
                    {"question": "ITR ke liye kaunse documents chahiye?", "answer": "PAN, Aadhaar, Form 16 ya salary slips, bank statement, 80C/80D investment proofs, home-loan interest certificate aur capital-gain statements. Hum booking ke baad secure checklist bhejte hain."},
                    {"question": "GST registration kitne din mein milta hai?", "answer": "Documents complete hone ke baad GSTIN usually 3–7 working days mein allot hota hai; hum Aadhaar authentication aur clarification ka poora follow-up karte hain."},
                    {"question": "Fees kitni hoti hai?", "answer": "Salary ITR ₹799 se shuru, freelancer ITR ₹1,499 se, GST return filing ₹999/mahina aur audit turnover ke hisaab se. Kaam shuru hone se pehle likhit quote milta hai."},
                    {"question": "Notice aane par madad milti hai?", "answer": "Haan — income tax scrutiny, defective return, GST mismatch aur refund notices ka reply wahi CA team handle karti hai jo aapka return file karti hai."},
                ],
                "reviews": [
                    {"name": "Ankit Sharma", "role": "Salaried · Pune", "rating": 5, "quote": "ITR 4 din mein file ho gaya aur refund 10 din mein aa gaya. Fees pehle hi bata di thi, koi hidden charge nahi."},
                    {"name": "Meena Traders", "role": "GST client · Indore", "rating": 5, "quote": "GSTR-1 aur 3B har mahine time par file hote hain, mismatch ka notice bhi unhone hi solve kiya."},
                    {"name": "Dr. S. Kulkarni", "role": "Professional · Nagpur", "rating": 4, "quote": "44ADA ke under filing aur advance tax planning dono samjha diye — CA seedha phone par available tha."},
                ],
                "review_label": "Clients",
                "contact": {"phone": "+91 90000 11011", "email": "hello@shreejitax.in", "address": "C.G. Road, Ahmedabad, Gujarat · PAN India (online)"},
                "footer_note": "ITR · GST · TDS · Audit · PAN India online filing.",
            },
        },
    ],
    "it_consultancy": [
        {"key": "it-northstar", "name": "Northstar Navy", "layout": "royal", "primary": "#0f2f57", "accent": "#38bdf8", "font": "modern", "density": "balanced", "card": "soft", "hero": "gradient", "sections": ["hero", "trust-stats", "programmes", "about", "gallery", "testimonials", "faq", "contact"], "tagline": "Engineering that ships"},
        {"key": "it-cloud", "name": "Cloud Mint", "layout": "emerald", "primary": "#0b3d3a", "accent": "#34d399", "font": "geometric", "density": "compact", "card": "glass", "hero": "split", "sections": ["hero", "programmes", "trust-stats", "about", "faq", "contact"], "tagline": "Scaled, secure, delivered"},
        {"key": "it-signal", "name": "Signal Indigo", "layout": "indigo", "primary": "#1e1b4b", "accent": "#a78bfa", "font": "modern", "density": "balanced", "card": "soft", "hero": "full-image", "sections": ["hero", "trust-stats", "programmes", "gallery", "testimonials", "faq", "contact"], "tagline": "Product teams, not vendors"},
        {"key": "it-advisory", "name": "Advisory Crimson", "layout": "crimson", "primary": "#7a1225", "accent": "#f2b544", "font": "editorial", "density": "airy", "card": "sharp", "hero": "minimal", "sections": ["hero", "about", "programmes", "trust-stats", "testimonials", "faq", "contact"], "tagline": "Clear advice, measurable outcomes"},
    ],
    "gym": [
        {"key": "gym-iron", "name": "Iron Black", "layout": "royal", "primary": "#111827", "accent": "#f59e0b", "font": "geometric", "density": "compact", "card": "sharp", "hero": "full-image", "sections": ["hero", "trust-stats", "programmes", "gallery", "testimonials", "faq", "contact"], "tagline": "Lift heavy, live strong"},
        {"key": "gym-power", "name": "Power Amber", "layout": "crimson", "primary": "#7c2d12", "accent": "#fbbf24", "font": "modern", "density": "balanced", "card": "soft", "hero": "split", "sections": ["hero", "programmes", "trust-stats", "testimonials", "gallery", "faq", "contact"], "tagline": "Strength has a programme"},
        {"key": "gym-vital", "name": "Vital Lime", "layout": "emerald", "primary": "#14532d", "accent": "#a3e635", "font": "geometric", "density": "balanced", "card": "glass", "hero": "gradient", "sections": ["hero", "trust-stats", "programmes", "about", "gallery", "faq", "contact"], "tagline": "Train hard, recover smart"},
        {"key": "gym-pulse", "name": "Pulse Indigo", "layout": "indigo", "primary": "#1e1b4b", "accent": "#f472b6", "font": "modern", "density": "compact", "card": "soft", "hero": "minimal", "sections": ["hero", "programmes", "trust-stats", "gallery", "faq", "contact"], "tagline": "Every rep counts"},
    ],
    "hospital": [
        {"key": "hospital-care", "name": "Carepoint Blue", "layout": "royal", "primary": "#0b3a6b", "accent": "#22d3ee", "font": "modern", "density": "balanced", "card": "soft", "hero": "split", "sections": ["hero", "trust-stats", "programmes", "about", "faq", "contact"], "tagline": "Expert care, always open"},
        {"key": "hospital-life", "name": "Lifeline Teal", "layout": "emerald", "primary": "#0b4f4a", "accent": "#34d399", "font": "modern", "density": "compact", "card": "soft", "hero": "gradient", "sections": ["hero", "programmes", "trust-stats", "about", "faq", "contact"], "tagline": "Care you can reach"},
        {"key": "hospital-medic", "name": "MedFirst Navy", "layout": "indigo", "primary": "#14284a", "accent": "#f97316", "font": "classic", "density": "airy", "card": "sharp", "hero": "full-image", "sections": ["hero", "trust-stats", "about", "programmes", "faq", "contact"], "tagline": "Specialists under one roof"},
        {"key": "hospital-pulse", "name": "Pulse Crimson", "layout": "crimson", "primary": "#7a1225", "accent": "#f2b544", "font": "geometric", "density": "compact", "card": "glass", "hero": "minimal", "sections": ["hero", "programmes", "trust-stats", "faq", "contact"], "tagline": "Emergency-ready, every hour"},
        {
            "key": "hospital-clinic",
            "name": "Clinic Appointment",
            "layout": "emerald",
            "primary": "#0f4c5c",
            "accent": "#f4a261",
            "font": "modern",
            "density": "balanced",
            "card": "soft",
            "hero": "split",
            "booking_slots": True,
            "sections": ["hero", "trust-stats", "about", "programmes", "testimonials", "faq", "admissions", "contact"],
            "tagline": "Doctor profile, lab tests and appointment slots",
            "content": {
                "brand_name": "Aarohan Clinic & Diagnostics",
                "tagline": "Doctor profile, lab tests and appointment slots",
                "hero_title": "Book a clinic visit or a lab test without waiting on hold",
                "hero_subtitle": "Physician consults, dental care and pathology collection with a preferred date and time slot. The desk confirms the appointment on call or WhatsApp.",
                "primary_cta": "Book Appointment",
                "secondary_cta": "WhatsApp the Clinic",
                "nav": ["Home", "Doctor", "Services", "Lab Tests", "Appointment", "Contact"],
                "about_title": "Your doctor, and the tests ordered in the same visit",
                "about": "Dr. Ananya Bose leads outpatient consults for general medicine and dental review. Sample collection, ECG and routine pathology run on site, and reports are shared the same day for most panels.",
                "leader": {
                    "name": "Dr. Ananya Bose",
                    "designation": "Consultant Physician",
                    "experience": "14 years in clinic and diagnostic practice",
                    "message": "Tell us the preferred date and slot. We confirm the doctor, the test and any fasting instruction before you arrive, so the visit stays short.",
                },
                "section_titles": {
                    "programmes": "Services & Lab Tests",
                    "faq": "Patient Questions",
                    "contact": "Clinic location",
                    "admissions": "Appointment booking",
                },
                "stats": [
                    {"value": "20 min", "label": "Average consult"},
                    {"value": "6 hrs", "label": "Routine report time"},
                    {"value": "7 days", "label": "Clinic open"},
                ],
                "programmes": [
                    {"title": "General Physician Consult", "description": "Fever, diabetes, thyroid and follow-up reviews with a written plan.", "meta": "By appointment", "category": "Clinic"},
                    {"title": "Dental Check & Cleaning", "description": "Examination, scaling and a same-day treatment estimate.", "meta": "30–45 min", "category": "Clinic"},
                    {"title": "Complete Blood Count", "description": "CBC with doctor's note on abnormal ranges.", "meta": "Same day", "category": "Lab tests"},
                    {"title": "Diabetes & Thyroid Panel", "description": "Fasting sugar, HbA1c, T3, T4 and TSH with home collection on request.", "meta": "Fasting 8–10 hrs", "category": "Lab tests"},
                    {"title": "Full Body Check", "description": "Physician review plus the core pathology panel in one morning slot.", "meta": "Book a morning slot", "category": "Lab tests"},
                ],
                "highlights": ["Named doctor profile", "Preferred date and slot", "On-site lab tests", "WhatsApp report copy"],
                "faqs": [
                    {"question": "How do I book?", "answer": "Choose a preferred date and time slot on the appointment form. The clinic confirms by phone or WhatsApp."},
                    {"question": "Do I need to fast for lab tests?", "answer": "Sugar and lipid panels need 8–10 hours of fasting. The confirmation message repeats the instruction."},
                    {"question": "Can I ask a question before visiting?", "answer": "Yes. Send a patient inquiry or WhatsApp the clinic with the test or symptom you want reviewed."},
                ],
                "reviews": [
                    {"name": "Sanjay Mehta", "role": "Diabetes follow-up", "rating": 5, "quote": "I picked a morning slot, and the report was on WhatsApp before evening."},
                    {"name": "Pooja Nair", "role": "Dental patient", "rating": 5, "quote": "The doctor explained the cleaning and the cost before starting. No surprise bill."},
                    {"name": "Imran Ali", "role": "Home collection", "rating": 4, "quote": "The phlebotomist came in the slot I chose, and fasting instructions were clear."},
                ],
                "review_label": "Patients",
                "contact": {"phone": "+91 90000 15015", "email": "appointments@aarohanclinic.in", "address": "Link Road, Andheri West, Mumbai, Maharashtra"},
                "footer_note": "Appointments confirmed by phone or WhatsApp · Lab reports the same day.",
            },
        },
    ],
    "local": [
        {"key": "local-highstreet", "name": "High Street", "layout": "royal", "primary": "#1f2937", "accent": "#f59e0b", "font": "modern", "density": "balanced", "card": "soft", "hero": "split", "sections": ["hero", "trust-stats", "programmes", "gallery", "testimonials", "faq", "contact"], "tagline": "Your neighbourhood, done right"},
        {"key": "local-warmth", "name": "Warm Welcome", "layout": "emerald", "primary": "#14532d", "accent": "#fbbf24", "font": "classic", "density": "airy", "card": "soft", "hero": "full-image", "sections": ["hero", "about", "programmes", "gallery", "testimonials", "faq", "contact"], "tagline": "Service you can come back to"},
        {"key": "local-craft", "name": "Craft & Co", "layout": "crimson", "primary": "#7c2d12", "accent": "#f2b544", "font": "editorial", "density": "balanced", "card": "sharp", "hero": "gradient", "sections": ["hero", "about", "programmes", "trust-stats", "testimonials", "faq", "contact"], "tagline": "Good work, honestly priced"},
        {"key": "local-fresh", "name": "Fresh Slate", "layout": "indigo", "primary": "#0f172a", "accent": "#22d3ee", "font": "geometric", "density": "compact", "card": "glass", "hero": "minimal", "sections": ["hero", "programmes", "trust-stats", "gallery", "faq", "contact"], "tagline": "Book a slot in a minute"},
    ],
}

# Moved and newly shipped lead-group themes. The three specialised keys leave
# `local` without changing their theme_key.
VARIANTS["factory"] = FACTORY_VARIANTS
VARIANTS["local_service"] = LOCAL_SERVICE_VARIANTS
VARIANTS["professional"] = PROFESSIONAL_VARIANTS
VARIANTS["pg"] = PG_VARIANTS
VARIANTS["food"] = FOOD_VARIANTS
VARIANTS["coaching"] = list(VARIANTS["coaching"]) + EXTRA_COACHING_VARIANTS
VARIANTS["pathology"] = list(VARIANTS["pathology"]) + EXTRA_PATHOLOGY_VARIANTS


def _ordered_sections(sections: List[str]) -> List[str]:
    """Every theme MUST ship an About (leader message) and a Reviews section."""
    out = list(sections or [])
    if "about" not in out:
        anchor = out.index("programmes") if "programmes" in out else 1
        out.insert(anchor, "about")
    if "testimonials" not in out:
        anchor = out.index("faq") if "faq" in out else max(len(out) - 1, 1)
        out.insert(anchor, "testimonials")
    return out


def _design(variant: Dict[str, Any]) -> Dict[str, Any]:
    return {
        "layout": variant["layout"],
        "hero_style": variant["hero"],
        "nav_style": "topbar",
        "programme_layout": variant.get("programme_layout") if variant.get("programme_layout") in ("cards", "list", "rows") else "cards",
        "stats_style": variant.get("stats_style") if variant.get("stats_style") in ("strip", "band", "inline") else "strip",
        "card_style": variant["card"],
        "density": variant["density"],
        "font_pair": variant["font"],
        "radius": 8 if variant["card"] == "sharp" else 18 if variant["card"] == "soft" else 24,
        "image_variant": int(variant.get("image_variant") or 0),
        "columns": int(variant.get("columns") or 3) if int(variant.get("columns") or 3) in (2, 3, 4) else 3,
        "gallery_columns": int(variant.get("gallery_columns") or 3) if int(variant.get("gallery_columns") or 3) in (2, 3, 4) else 3,
        "sections": _ordered_sections(variant["sections"]),
        "colors": {
            "primary": variant["primary"],
            "accent": variant["accent"],
            "surface": "#ffffff",
            "ink": "#0f172a",
        },
        **({"booking_slots": True} if variant.get("booking_slots") else {}),
        **({"lead_fields": list(variant["lead_fields"])} if variant.get("lead_fields") else {}),
        **({"programme_tabs": True} if variant.get("programme_tabs") else {}),
        **({"sticky_contact": True} if variant.get("sticky_contact") else {}),
    }


def _content(category: str, variant: Dict[str, Any]) -> Dict[str, Any]:
    copy = CATEGORY_COPY[category]
    leader = LEADER_COPY.get(category, LEADER_COPY["school"])
    content = {
        "brand_name": copy["brand"],
        "tagline": variant.get("tagline") or copy["tagline"],
        "hero_title": copy["hero_title"],
        "hero_subtitle": copy["hero_subtitle"],
        "primary_cta": copy["primary_cta"],
        "secondary_cta": copy["secondary_cta"],
        "nav": copy["nav"],
        "about_title": copy["about_title"],
        "about": copy["about"],
        "leader": dict(leader),
        "section_titles": copy.get("sections_titles", {}),
        "stats": copy["stats"],
        "programmes": copy["programmes"],
        "highlights": copy["highlights"],
        "reviews": list(REVIEW_COPY.get(category, REVIEW_COPY["school"])),
        "review_label": REVIEW_LABELS.get(category, "Customers"),
        "faqs": copy["faqs"],
        "contact": copy["contact"],
        "footer_note": copy["footer_note"],
    }
    if copy.get("hero_badge"):
        content["hero_badge"] = copy["hero_badge"]
    if copy.get("hero_tag"):
        content["hero_tag"] = copy["hero_tag"]
    # Country-specific variants (e.g. US vs India tax practice) ship their own
    # full copy; the base category copy is only a fallback.
    override = variant.get("content")
    if isinstance(override, dict):
        for key, val in override.items():
            if key == "leader" and isinstance(val, dict):
                content["leader"] = {**content["leader"], **val}
            elif key == "section_titles" and isinstance(val, dict):
                content["section_titles"] = {**content["section_titles"], **val}
            else:
                content[key] = val
    return content


def seed_theme_rows() -> List[Dict[str, Any]]:
    """Ready-to-ship theme rows for every category."""
    rows: List[Dict[str, Any]] = []
    for cat_index, cat in enumerate(CATEGORIES):
        key = cat["key"]
        copy = CATEGORY_COPY[key]
        for v_index, variant in enumerate(VARIANTS[key]):
            variant = apply_theme_look(variant)
            content = _content(key, variant)
            images = content.get("images") if isinstance(content.get("images"), dict) else {}
            rows.append(
                {
                    "theme_key": variant["key"],
                    "label": variant["name"],
                    "tag": cat["short"],
                    "layout": variant["layout"],
                    "swatch": variant["primary"],
                    "accent": variant["accent"],
                    "image": str(images.get("hero_campus") or ""),
                    "description": f"{variant.get('tagline') or copy['tagline']} — {cat['short']} design.",
                    "category": key,
                    "source": "manual",
                    "layout_spec_json": _design(variant),
                    "content_json": content,
                    "is_active": True,
                    "is_system": key == "school",
                    "sort_order": (cat_index + 1) * 100 + (v_index + 1) * 10,
                }
            )
    return rows


def theme_demo_payloads() -> Dict[str, Dict[str, Any]]:
    """Map theme_key -> {category, label, design, content, swatch, accent}."""
    out: Dict[str, Dict[str, Any]] = {}
    for row in seed_theme_rows():
        out[row["theme_key"]] = {
            "key": row["theme_key"],
            "label": row["label"],
            "tag": row["tag"],
            "category": row["category"],
            "swatch": row["swatch"],
            "accent": row["accent"],
            "layout": row["layout"],
            "description": row["description"],
            "design": row["layout_spec_json"],
            "content": row["content_json"],
        }
    return out
