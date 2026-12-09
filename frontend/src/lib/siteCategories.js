// Public category catalog — mirrors backend `app/core/site_categories.py`.
export const SITE_CATEGORIES = [
  { id: 'school', label: 'Schools', hint: 'CBSE · ICSE · IB campuses' },
  { id: 'coaching', label: 'Coaching', hint: 'JEE · NEET · CUET' },
  { id: 'university', label: 'Universities', hint: 'Degrees · placements · research' },
  { id: 'digital_marketing', label: 'Digital Marketing', hint: 'Agencies & performance studios' },
  { id: 'real_estate', label: 'Real Estate', hint: 'Builders · listings · advisory' },
  { id: 'pharmacy', label: 'Pharmacy', hint: 'Stores, refills & delivery' },
  { id: 'pathology', label: 'Pathology', hint: 'Labs & home collection' },
  { id: 'tax', label: 'Tax & Accounting', hint: 'US tax · ITR · bookkeeping' },
  { id: 'it_consultancy', label: 'IT & Consultancy', hint: 'Software · cloud · consulting' },
  { id: 'gym', label: 'Gym & Fitness', hint: 'Gyms · PT · studios' },
  { id: 'hospital', label: 'Hospital & Clinic', hint: 'Departments · doctors · appointments' },
  { id: 'local', label: 'Local & Professional', hint: 'Restaurants · salons · retail · travel' },
];

export const CATEGORY_LABEL = SITE_CATEGORIES.reduce((acc, c) => {
  acc[c.id] = c.label;
  return acc;
}, {});
