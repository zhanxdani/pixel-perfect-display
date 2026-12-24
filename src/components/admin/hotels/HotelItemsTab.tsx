import { Link } from "@tanstack/react-router";
import { Check, ExternalLink, EyeOff, Pencil, X } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { Tag } from "@/components/admin/AdminUi";
import { OwnerLink, Reason, Reviewed } from "@/components/admin/hotels/parts";
import { card, danger, empty, neutral, primary, useLast } from "@/components/admin/moderation";
import { DecisionDialog, Fact, Filters, Photos, WhatsApp } from "@/components/admin/ModerationUi";
import { rangeRu, som, somPer, upToGuestsRu } from "@/components/hotels/cabinet/words";
import { ErrorBlock } from "@/components/LoadingBlock";
import { TableSkeleton } from "@/components/Skeletons";
import ru from "@/i18n/ru";
import staffTexts from "@/i18n/staffTexts";
import { useHotelsOn } from "@/lib/hotelsCategory";
import { formatDateTime } from "@/lib/admin";
import {
  hotelErrorMessage,
  pointText,
  type HotelAmenity,
  type HotelUnit,
} from "@/lib/hotelCabinet";
import {
  HOTEL_ITEM_FILTERS,
  useReviewHotel,
  useStaffHotels,
  type HotelItemFilter,
  type StaffHotel,
} from "@/lib/hotelsStaff";

const t = staffTexts.admin.hotels;
const m = t.items;
const months = ru.tourPage.weather.monthsLong;
const tone = {
  draft: "muted",
  pending: "warning",
  published: "success",
  rejected: "destructive",
} as const;
const amenities = (keys: readonly string[]) =>
  keys.map((k) => ru.hotels.amenities[k as HotelAmenity] ?? k).join(", ");

/** What a decision does: «Опубликовать», «Принять правку», «Отклонить», «Снять с сайта». */
const actionOf = (h: StaffHotel, approve: boolean) =>
  h.status === "published" ? (approve ? "acceptEdit" : "takeOff") : approve ? "publish" : "reject";

/**
 * «Объекты»: the new ones, the edits of the published (which stay on the site
 * meanwhile) and everything else. A published one can be taken off at any time.
 */
export function HotelItemsTab({
  status,
  onStatus,
}: {
  status: HotelItemFilter;
  onStatus: (status: HotelItemFilter) => void;
}) {
  const list = useStaffHotels(status);
  const review = useReviewHotel();
  const [deciding, setDeciding] = useState<{ row: StaffHotel; approve: boolean } | null>(null);
  const shown = useLast(deciding);
  const [error, setError] = useState<string | null>(null);
  const words = m.actions[shown ? actionOf(shown.row, shown.approve) : "publish"];

  const confirm = (reason: string) => {
    if (!deciding) return;
    setError(null);
    const { row, approve } = deciding;
    review.mutate(
      { id: row.id, approve, reason, seen: row.updated_at },
      {
        onSuccess: () => {
          toast.success(m.actions[actionOf(row, approve)].done.replace("{name}", row.title));
          setDeciding(null);
        },
        onError: (e) => setError(hotelErrorMessage(e)),
      },
    );
  };

  return (
    <div>
      <p className="mb-4 max-w-3xl text-[14px] text-muted-foreground">{m.hint}</p>
      <Filters
        label={m.filtersLabel}
        value={status}
        options={HOTEL_ITEM_FILTERS}
        labels={m.filters}
        onChange={onStatus}
      />
      {list.isPending ? (
        <TableSkeleton />
      ) : !list.data ? (
        <ErrorBlock onRetry={() => void list.refetch()} />
      ) : list.data.length === 0 ? (
        <p className={empty}>{status === "pending" ? m.emptyPending : m.empty}</p>
      ) : (
        <ul className="flex flex-col gap-3">
          {list.data.map((x) => (
            <li key={x.id}>
              <HotelCard
                hotel={x}
                onDecide={(approve) => {
                  setError(null);
                  setDeciding({ row: x, approve });
                }}
              />
            </li>
          ))}
        </ul>
      )}
      <DecisionDialog
        open={!!deciding}
        approve={shown?.approve ?? true}
        title={words.title.replace("{name}", shown?.row.title ?? "")}
        text={words.text}
        hint={t.reasonHint}
        confirmLabel={words.button}
        pending={review.isPending}
        error={error}
        onConfirm={confirm}
        onClose={() => setDeciding(null)}
      />
    </div>
  );
}

