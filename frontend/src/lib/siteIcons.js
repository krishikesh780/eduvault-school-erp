// Curated, named icon set for client-added sections and programme cards.
// Storing a NAME (not an SVG or an upload) means a section keeps its icon on any
// theme, in any category, and the client can swap it from a dropdown later.
import {
  Activity, Award, BadgeCheck, BarChart3, BedDouble, Bell, BookOpen, Briefcase,
  Building2, Calculator, Calendar, Camera, Car, CheckCircle2, ClipboardList, Clock,
  Cloud, Coffee, Compass, Cpu, CreditCard, Database, Dumbbell, FileText, FlaskConical,
  Gem, Gift, Globe, GraduationCap, Hammer, Handshake, Headphones, Heart, Home, KeyRound,
  Layers, Leaf, Lightbulb, Link2, Lock, Mail, MapPin, Megaphone, MessageCircle, Monitor,
  Music, Newspaper, Package, Paintbrush, Palette, PenTool, Percent, Phone, Pill, Plane,
  Printer, Rocket, Scale, Scissors, Search, Settings, Share2, ShieldCheck, ShoppingBag,
  Smartphone, Sparkles, Star, Stethoscope, Sun, Tag, Target, ThumbsUp, Ticket, TrendingUp,
  Truck, UserCheck, Users, UtensilsCrossed, Video, Wallet, Wifi, Wrench, Zap,
} from 'lucide-react';

const row = (group) => (id, label, C) => ({ id, label, group, C });

const marketing = row('Marketing');
const business = row('Business');
const care = row('Education & health');
const media = row('Media & design');
const general = row('General');

export const ICON_CATALOG = [
  marketing('megaphone', 'Megaphone', Megaphone),
  marketing('search', 'Search / SEO', Search),
  marketing('mail', 'Email', Mail),
  marketing('target', 'Target', Target),
  marketing('bar-chart', 'Chart', BarChart3),
  marketing('trending-up', 'Growth', TrendingUp),
  marketing('percent', 'Offer / %', Percent),
  marketing('share', 'Share', Share2),
  marketing('message', 'Chat / support', MessageCircle),
  marketing('thumbs-up', 'Approval', ThumbsUp),
  marketing('star', 'Star', Star),
  marketing('tag', 'Price tag', Tag),

  business('briefcase', 'Briefcase', Briefcase),
  business('building', 'Office', Building2),
  business('handshake', 'Partnership', Handshake),
  business('badge-check', 'Certified', BadgeCheck),
  business('calculator', 'Accounts', Calculator),
  business('scale', 'Legal', Scale),
  business('wallet', 'Wallet', Wallet),
  business('credit-card', 'Card payment', CreditCard),
  business('clipboard', 'Checklist', ClipboardList),
  business('file-text', 'Document', FileText),
  business('shield', 'Security', ShieldCheck),
  business('lock', 'Lock', Lock),
  business('key', 'Access', KeyRound),

  care('graduation-cap', 'Graduation', GraduationCap),
  care('book-open', 'Book', BookOpen),
  care('award', 'Award', Award),
  care('users', 'Students / team', Users),
  care('user-check', 'Verified person', UserCheck),
  care('stethoscope', 'Clinic', Stethoscope),
  care('pill', 'Pharmacy', Pill),
  care('flask', 'Lab / research', FlaskConical),
  care('dumbbell', 'Fitness', Dumbbell),
  care('heart', 'Care', Heart),

  media('palette', 'Palette', Palette),
  media('pen-tool', 'Design', PenTool),
  media('paintbrush', 'Creative', Paintbrush),
  media('camera', 'Photo', Camera),
  media('video', 'Video', Video),
  media('music', 'Music', Music),
  media('monitor', 'Screen', Monitor),
  media('sparkles', 'Sparkle', Sparkles),
  media('layers', 'Layers', Layers),
  media('printer', 'Print', Printer),
  media('newspaper', 'Press', Newspaper),

  general('rocket', 'Launch', Rocket),
  general('lightbulb', 'Idea', Lightbulb),
  general('globe', 'Global', Globe),
  general('phone', 'Call', Phone),
  general('map-pin', 'Location', MapPin),
  general('clock', 'Timing', Clock),
  general('calendar', 'Calendar', Calendar),
  general('bell', 'Alerts', Bell),
  general('gift', 'Reward', Gift),
  general('ticket', 'Event', Ticket),
  general('plane', 'Travel', Plane),
  general('truck', 'Delivery', Truck),
  general('package', 'Package', Package),
  general('shopping-bag', 'Retail', ShoppingBag),
  general('home', 'Home', Home),
  general('car', 'Vehicle', Car),
  general('scissors', 'Salon', Scissors),
  general('utensils', 'Food', UtensilsCrossed),
  general('coffee', 'Café', Coffee),
  general('bed', 'Stay', BedDouble),
  general('hammer', 'Repair', Hammer),
  general('leaf', 'Eco', Leaf),
  general('sun', 'Wellness', Sun),
  general('wifi', 'Online', Wifi),
  general('headphones', 'Podcast', Headphones),
  general('activity', 'Analytics', Activity),
  general('cpu', 'Technology', Cpu),
  general('database', 'Data', Database),
  general('cloud', 'Cloud', Cloud),
  general('smartphone', 'Mobile', Smartphone),
  general('zap', 'Fast', Zap),
  general('settings', 'Settings', Settings),
  general('wrench', 'Tools', Wrench),
  general('compass', 'Direction', Compass),
  general('gem', 'Premium', Gem),
  general('link', 'Link', Link2),
  general('check', 'Done', CheckCircle2),
];

