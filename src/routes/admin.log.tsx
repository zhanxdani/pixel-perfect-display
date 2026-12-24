import { createFileRoute, Link } from "@tanstack/react-router";
import {
  AdminPageHeader,
  DateField,
  FilterBar,
  Pager,
  SelectField,
  TableMessage,
  table,
} from "@/components/admin/AdminUi";
import type { HotelsAdminSearch } from "@/components/admin/hotels/search";
import { ErrorBlock } from "@/components/LoadingBlock";
import type { Json } from "@/integrations/supabase/types";
import ru from "@/i18n/ru";
import staffTexts from "@/i18n/staffTexts";
import {
  formatDateTime,
  PAGE_SIZE,
  useAuditAdmins,
  useAuditLog,
  type AuditEntry,
} from "@/lib/admin";
import { useRegions } from "@/lib/organizer";
import { cn } from "@/lib/utils";
import { TableSkeleton } from "@/components/Skeletons";
import { noindex } from "@/lib/seo";

type Search = { admin?: string; action?: string; from?: string; to?: string; page?: number };

const t = staffTexts.admin.log;
const actionLabels: Record<string, string> = t.actions;
const groupLabels: Record<string, string> = t.groups;
const entityLabels: Record<string, string> = { ...t.groups, ...t.entities };
const isDay = (v: unknown): v is string => typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v);

/** Entity groups first ("tour" matches every tour.* action), then single actions. */
const actionOptions = [
  ...Object.entries(groupLabels).map(([value, label]) => ({ value, label: `${label}: все` })),
  ...Object.entries(actionLabels).map(([value, label]) => ({ value, label })),
];

export const Route = createFileRoute("/admin/log")({
  head: () => ({ meta: [noindex()] }),
  validateSearch: (s: Record<string, unknown>): Search => ({
    ...(typeof s["admin"] === "string" && s["admin"] ? { admin: s["admin"] } : {}),
    ...(typeof s["action"] === "string" && /^[a-z_]+(\.[a-z_]+)*$/.test(s["action"])
      ? { action: s["action"] }
      : {}),
    ...(isDay(s["from"]) ? { from: s["from"] } : {}),
    ...(isDay(s["to"]) ? { to: s["to"] } : {}),
    ...(typeof s["page"] === "number" && s["page"] > 1 ? { page: Math.floor(s["page"]) } : {}),
  }),
  component: LogPage,
});

