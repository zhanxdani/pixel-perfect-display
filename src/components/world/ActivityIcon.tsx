import {
  Baby,
  Binoculars,
  Briefcase,
  Compass,
  Fish,
  FerrisWheel,
  GraduationCap,
  Heart,
  HeartPulse,
  Landmark,
  MoonStar,
  MountainSnow,
  Music,
  Ship,
  ShoppingBag,
  Trees,
  TreePalm,
  Trophy,
  UtensilsCrossed,
  type LucideIcon,
} from "lucide-react";
import { cn } from "@/lib/utils";
import type { ActivityIconKey } from "@/lib/world";

/**
 * Icons of the activities (travel_activities.icon, docs/world-tours.md;
 * the keys — ACTIVITY_ICON_KEYS in src/lib/world.ts). An unknown key or an
 * operator's own activity gets the compass.
 */
const ICONS: Record<ActivityIconKey, LucideIcon> = {
  beach: TreePalm,
  sightseeing: Landmark,
  shopping: ShoppingBag,
  food: UtensilsCrossed,
  ski: MountainSnow,
  diving: Fish,
  safari: Binoculars,
  cruise: Ship,
  "theme-parks": FerrisWheel,
  kids: Baby,
  honeymoon: Heart,
  wellness: HeartPulse,
  pilgrimage: MoonStar,
  study: GraduationCap,
  business: Briefcase,
  festivals: Music,
  nature: Trees,
  sports: Trophy,
  other: Compass,
};

export function ActivityIcon({ icon, className }: { icon: string | null; className?: string }) {
  const Icon = (icon && ICONS[icon as ActivityIconKey]) || Compass;
  return <Icon aria-hidden className={cn("h-4 w-4 shrink-0", className)} />;
}
