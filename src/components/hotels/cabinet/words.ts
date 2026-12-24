import { count, UNITS } from "@/i18n";
import staffTexts from "@/i18n/staffTexts";
import { formatBookingDate, parseISODate } from "@/lib/booking";
import type { PriceBasis } from "@/lib/hotelCabinet";
import { formatPrice } from "@/lib/organizer";
import { plural } from "@/lib/tours";

/** The cabinet is Russian only: its counted words. */
export const nightsRu = (n: number) => count("ru", n, UNITS.night);
export const placesRu = (n: number) => count("ru", n, UNITS.seat);
export const guestsRu = (n: number) => `${n} ${plural(n, "гость", "гостя", "гостей")}`;
/** «до 1 гостя», «до 4 гостей». */
export const upToGuestsRu = (n: number) =>
  `${staffTexts.hotelCabinet.units.upTo.replace("{n}", String(n))} ${plural(n, "гостя", "гостей", "гостей")}`;

export const som = (price: number) =>
  staffTexts.hotelCabinet.som.replace("{price}", formatPrice(price));
/** «1 200 сом за место», «300 сом с человека». */
export const somPer = (price: number, basis: PriceBasis) =>
  `${som(price)} ${staffTexts.hotelCabinet.priceBasis[basis]}`;

const dayMonth = new Intl.DateTimeFormat("ru-RU", { day: "numeric", month: "long" });
export const dayRu = (iso: string) => dayMonth.format(parseISODate(iso));
/** «3 февраля — 5 февраля 2027», one day: «3 февраля 2027». */
export const rangeRu = (from: string, to: string) =>
  from === to ? formatBookingDate(from) : `${dayRu(from)} — ${formatBookingDate(to)}`;
/** «3 вида мест»: how many different things a property rents out. */
export const placesOfRu = (n: number) => `${n} ${plural(n, "вид мест", "вида мест", "видов мест")}`;