function LogPage() {
  const { action, ...rest } = Route.useSearch();
  // An action the log does not have (an old link) is no filter.
  const search: Search =
    action && actionOptions.some((o) => o.value === action) ? { ...rest, action } : rest;
  const navigate = Route.useNavigate();
  const page = search.page ?? 1;
  const log = useAuditLog(search);
  const admins = useAuditAdmins();
  // Actors who are moderators (and not admins): a mark next to their name.
  const moderators = new Set(
    (admins.data ?? []).filter((a) => a.is_moderator && !a.is_admin).map((a) => a.id),
  );

  const set = (patch: Partial<Record<keyof Search, string | number | undefined>>) =>
    void navigate({
      search: (prev) => {
        const merged = { ...prev, page: undefined, ...patch };
        const next: Search = {};
        if (merged.admin) next.admin = String(merged.admin);
        if (merged.action) next.action = String(merged.action);
        if (merged.from) next.from = String(merged.from);
        if (merged.to) next.to = String(merged.to);
        if (typeof merged.page === "number" && merged.page > 1) next.page = merged.page;
        return next;
      },
      replace: true,
    });

  const filtered = !!(search.admin || search.action || search.from || search.to);

  return (
    <div>
      <AdminPageHeader title={t.title} count={log.data?.total} />
      <FilterBar>
        <SelectField
          label={t.columns.admin}
          value={search.admin}
          onChange={(admin) => set({ admin })}
          allLabel={t.allAdmins}
          options={(admins.data ?? []).map((a) => ({
            value: a.id,
            label: `${a.name || a.email || a.id.slice(0, 8)}${a.is_moderator && !a.is_admin ? ` (${t.moderatorMark})` : ""}`,
          }))}
          className="w-[calc(50%-4px)] sm:w-56"
        />
        <SelectField
          label={t.columns.action}
          value={search.action}
          onChange={(action) => set({ action })}
          allLabel={t.allActions}
          options={actionOptions}
          className="w-[calc(50%-4px)] sm:w-64"
        />
        <DateField label={t.dateFrom} value={search.from} onChange={(from) => set({ from })} />
        <DateField label={t.dateTo} value={search.to} onChange={(to) => set({ to })} />
        {filtered ? (
          <button
            type="button"
            onClick={() => void navigate({ search: {}, replace: true })}
            className="h-11 lg:h-10 px-2 text-[14px] font-semibold text-primary hover:underline"
          >
            {staffTexts.admin.table.reset}
          </button>
        ) : null}
      </FilterBar>

      {log.isPending ? (
        <TableSkeleton />
      ) : log.isError ? (
        <ErrorBlock onRetry={() => void log.refetch()} />
      ) : (
        <>
          <div className={cn(table.wrap, log.isPlaceholderData && "opacity-60")}>
            <table className={table.table}>
              <thead>
                <tr>
                  <th className={table.th}>{t.columns.time}</th>
                  <th className={table.th}>{t.columns.admin}</th>
                  <th className={table.th}>{t.columns.action}</th>
                  <th className={table.th}>{t.columns.object}</th>
                  <th className={table.th}>{t.columns.changes}</th>
                </tr>
              </thead>
              <tbody>
                {log.data.rows.length === 0 ? (
                  <TableMessage colSpan={5}>{staffTexts.admin.table.empty}</TableMessage>
                ) : (
                  log.data.rows.map((e) => (
                    <tr key={e.id} className={table.row}>
                      <td className={cn(table.td, "whitespace-nowrap text-muted-foreground")}>
                        {formatDateTime(e.created_at)}
                      </td>
                      <td className={table.td}>
                        <p className="whitespace-nowrap font-semibold text-foreground">
                          {e.admin_name || e.admin_email || "—"}
                          {moderators.has(e.admin_id ?? "") ? (
                            <span className="ml-1.5 rounded-full bg-secondary px-1.5 py-0.5 text-[11px] font-semibold text-primary">
                              {t.moderatorMark}
                            </span>
                          ) : null}
                        </p>
                        {e.admin_name && e.admin_email ? (
                          <p className="text-[13px] text-muted-foreground">{e.admin_email}</p>
                        ) : null}
                      </td>
                      <td className={cn(table.td, "whitespace-nowrap")}>
                        {actionLabels[e.action] ?? e.action}
                      </td>
                      <td className={table.td}>
                        <EntityCell entry={e} />
                      </td>
                      <td className={table.td}>
                        <Changes entry={e} />
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
          <Pager
            page={page}
            total={log.data.total}
            pageSize={PAGE_SIZE}
            rows={log.data.rows.length}
            onPage={(p) => set({ page: p })}
          />
        </>
      )}
    </div>
  );
}

/** A hero background has no name: its description stands in, also once it is deleted. */
function heroMediaLabel(e: AuditEntry): string | null {
  if (e.entity !== "site_hero_media") return null;
  const alt = asObject(e.new_value)["alt_ru"] ?? asObject(e.old_value)["alt_ru"];
  return typeof alt === "string" && alt ? alt : null;
}

/**
 * A partner (docs/partners.md): its name as the entry recorded it; a reorder
 * concerns the whole row.
 */
function partnerLabel(e: AuditEntry): string | null {
  if (e.entity !== "partner") return null;
  if (e.action === "partner.reorder") return staffTexts.admin.partners.order;
  const name = asObject(e.new_value)["name"] ?? asObject(e.old_value)["name"];
  return typeof name === "string" && name ? name : null;
}

/**
 * «Отели» (docs/hotels-plan.md, О4): the name of an owner or the title of a
 * property when the entry has it, otherwise the way to the section. A deleted
 * property has its title too.
 */
const hotelTabs: Record<string, HotelsAdminSearch> = {
  hotel_application: { status: "all" },
  hotel_host: { tab: "hosts" },
  hotel: { tab: "items", status: "all" },
  hotel_unit: { tab: "items", status: "all" },
  hotel_request: { tab: "requests", status: "all" },
  hotel_review: { tab: "reports", status: "all" },
  hotel_review_report: { tab: "reports", status: "all" },
};
function hotelLabel(e: AuditEntry): string | null {
  if (!hotelTabs[e.entity]) return null;
  const [before, after] = [asObject(e.old_value), asObject(e.new_value)];
  const name = after["title"] ?? before["title"] ?? after["name"] ?? before["name"];
  return typeof name === "string" && name ? name : null;
}

function EntityCell({ entry: e }: { entry: AuditEntry }) {
  const own = e.entity_label || heroMediaLabel(e) || partnerLabel(e) || hotelLabel(e);
  const label = own || t.deletedObject;
  return (
    <div className="min-w-[160px] max-w-[280px]">
      <p className="text-[12px] font-semibold uppercase tracking-wide text-muted-foreground">
        {entityLabels[e.entity] ?? e.entity}
      </p>
      {e.entity === "tour" && e.entity_id && e.entity_label ? (
        <Link
          to="/admin/tours/$tourId"
          params={{ tourId: e.entity_id }}
          className="line-clamp-2 text-foreground hover:text-primary"
        >
          {label}
        </Link>
      ) : e.entity === "contest" && e.entity_id && e.entity_label ? (
        <Link
          to="/admin/contests/$contestId"
          params={{ contestId: e.entity_id }}
          className="line-clamp-2 text-foreground hover:text-primary"
        >
          {label}
        </Link>
      ) : e.entity === "profile" && e.entity_id ? (
        // Experience changed by hand (xp.adjust, xp.reverse, xp.restrict): the person's card.
        <Link
          to="/admin/users"
          search={{ card: e.entity_id }}
          className="line-clamp-2 text-foreground hover:text-primary"
        >
          {own || t.openCard}
        </Link>
      ) : e.entity === "xp_settings" ? (
        <Link to="/admin/xp/settings" className="line-clamp-2 text-foreground hover:text-primary">
          {t.openSettings}
        </Link>
      ) : hotelTabs[e.entity] ? (
        <Link
          to="/admin/hotels"
          search={
            e.entity === "hotel_host" && e.entity_id ? { host: e.entity_id } : hotelTabs[e.entity]!
          }
          className="line-clamp-2 text-foreground hover:text-primary"
        >
          {own || t.openHotels}
        </Link>
      ) : (
        <p className={cn("line-clamp-2", own ? "text-foreground" : "text-muted-foreground")}>
          {label}
        </p>
      )}
    </div>
  );
}

/* ---------------- Changes ---------------- */

const fieldLabels: Record<string, string> = {
  status: "статус",
  reason: "причина",
  // The reasons of a rejection (docs/moderators.md, «Причины отказа»).
  codes: "причины отказа",
  comment: "комментарий",
  role: "роль",
  is_admin: "администратор",
  is_moderator: "модератор",
  can_edit_tours: "правка туров",
  deleted: "удалён",
  edited_after_review: "изменён после модерации",
  name_ru: "название",
  name_en: "название (en)",
  icon: "иконка",
  sort_order: "порядок",
  is_active: "активна",
  // «Топ-выбор» and golden categories (docs/top-picks.md).
  is_gold: "золото",
  gold_until: "золото до",
  is_top_pick: "Топ-выбор",
  top_pick_until: "Топ-выбор до",
  // «Вокруг света» (docs/world-tours.md).
  name_ky: "название (ky)",
  emoji: "значок",
  countries: "страны",
  continents: "части света",
  activities: "активности",
  flight: "с перелётом",
  all_inclusive: "всё включено",
  country: "страна",
  popular: "место в подсказках",
  from_custom: "свой город",
  moved_stops: "мест в маршрутах",
  custom_city: "свой город",
  custom_activity: "своя активность",
  synonyms: "синонимы",
  region_id: "регион",
  review_id: "отзыв",
  is_pinned: "закреплена",
  jury_score: "оценка жюри",
  count: "лайков",
  entries_open_at: "начало приёма",
  voting_close_at: "конец голосования",
  contests_banned_until: "конкурсы закрыты до",
  // Hero backgrounds and category photos (docs/living-home.md).
  kind: "тип",
  image_url: "фото",
  mobile_image_url: "фото для телефона",
  video_mp4_url: "видео",
  video_webm_url: "видео WebM",
  poster_url: "обложка",
  alt_ru: "описание",
  alt_en: "описание (en)",
  place_label_ru: "место",
  place_label_en: "место (en)",
  place_href: "ссылка места",
  focal_x: "фокус по горизонтали, %",
  focal_y: "фокус по вертикали, %",
  cover_url: "фото",
  cover_alt_ru: "описание фото",
  cover_alt_en: "описание фото (en)",
  cover_focal_x: "фокус по горизонтали, %",
  cover_focal_y: "фокус по вертикали, %",
  // Partners (docs/partners.md).
  name: "название",
  logo_url: "логотип",
  description_ru: "описание",
  description_en: "описание (en)",
  description_ky: "описание (ky)",
  website_url: "сайт",
  instagram_url: "Instagram",
  telegram_url: "Telegram",
  order: "порядок",
};
/** «Отели»: whole rows are recorded when the team works for an owner. */
const hotelFields: Record<string, string> = {
  name: "имя",
  whatsapp: "WhatsApp",
  region_id: "область",
  account: "аккаунт",
  kind: "вид",
  title: "название",
  title_en: "название (en)",
  title_ky: "название (ky)",
  description: "описание",
  description_en: "описание (en)",
  description_ky: "описание (ky)",
  place: "место",
  address: "адрес",
  lat: "широта",
  lng: "долгота",
  photos: "фото",
  amenities: "удобства",
  check_in_time: "заезд с",
  check_out_time: "выезд до",
  kids_ok: "с детьми",
  pets_ok: "с животными",
  rules: "правила",
  season_months: "месяцы работы",
  is_active: "показывается",
  quantity: "мест",
  max_guests: "гостей на место",
  min_nights: "ночей не меньше",
  price: "цена, сом",
  price_basis: "цена за",
  meals: "питание",
  starts_on: "с",
  ends_on: "по",
  days: "ночи",
  message: "ответ гостю",
  reply: "ответ",
};
/** The same field reads differently on some objects. */
const entityFieldLabels: Record<string, Record<string, string>> = {
  partner: { is_active: "на сайте", sort_order: "место в ленте" },
  ...Object.fromEntries(Object.keys(hotelTabs).map((entity) => [entity, hotelFields])),
  hotel_host: { ...hotelFields, is_active: "кабинет включён" },
};
const ignored = new Set([
  "id",
  "created_at",
  "updated_at",
  "slug",
  "country_code",
  "review_id",
  // Contest actions: ids and the full results are not readable in a table cell.
  "user_id",
  "entry_id",
  "results",
  "manual",
  "created_by",
  "is_demo",
  "previous_id",
]);
/** What a whole row of «Отели» holds besides what the team has changed. */
const hotelIgnored = new Set([
  "host_id",
  "hotel_id",
  "unit_id",
  "location_id",
  "is_sample",
  "sort_order",
  "blocked_off",
  "rating_avg",
  "rating_count",
  "reject_reason",
  "submitted_at",
  "reviewed_at",
  "reviewed_by",
  "published_at",
]);

/** Status and role values read differently per object: «Отклонён» тур, «Отклонена» заявка. */
const valueLabels: Record<string, Record<string, string>> = {
  tour: {
    ...staffTexts.admin.tourStatuses,
    ...Object.fromEntries(
      Object.entries(ru.tourEditor.rejection.reasons).map(([code, r]) => [code, r.title]),
    ),
  },
  booking: ru.booking.status,
  user: { ...staffTexts.admin.roles, ...staffTexts.admin.userStatuses },
  review: staffTexts.admin.reviews.reviewStatuses,
  report: { ...staffTexts.admin.reviews.reportStatuses, ...ru.reviews.reportReasons },
  contest: staffTexts.admin.contests.statuses,
  contest_entry: staffTexts.admin.contests.entryStatuses,
  contest_comment: staffTexts.admin.contests.commentStatuses,
  site_hero_media: staffTexts.admin.home.kinds,
  hotel_application: staffTexts.admin.hotels.applications.status,
  hotel: { ...staffTexts.hotelCabinet.status, ...ru.hotels.kinds, ...ru.hotels.amenities },
  hotel_unit: {
    ...ru.hotels.unitKinds,
    ...ru.hotels.meals,
    ...ru.hotels.amenities,
    ...staffTexts.hotelCabinet.priceBasis,
  },
  hotel_request: staffTexts.hotelCabinet.requests.status,
  hotel_review: staffTexts.admin.reviews.reviewStatuses,
  hotel_review_report: {
    ...staffTexts.admin.hotels.reports.status,
    ...staffTexts.admin.hotels.reports.reasons,
  },
};

function show(v: Json | undefined, labels: Record<string, string> = {}): string {
  if (v === null || v === undefined || v === "") return "—";
  if (typeof v === "boolean") return v ? "да" : "нет";
  if (Array.isArray(v)) return v.length ? v.map((x) => show(x, labels)).join(", ") : "—";
  if (typeof v === "string") return labels[v] ?? v;
  if (typeof v === "number") return String(v);
  return JSON.stringify(v);
}

/** Links people follow (a partner's site and pages): shown whole. */
const linkKeys = new Set(["website_url", "instagram_url", "telegram_url"]);

/** A file (…_url): its name is enough, «…/site-media/hero/1f2e….jpg» → «1f2e….jpg». */
function showValue(key: string, v: Json | undefined, labels: Record<string, string>): string {
  if (key.endsWith("_url") && !linkKeys.has(key) && typeof v === "string" && v)
    return v.split("?")[0]!.split("/").pop() || v;
  // Photos of «Отели» are whole addresses: how many there are says enough.
  if (key === "photos" && Array.isArray(v)) return String(v.length);
  return show(v, labels);
}

const asObject = (v: Json | null): Record<string, Json | undefined> =>
  v && typeof v === "object" && !Array.isArray(v) ? v : {};

/**
 * «Отели»: an account and a region are ids in the row, photos are addresses.
 * They are put in words here, so that a change of any of them can be read.
 */
function readable(e: AuditEntry, regionName: (id: string) => string | undefined) {
  const before = { ...asObject(e.old_value) };
  const after = { ...asObject(e.new_value) };
  if (!(e.entity in hotelTabs)) return [before, after] as const;
  const [was, is] = [before["user_id"], after["user_id"]];
  for (const row of [before, after]) {
    if (e.entity === "hotel_host" && "user_id" in row)
      row["account"] = row["user_id"] ? "привязан" : "нет";
    const region = row["region_id"];
    if (typeof region === "string") row["region_id"] = regionName(region) ?? region.slice(0, 8);
  }
  if (was && is && was !== is) after["account"] = "привязан другой";
  const [old, now] = [before["photos"], after["photos"]];
  if (Array.isArray(old) && Array.isArray(now) && JSON.stringify(old) !== JSON.stringify(now)) {
    before["photos"] = String(old.length);
    after["photos"] = old.length === now.length ? `${now.length}, другие` : String(now.length);
  }
  return [before, after] as const;
}

/** Only what changed: "статус: Опубликован → Скрыт", "причина: …". */
function Changes({ entry: e }: { entry: AuditEntry }) {
  const regions = useRegions().data;
  const [before, after] = readable(e, (id) => regions?.find((r) => r.id === id)?.name_ru);
  const created = e.old_value === null;
  const labels = valueLabels[e.entity] ?? {};
  const hotels = e.entity in hotelTabs;
  // A decision on «Отели» keeps what it was about («имя», «место») beside the
  // old status only: that is not a change, it is shown as it is.
  const kept = (k: string) => hotels && e.new_value !== null && k in before && !(k in after);
  const keys = [...new Set([...Object.keys(before), ...Object.keys(after)])].filter(
    (k) =>
      !ignored.has(k) &&
      !(hotels && (hotelIgnored.has(k) || (before[k] ?? after[k] ?? null) === null)) &&
      JSON.stringify(before[k]) !== JSON.stringify(after[k]),
  );
  if (keys.length === 0) return <span className="text-muted-foreground">—</span>;
  return (
    <ul className="flex min-w-[200px] max-w-[380px] flex-col gap-0.5 text-[13px]">
      {keys.map((k) => (
        <li key={k}>
          <span className="text-muted-foreground">
            {entityFieldLabels[e.entity]?.[k] ?? fieldLabels[k] ?? k}:{" "}
          </span>
          {!created && k in before && !kept(k) ? (
            <>
              <span className="text-muted-foreground line-through decoration-1">
                {showValue(k, before[k], labels)}
              </span>
              {" → "}
            </>
          ) : null}
          <span className="text-foreground">
            {showValue(k, kept(k) ? before[k] : after[k], labels)}
          </span>
        </li>
      ))}
    </ul>
  );
}