function HotelCard({
  hotel: x,
  onDecide,
}: {
  hotel: StaffHotel;
  onDecide: (approve: boolean) => void;
}) {
  // With the section closed there is no page to open.
  const on = useHotelsOn();
  const waiting = x.status === "pending" || (x.status === "published" && x.edited_after_review);
  const season =
    x.season_months.length === 12
      ? m.allYear
      : [...x.season_months]
          .sort((p, q) => p - q)
          .map((n) => months[n - 1])
          .join(", ");
  const point = pointText(x.lat, x.lng);
  return (
    <article data-testid="admin-hotel" className={card}>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 className="break-words text-[16px] font-semibold text-foreground">{x.title}</h2>
          <p className="mt-0.5 break-words text-[14px] text-muted-foreground">
            {[ru.hotels.kinds[x.kind], x.place, x.region].filter(Boolean).join(" · ")}
          </p>
          {x.status === "published" && on ? (
            <a
              href={`/hotels/${x.slug}`}
              target="_blank"
              rel="noopener noreferrer"
              className="mt-1 inline-flex items-center gap-1.5 text-[14px] font-medium text-primary hover:underline"
            >
              {m.onSite}
              <ExternalLink className="h-3.5 w-3.5" aria-hidden />
            </a>
          ) : null}
        </div>
        <span className="flex flex-wrap gap-1.5">
          <Tag tone={tone[x.status]}>{staffTexts.hotelCabinet.status[x.status]}</Tag>
          {x.edited_after_review ? <Tag tone="warning">{m.edited}</Tag> : null}
          {x.status === "published" && !x.is_active ? <Tag>{m.hidden}</Tag> : null}
          {!x.host.is_active ? <Tag tone="destructive">{m.hostOff}</Tag> : null}
        </span>
      </div>

      <dl className="mt-3 grid gap-x-6 gap-y-2 text-[14px] sm:grid-cols-2 lg:grid-cols-3">
        <Fact label={m.host}>
          <OwnerLink id={x.host.id} name={x.host.name} />
          {x.host.account ? ` · ${x.host.account}` : null}
        </Fact>
        <Fact label={x.whatsapp ? m.whatsapp : m.whatsappHost}>
          {x.whatsapp || x.host.whatsapp ? (
            <WhatsApp digits={(x.whatsapp ?? x.host.whatsapp)!} />
          ) : (
            "—"
          )}
        </Fact>
        <Fact label={m.address}>{x.address ?? "—"}</Fact>
        <Fact label={m.point}>
          {point ? (
            <a
              href={`https://www.google.com/maps?q=${x.lat},${x.lng}`}
              target="_blank"
              rel="noopener noreferrer"
              className="font-medium text-primary hover:underline"
            >
              {point}
            </a>
          ) : (
            "—"
          )}
        </Fact>
        <Fact label={m.times}>
          {m.timesValue.replace("{in}", x.check_in_time).replace("{out}", x.check_out_time)}
        </Fact>
        <Fact label={m.season}>{season}</Fact>
        <Fact label={m.kids}>{x.kids_ok ? m.yes : m.no}</Fact>
        <Fact label={m.pets}>{x.pets_ok ? m.yes : m.no}</Fact>
      </dl>

      <div className="mt-3">
        <p className="mb-1.5 text-[13px] text-muted-foreground">{m.photos}</p>
        <Photos urls={x.photos} />
      </div>

      <Texts
        rows={[
          [null, null, x.description || m.noDescription],
          ["EN", x.title_en, x.description_en],
          ["KY", x.title_ky, x.description_ky],
        ]}
      />
      <p className="mt-3 text-[14px] text-foreground">
        <span className="font-semibold">{m.amenities}:</span>{" "}
        {x.amenities.length ? amenities(x.amenities) : m.noAmenities}
      </p>
      {x.rules ? (
        <p className="mt-2 whitespace-pre-line break-words text-[14px] text-foreground">
          <span className="font-semibold">{m.rules}:</span> {x.rules}
        </p>
      ) : null}

      <h3 className="mt-4 text-[14px] font-semibold text-foreground">{m.units}</h3>
      {x.units.length ? (
        <ul className="mt-2 grid gap-2 lg:grid-cols-2">
          {x.units.map((u) => (
            <li key={u.id}>
              <UnitCard unit={u} />
            </li>
          ))}
        </ul>
      ) : (
        <p className="mt-1 text-[14px] text-muted-foreground">{m.noUnits}</p>
      )}

      <p className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-[13px] text-muted-foreground">
        {x.submitted_at ? (
          <span>{m.submittedAt.replace("{date}", formatDateTime(x.submitted_at))}</span>
        ) : null}
        <span>{m.requests.replace("{n}", String(x.requests))}</span>
      </p>
      {x.status === "rejected" && x.reject_reason ? <Reason text={x.reject_reason} /> : null}
      {x.reviewed_at && x.status !== "pending" ? (
        <Reviewed name={x.reviewer} at={x.reviewed_at} />
      ) : null}

      <div className="mt-3 flex flex-wrap gap-2 border-t border-border pt-3">
        {waiting ? (
          <button type="button" onClick={() => onDecide(true)} className={primary}>
            <Check className="h-4 w-4" />
            {m.actions[actionOf(x, true)].button}
          </button>
        ) : null}
        {x.status === "pending" || x.status === "published" ? (
          <button type="button" onClick={() => onDecide(false)} className={danger}>
            {x.status === "published" ? <EyeOff className="h-4 w-4" /> : <X className="h-4 w-4" />}
            {m.actions[actionOf(x, false)].button}
          </button>
        ) : null}
        <Link to="/admin/hotels" search={{ host: x.host.id, hotel: x.id }} className={neutral}>
          <Pencil className="h-4 w-4" />
          {m.edit}
        </Link>
      </div>
    </article>
  );
}

