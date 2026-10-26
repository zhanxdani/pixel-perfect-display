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
import { lazy, Suspense } from "react";

/*
 * A category's Lucide icon by its name (categories.icon, kebab-case), Compass
 * when there is none. Icons a tour site uses are in the page (the server
 * renders them); any other name loads on its own after the page.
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

const DynamicIcon = lazy(() =>
  import("lucide-react/dynamic").then((m) => ({ default: m.DynamicIcon })),
);

export function CategoryIcon({ name, className }: { name: string | null; className: string }) {
  const key = (name ?? "").trim().toLowerCase();
  const Known = ICONS[key];
  const fallback = <Compass aria-hidden className={className} />;
  if (Known) return <Known aria-hidden className={className} />;
  if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(key)) return fallback;
  return (
    <Suspense fallback={fallback}>
      <DynamicIcon
        name={key as never}
        aria-hidden
        className={className}
        fallback={() => fallback}
      />
    </Suspense>
  );
}
