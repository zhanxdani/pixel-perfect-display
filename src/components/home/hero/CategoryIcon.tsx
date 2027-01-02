import {
  Backpack,
  Bike,
  Binoculars,
  Bird,
  CableCar,
  Camera,
  Car,
  Caravan,
  Castle,
  Compass,
  CookingPot,
  Droplets,
  Fish,
  Flame,
  Flower2,
  Footprints,
  Kayak,
  Landmark,
  Leaf,
  Map,
  MapPin,
  Motorbike,
  Mountain,
  MountainSnow,
  Music,
  Palette,
  PawPrint,
  Plane,
  Route,
  Sailboat,
  Snowflake,
  Sun,
  Sunrise,
  Tent,
  TentTree,
  TreePine,
  Trees,
  Users,
  Utensils,
  Waves,
  Wind,
  type LucideIcon,
} from "lucide-react";
import { useCallback } from "react";
import { useOwnPart } from "@/hooks/use-page-part";

/*
 * A category's Lucide icon by its name (categories.icon, kebab-case), Compass
 * when there is none. Icons a tour site uses are in the page (the server
 * renders them); any other name loads on its own after the page: Compass until
 * then, and when it does not come.
 */

const ICONS: Record<string, LucideIcon> = {
  backpack: Backpack,
  bike: Bike,
  binoculars: Binoculars,
  bird: Bird,
  "cable-car": CableCar,
  camera: Camera,
  car: Car,
  caravan: Caravan,
  castle: Castle,
  compass: Compass,
  "cooking-pot": CookingPot,
  droplets: Droplets,
  fish: Fish,
  flame: Flame,
  "flower-2": Flower2,
  footprints: Footprints,
  kayak: Kayak,
  landmark: Landmark,
  leaf: Leaf,
  map: Map,
  "map-pin": MapPin,
  motorbike: Motorbike,
  mountain: Mountain,
  "mountain-snow": MountainSnow,
  music: Music,
  palette: Palette,
  "paw-print": PawPrint,
  plane: Plane,
  route: Route,
  sailboat: Sailboat,
  snowflake: Snowflake,
  sun: Sun,
  sunrise: Sunrise,
  tent: Tent,
  "tent-tree": TentTree,
  "tree-pine": TreePine,
  trees: Trees,
  users: Users,
  utensils: Utensils,
  waves: Waves,
  wind: Wind,
};

/**
 * Not Lucide's own DynamicIcon: it asks for the icon's file by itself, and a
 * file that did not come would reload the page. Only the list of the files is
 * taken: asked for from «lucide-react/dynamic», the build cuts the site's main
 * file into pieces and the first load grows by 17 KB (scripts/first-load.mjs).
 */
async function loadIcon(name: string): Promise<LucideIcon> {
  const files = (await import("lucide-react/dynamicIconImports")).default;
  const load = (files as Record<string, () => Promise<{ default: LucideIcon }>>)[name];
  if (!load) throw new Error(`No such Lucide icon: ${name}`);
  return (await load()).default;
}

/** Any Lucide icon by its name; `instead` until it comes, and when it does not. */
export function RareIcon({
  name,
  className,
  instead: Instead,
}: {
  name: string;
  className: string;
  instead?: LucideIcon;
}) {
  const { Part } = useOwnPart(useCallback(() => loadIcon(name), [name]));
  const Icon = Part ?? Instead;
  return Icon ? <Icon aria-hidden className={className} /> : null;
}

export function CategoryIcon({ name, className }: { name: string | null; className: string }) {
  const key = (name ?? "").trim().toLowerCase();
  const Known = ICONS[key];
  if (Known) return <Known aria-hidden className={className} />;
  if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(key)) return <Compass aria-hidden className={className} />;
  return <RareIcon key={key} name={key} className={className} instead={Compass} />;
}
