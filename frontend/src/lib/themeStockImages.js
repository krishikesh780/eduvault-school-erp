// Curated free stock photography for AI-generated themes.
// Originally hotlinked from Pexels; now mirrored into `public/stock/` so the app
// has no third-party image dependency (Pexels can remove a photo at any time).
// DeepSeek is text-only, so images are mapped locally by category — zero API key,
// zero cost, instant load. Super Admin can still override any slot by uploading.
export const stockUrl = (id) => `/stock/pexels-${id}.webp`;

// Order matches THEME_IMAGE_SLOTS: hero, classroom, admissions, campus_life, stats_banner, enquiry
// Every photo below is a real, editorial-grade photograph (Pexels) chosen per industry,
// landscape-first for the hero slot, so previews read like a genuine client website.
const SETS = {
  school: [
    [17530401, 9159042, 8423431, 8618015, 5896843, 8500353],
    [5147366, 33415745, 31155018, 10637951, 8617938, 33591766],
  ],
  coaching: [
    [18506737, 7092339, 7128661, 5311458, 7092523, 6326377],
    [8199151, 8197534, 8199146, 5355644, 29555738, 30879378],
  ],
  university: [
    [5940844, 30105084, 39234285, 7972324, 31039030, 39289023],
    [6147143, 8197534, 5538594, 1454360, 31039051, 2982449],
  ],
  digital_marketing: [
    [6476192, 7710142, 6476808, 7693692, 34518920, 6326260],
    [6476257, 12903168, 6476255, 6192762, 577195, 3747070],
  ],
  // The platform's own SaaS landing page (Website Themes → SmartWeb Platform).
  saas: [
    [6476192, 7710142, 6476808, 7693692, 34518920, 6326260],
    [6476257, 12903168, 6476255, 6192762, 577195, 3747070],
  ],
  real_estate: [
    [8082328, 19219055, 39385164, 29012619, 18153132, 30580640],
    [16573669, 18093637, 4913326, 28456460, 40097286, 7031581],
  ],
  pharmacy: [
    [8667531, 3873150, 9629685, 8657297, 9902138, 32116001],
    [3652750, 31406904, 15831822, 33394245, 38688812, 26939096],
  ],
  pathology: [
    [7722791, 6285344, 8851634, 14829613, 8533045, 4047150],
    [9629693, 6823415, 3735705, 8851786, 9243559, 8442029],
  ],
  tax: [
    [6963053, 6927546, 6863330, 8297076, 5816300, 7654131],
    [8068654, 6863175, 7821551, 5198201, 210990, 6927599],
  ],
  gym: [
    [32695898, 3838705, 2652236, 32610333, 5878672, 16996376],
    [4716814, 13451630, 23939733, 13451904, 6551439, 8874355],
  ],
  hospital: [
    [668300, 7578797, 7335565, 7108325, 6129444, 6129152],
    [33916267, 6129242, 32115905, 8667531, 263402, 6129107],
  ],
  // Office / desk / teamwork photos — never school children.
  it_consultancy: [
    [6476192, 7710142, 6476808, 7693692, 34518920, 6326260],
    [6476257, 12903168, 6476255, 6192762, 577195, 3747070],
  ],
  // Neutral people-at-work / interior photos for a generic local business.
  factory: [
    [39662599, 5279317, 257736, 30367510, 236698, 1216589],
    [39639325, 17842834, 257736, 38831295, 10290624, 1216588],
    [27382493, 36397791, 32845682, 29842696, 8803230, 29442953],
    [39013526, 28752153, 1108101, 28929510, 10290624, 37602851],
    [32200453, 17180807, 40760513, 27102111, 585418, 585419],
  ],
  local_service: [
    [3993449, 3992874, 3065209, 3992870, 1813272, 3993444],
    [1319460, 3993467, 262978, 958545, 3992855, 3738349],
  ],
  pg: [
    [1743229, 439227, 2082087, 6585764, 90317, 1571453],
    [271624, 1454806, 271743, 1648776, 271816, 1571463],
    [2631746, 6585757, 4907191, 1329711, 279719, 4393021],
  ],
  food: [
    [5835353, 5410400, 5560763, 958545, 3935350, 1117862],
    [1640777, 1640770, 674574, 3338497, 2474661, 7625056],
    [2474661, 674574, 2474658, 1640777, 3338497, 7625056],
  ],
  professional: [
    [1216589, 1216588, 323780, 834892, 442150, 259588],
    [1571460, 2760243, 585419, 323705, 1643383, 1216589],
  ],
  local: [
    [6963053, 6927546, 6863330, 8297076, 5816300, 7654131],
    [8068654, 6863175, 7821551, 5198201, 210990, 6927599],
  ],
};

const SLOT_KEYS = ['hero_campus', 'classroom', 'admissions', 'campus_life', 'stats_banner', 'enquiry_banner'];

function hashSeed(text) {
  let h = 0;
  const s = String(text || '');
  for (let i = 0; i < s.length; i += 1) h = (h * 31 + s.charCodeAt(i)) >>> 0;
  return h;
}

/** Six stock photos for a category, deterministic per theme key. */
export function stockImageSet(category, seed = '') {
  const pool = SETS[(category || '').toLowerCase()] || SETS.school;
  const cat = (category || '').toLowerCase();
  const variantMatch = String(seed || '').match(/#(\d+)\s*$/);
  // Factory demos ship a distinct image_variant so each ready-made theme keeps its own photos.
  const index =
    cat === 'factory' && variantMatch
      ? Number(variantMatch[1]) % pool.length
      : hashSeed(seed) % pool.length;
  const ids = pool[index];
  return ids.map((id) => stockUrl(id));
}

/** Slot-keyed stock images, ready to merge with uploaded overrides. */
export function stockImageSlots(category, seed = '') {
  const urls = stockImageSet(category, seed);
  const out = {};
  SLOT_KEYS.forEach((key, i) => {
    out[key] = urls[i];
  });
  return out;
}

export { SLOT_KEYS };
