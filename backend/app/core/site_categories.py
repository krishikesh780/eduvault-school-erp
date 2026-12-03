"""Industry categories for SmartWeb (schools, coaching, universities, agencies…).

Single source of truth for:
- the category pickers in Super Admin (AI theme designer, client control)
- the categorized Design Portfolio on the public landing page
- the shipped starter themes (4 production-ready designs per category)

Each starter theme is a full `layout_spec` + demo `content` payload, so it renders
through `GenericThemeView` with zero React changes and can be previewed without a
real client (see `GET /public/theme-samples/{key}`).
"""

from __future__ import annotations

from typing import Any, Dict, List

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
]

CATEGORY_KEYS = tuple(c["key"] for c in CATEGORIES)

CATEGORY_BY_KEY: Dict[str, Dict[str, str]] = {c["key"]: c for c in CATEGORIES}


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
        "brand": "Aarogya Multispeciality Hospital",
        "tagline": "Expert care, close to home",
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
    "gym": "Claim a free trial session",
    "hospital": "Book an appointment",
}

for _key, _copy in CATEGORY_COPY.items():
    _copy["sections_titles"].setdefault("contact", "Get in touch")
    _copy["sections_titles"].setdefault("admissions", ADMISSION_CTA[_key])


VARIANTS: Dict[str, List[Dict[str, Any]]] = {
    "school": [
        {"key": "school-heritage", "name": "Heritage Green", "layout": "emerald", "primary": "#0b5d3b", "accent": "#f0c14b", "font": "classic", "density": "airy", "card": "soft", "hero": "full-image", "sections": ["hero", "trust-stats", "about", "programmes", "gallery", "testimonials", "faq", "contact"], "tagline": "Where curiosity becomes character"},
        {"key": "school-legacy", "name": "Legacy Crimson", "layout": "crimson", "primary": "#8a0f2a", "accent": "#f2b544", "font": "editorial", "density": "balanced", "card": "sharp", "hero": "split", "sections": ["hero", "about", "programmes", "trust-stats", "gallery", "faq", "admissions", "contact"], "tagline": "A legacy of confident learners"},
        {"key": "school-navy", "name": "Institutional Navy", "layout": "royal", "primary": "#0f2f57", "accent": "#e08a3c", "font": "modern", "density": "balanced", "card": "soft", "hero": "gradient", "sections": ["hero", "trust-stats", "programmes", "about", "gallery", "testimonials", "admissions", "contact"], "tagline": "Excellence, structured for every child"},
        {"key": "school-portal", "name": "Campus Portal", "layout": "indigo", "primary": "#0b3c63", "accent": "#b91c1c", "font": "geometric", "density": "compact", "card": "glass", "hero": "minimal", "sections": ["hero", "about", "programmes", "gallery", "faq", "contact"], "tagline": "One campus. Every opportunity."},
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
    ],
}


def _design(variant: Dict[str, Any]) -> Dict[str, Any]:
    return {
        "layout": variant["layout"],
        "hero_style": variant["hero"],
        "nav_style": "topbar",
        "card_style": variant["card"],
        "density": variant["density"],
        "font_pair": variant["font"],
        "radius": 8 if variant["card"] == "sharp" else 18 if variant["card"] == "soft" else 24,
        "image_variant": 0,
        "sections": variant["sections"],
        "colors": {
            "primary": variant["primary"],
            "accent": variant["accent"],
            "surface": "#ffffff",
            "ink": "#0f172a",
        },
    }


def _content(category: str, variant: Dict[str, Any]) -> Dict[str, Any]:
    copy = CATEGORY_COPY[category]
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
        "section_titles": copy.get("sections_titles", {}),
        "stats": copy["stats"],
        "programmes": copy["programmes"],
        "highlights": copy["highlights"],
        "faqs": copy["faqs"],
        "contact": copy["contact"],
        "footer_note": copy["footer_note"],
    }
    return content


def seed_theme_rows() -> List[Dict[str, Any]]:
    """Four ready-to-ship theme rows per category (28 designs)."""
    rows: List[Dict[str, Any]] = []
    for cat_index, cat in enumerate(CATEGORIES):
        key = cat["key"]
        copy = CATEGORY_COPY[key]
        for v_index, variant in enumerate(VARIANTS[key]):
            rows.append(
                {
                    "theme_key": variant["key"],
                    "label": variant["name"],
                    "tag": cat["short"],
                    "layout": variant["layout"],
                    "swatch": variant["primary"],
                    "accent": variant["accent"],
                    "image": "",
                    "description": f"{copy['tagline']} — {cat['short']} design.",
                    "category": key,
                    "source": "manual",
                    "layout_spec_json": _design(variant),
                    "content_json": _content(key, variant),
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
