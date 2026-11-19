import {
  Backpack,
  BedDouble,
  Bike,
  Binoculars,
  BriefcaseMedical,
  Camera,
  Compass,
  Fish,
  Flame,
  Flashlight,
  Footprints,
  Gift,
  Glasses,
  MountainSnow,
  Package,
  Shirt,
  Snowflake,
  Tent,
  Umbrella,
  type LucideIcon,
} from "lucide-react";

/*
 * The icons a category of «Всё для туристов» can have (docs/shop.md): the
 * database keeps the name (shop_categories.icon), the site draws the icon. An
 * unknown name is the box.
 */
export const SHOP_ICONS: Record<string, LucideIcon> = {
  tent: Tent,
  bed: BedDouble,
  backpack: Backpack,
  shirt: Shirt,
  footprints: Footprints,
  "mountain-snow": MountainSnow,
  flame: Flame,
  flashlight: Flashlight,
  snowflake: Snowflake,
  "briefcase-medical": BriefcaseMedical,
  gift: Gift,
  bike: Bike,
  compass: Compass,
  camera: Camera,
  binoculars: Binoculars,
  fish: Fish,
  umbrella: Umbrella,
  glasses: Glasses,
  package: Package,
};

export const shopIcon = (name: string | null | undefined): LucideIcon =>
  SHOP_ICONS[name ?? ""] ?? Package;

/** Russian names for the admin's icon list. */
export const SHOP_ICON_NAMES: Record<string, string> = {
  tent: "Палатка",
  bed: "Кровать",
  backpack: "Рюкзак",
  shirt: "Одежда",
  footprints: "Следы",
  "mountain-snow": "Гора",
  flame: "Огонь",
  flashlight: "Фонарь",
  snowflake: "Снежинка",
  "briefcase-medical": "Аптечка",
  gift: "Подарок",
  bike: "Велосипед",
  compass: "Компас",
  camera: "Камера",
  binoculars: "Бинокль",
  fish: "Рыба",
  umbrella: "Зонт",
  glasses: "Очки",
  package: "Коробка",
};
