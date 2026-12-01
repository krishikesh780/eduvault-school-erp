import {
  BarChart3,
  BellRing,
  BookOpen,
  Calendar,
  CheckSquare,
  ClipboardList,
  FileText,
  Globe,
  GraduationCap,
  IndianRupee,
  LayoutDashboard,
  LayoutGrid,
  MessageSquare,
  Settings,
  Sparkles,
  Users,
} from 'lucide-react';

export const FEATURE_ICONS = {
  LayoutDashboard,
  ClipboardList,
  Users,
  CheckSquare,
  IndianRupee,
  BellRing,
  Globe,
  BookOpen,
  Calendar,
  GraduationCap,
  MessageSquare,
  BarChart3,
  Settings,
  FileText,
  LayoutGrid,
  Sparkles,
};

export function resolveFeatureIcon(name) {
  return FEATURE_ICONS[name] || LayoutGrid;
}