/** The description and its translations: everything guests will read is read here. */
function Texts({
  rows,
}: {
  rows: [lang: string | null, title: string | null, text: string | null][];
}) {
  return (
    <div className="mt-3 flex flex-col gap-2">
      {rows.map(([lang, title, text]) =>
        title || text ? (
          <div
            key={lang ?? "ru"}
            className="max-h-48 overflow-y-auto break-words rounded-[10px] bg-muted/60 px-3 py-2 text-[14px] text-foreground"
          >
            {lang ? (
              <p className="font-semibold">
                {lang}
                {title ? `: ${title}` : null}
              </p>
            ) : null}
            {text ? <p className="whitespace-pre-line">{text}</p> : null}
          </div>
        ) : null,
      )}
    </div>
  );
}

function UnitCard({ unit: u }: { unit: HotelUnit }) {
  return (
    <div className="h-full rounded-[10px] border border-border px-3 py-2 text-[14px]">
      <p className="flex flex-wrap items-center gap-x-2 gap-y-1">
        <span className="min-w-0 break-words font-semibold text-foreground">{u.title}</span>
        {!u.is_active ? <Tag>{m.unitOff}</Tag> : null}
      </p>
      <p className="mt-0.5 text-muted-foreground">
        {[
          ru.hotels.unitKinds[u.kind],
          m.unitQuantity.replace("{n}", String(u.quantity)),
          upToGuestsRu(u.max_guests),
          u.min_nights > 1 ? m.unitNights.replace("{n}", String(u.min_nights)) : null,
          ru.hotels.meals[u.meals],
        ]
          .filter(Boolean)
          .join(" · ")}
      </p>
      <p className="mt-0.5 font-semibold text-foreground">{somPer(u.price, u.price_basis)}</p>
      {u.prices.map((p) => (
        <p key={p.id} className="text-[13px] text-muted-foreground">
          {rangeRu(p.starts_on, p.ends_on)}: {som(p.price)}
        </p>
      ))}
      {u.amenities.length ? (
        <p className="mt-1 text-[13px] text-muted-foreground">{amenities(u.amenities)}</p>
      ) : null}
      <Texts
        rows={[
          [null, null, u.description],
          ["EN", u.title_en, u.description_en],
          ["KY", u.title_ky, u.description_ky],
        ]}
      />
      {u.photos.length ? (
        <div className="mt-2">
          <Photos urls={u.photos} />
        </div>
      ) : null}
    </div>
  );
}