export const ICON_NAMES = ICON_CATALOG.map((i) => i.id);

export const ICON_GROUPS = ICON_CATALOG.reduce((acc, icon) => {
  const group = acc.find((g) => g.name === icon.group);
  if (group) group.icons.push(icon);
  else acc.push({ name: icon.group, icons: [icon] });
  return acc;
}, []);

const BY_ID = new Map(ICON_CATALOG.map((i) => [i.id, i]));

export const iconLabel = (id) => BY_ID.get(String(id || ''))?.id || '';

/** Resolve a saved icon NAME to its lucide component (null when unknown). */
export function getIcon(name) {
  return BY_ID.get(String(name || '').toLowerCase())?.C || null;
}

/**
 * Category-native icon SET so a row of four cards never repeats one glyph.
 * Index-based, so the 1st programme gets the 1st icon, and so on.
 */
const CATEGORY_ICON_SETS = {
  digital_marketing: ['megaphone', 'search', 'mail', 'palette', 'trending-up', 'video'],
  marketing: ['megaphone', 'target', 'search', 'palette'],
  tax: ['calculator', 'file-text', 'scale', 'shield'],
  real_estate: ['home', 'building', 'map-pin', 'key'],
  pharmacy: ['pill', 'stethoscope', 'shield', 'tag'],
  pathology: ['flask', 'activity', 'file-text', 'clock'],
  gym: ['dumbbell', 'heart', 'users', 'calendar'],
  hospital: ['stethoscope', 'heart', 'activity', 'shield'],
  it_consultancy: ['cpu', 'database', 'cloud', 'shield'],
  factory: ['settings', 'shield', 'package', 'truck'],
  local_service: ['scissors', 'sparkles', 'heart', 'calendar'],
  pg: ['home', 'key', 'users', 'shield'],
  food: ['utensils', 'clock', 'truck', 'star'],
  professional: ['hammer', 'wrench', 'camera', 'handshake'],
  local: ['shopping-bag', 'clock', 'tag', 'handshake'],
  school: ['book-open', 'graduation-cap', 'award', 'users'],
  coaching: ['target', 'book-open', 'award', 'users'],
  university: ['graduation-cap', 'book-open', 'flask', 'globe'],
  agency: ['rocket', 'pen-tool', 'bar-chart', 'handshake'],
  salon: ['scissors', 'sparkles', 'heart', 'calendar'],
  restaurant: ['utensils', 'coffee', 'star', 'truck'],
};
const GENERIC_SET = ['star', 'target', 'rocket', 'heart', 'globe', 'sparkles'];

export function categoryIconName(category, index = 0) {
  const set = CATEGORY_ICON_SETS[String(category || '').toLowerCase()] || GENERIC_SET;
  return set[index % set.length];
}

/** First unused name from the category set — used when a new card is added. */
export function nextIconName(category, used = []) {
  const set = CATEGORY_ICON_SETS[String(category || '').toLowerCase()] || GENERIC_SET;
  const taken = new Set((used || []).map((v) => String(v || '')));
  return set.find((id) => !taken.has(id)) || set[(used || []).length % set.length];
}
