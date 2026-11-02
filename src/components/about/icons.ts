import {
  Compass,
  Globe,
  Handshake,
  Heart,
  Leaf,
  Map,
  MessageCircle,
  Mountain,
  ShieldCheck,
  Sparkles,
  Star,
  Users,
  type LucideIcon,
} from "lucide-react";
import { VALUE_ICONS, type ValueIcon } from "@/lib/about";

/** The lucide icon of a value card's key (docs/about.md); an unknown key draws the first one. */
const ICONS: Record<ValueIcon, LucideIcon> = {
  sparkles: Sparkles,
  handshake: Handshake,
  "shield-check": ShieldCheck,
  mountain: Mountain,
  heart: Heart,
  map: Map,
  compass: Compass,
  users: Users,
  leaf: Leaf,
  star: Star,
  globe: Globe,
  "message-circle": MessageCircle,
};

export function valueIcon(key: string): LucideIcon {
  return ICONS[(VALUE_ICONS as readonly string[]).includes(key) ? (key as ValueIcon) : "sparkles"];
}
