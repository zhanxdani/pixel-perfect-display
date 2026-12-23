import { Link } from "@tanstack/react-router";
import { EyeOff } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Tabs } from "@/components/admin/AdminUi";
import { TelegramLogo } from "@/components/auth/TelegramButton";
import { useShowChosen } from "@/components/hotels/cabinet/forms";
import { HotelCalendarTab } from "@/components/hotels/cabinet/HotelCalendar";
import { HotelForm } from "@/components/hotels/cabinet/HotelForm";
import { HotelList } from "@/components/hotels/cabinet/HotelList";
import { HotelHostProfile } from "@/components/hotels/cabinet/HotelProfile";
import { HotelRequests } from "@/components/hotels/cabinet/HotelRequests";
import { HotelReviews } from "@/components/hotels/cabinet/HotelReviews";
import {
  HOTEL_CABINET_TABS,
  type GoTo,
  type HotelCabinetSearch,
  type HotelCabinetTab,
  type HotelStep,
} from "@/components/hotels/cabinet/search";
import { warnClass } from "@/components/hotels/styles";
import { HotelsClosed } from "@/components/hotels/HotelsGate";
import { ErrorBlock, LoadingBlock } from "@/components/LoadingBlock";
import { TelegramConnectDialog } from "@/components/telegram/TelegramConnectDialog";
import ru from "@/i18n/ru";
import {
  HOTEL_REQUEST_STATUSES,
  useHostHotel,
  useMyHotelState,
  type HotelHost,
  type HotelRequestStatus,
} from "@/lib/hotelCabinet";
import { telegramConnected, useMyTelegramStatus } from "@/lib/telegram";

/*
 * /hotel-cabinet — «Отельный бизнес» (docs/hotels-plan.md, О3): the cabinet of
 * an owner whose application the staff approved. The properties with their
 * places and prices, the guests' requests, the calendar, the reviews and what
 * guests see of the owner. Russian only, like the other cabinets. While the
 * section is closed only the requests are left — a guest must not wait in
 * vain; an owner the staff switched off reads everything and changes nothing
 * but the requests.
 */

const t = ru.hotelCabinet;

export function HotelCabinetPage({ search, go }: { search: HotelCabinetSearch; go: GoTo }) {
  const state = useMyHotelState();
  if (state.isPending) {
    return (
      <div className="container-page section-y">
        <LoadingBlock />
      </div>
    );
  }
  if (state.isError && !state.data) {
    return (
      <div className="container-page section-y">
        <ErrorBlock onRetry={() => void state.refetch()} />
      </div>
    );
  }
  // A database without the migration: the section is closed.
  if (!state.data) return <HotelsClosed />;
  if (!state.data.host) return state.data.open ? <NoCabinet /> : <HotelsClosed />;
  return <Cabinet host={state.data.host} open={state.data.open} search={search} go={go} />;
}

function Cabinet({
  host,
  open,
  search,
  go,
}: {
  host: HotelHost;
  open: boolean;
  search: HotelCabinetSearch;
  go: GoTo;
}) {
  const canEdit = open && host.is_active;
  const tab: HotelCabinetTab = open ? (search.tab ?? "items") : "requests";
  const tabs = useShowChosen(tab);

  if (tab === "items" && search.hotel && canEdit) {
    return (
      <div className="container-page section-y">
        <Editor
          id={search.hotel}
          step={search.step ?? "what"}
          regionId={host.region_id ?? ""}
          go={go}
        />
      </div>
    );
  }

  return (
    <div className="container-page section-y">
      <header>
        <p className="text-[14px] font-semibold text-primary">{t.title}</p>
        <h1 className="h2-display break-words text-foreground">{host.name}</h1>
      </header>

      {!open ? (
        <p data-testid="hotel-cabinet-closed" className={`mt-4 ${warnClass}`}>
          <EyeOff className="mt-0.5 h-4 w-4 shrink-0 text-warning" aria-hidden />
          {t.closed}
        </p>
      ) : !host.is_active ? (
        <p data-testid="hotel-cabinet-inactive" className={`mt-4 ${warnClass}`}>
          <EyeOff className="mt-0.5 h-4 w-4 shrink-0 text-warning" aria-hidden />
          {t.inactive}
        </p>
      ) : null}
      <TelegramBanner />

      {open ? (
        <div ref={tabs} className="mt-6">
          <Tabs<HotelCabinetTab>
            value={tab}
            onChange={(next) => go(next === "items" ? {} : { tab: next }, true)}
            items={HOTEL_CABINET_TABS.map((value) => ({
              value,
              label: t.tabs[value],
              count: value === "requests" ? host.requests_new : undefined,
            }))}
          />
        </div>
      ) : (
        <h2 className="mb-4 mt-6 text-[20px] font-bold text-foreground">{t.tabs.requests}</h2>
      )}

      {tab === "items" ? (
        <HotelList canEdit={canEdit} go={go} />
      ) : tab === "requests" ? (
        <HotelRequests
          canAccept={canEdit}
          filter={search.status ?? "new"}
          onFilter={(status) =>
            go({ tab: "requests", ...(status === "new" ? {} : { status }) }, true)
          }
        />
      ) : tab === "calendar" ? (
        <HotelCalendarTab
          canEdit={canEdit}
          hotelId={search.hotel ?? null}
          unitId={search.unit ?? null}
          go={go}
        />
      ) : tab === "reviews" ? (
        <HotelReviews canReply={canEdit} />
      ) : (
        <HotelHostProfile key={host.id} host={host} canEdit={canEdit} />
      )}
    </div>
  );
}

function Editor({
  id,
  step,
  regionId,
  go,
}: {
  id: string;
  step: HotelStep;
  regionId: string;
  go: GoTo;
}) {
  /** The property this form has made: it goes on with the same form. */
  const [created, setCreated] = useState<string | null>(null);
  // «Назад» from it leads to the address of a new one: it is made already.
  const shown = id === "new" ? created : id;
  const been = useRef(false);
  useEffect(() => {
    if (!created) return;
    if (id === created) been.current = true;
    else if (id === "new" && been.current) go({ hotel: created, step }, true);
  }, [id, created, step, go]);

  const hotel = useHostHotel(shown, true);
  /**
   * The form is filled in once, so it waits for what the database has now and
   * not for what was read before. Open, it stays, whatever a later read says.
   */
  const [ready, setReady] = useState<string | null>(null);
  const read = !!hotel.data && hotel.isFetchedAfterMount && !hotel.isError;
  if (shown && read && ready !== shown) setReady(shown);
  if (shown && (!hotel.data || (!read && ready !== shown && created !== shown))) {
    return hotel.isError ? <ErrorBlock onRetry={() => void hotel.refetch()} /> : <LoadingBlock />;
  }
  return (
    <HotelForm
      key={shown === created ? "new" : shown}
      hotel={hotel.data ?? null}
      made={!!created && shown === created}
      regionId={regionId}
      step={step}
      onStep={(next) => go({ hotel: shown ?? "new", step: next })}
      onCreated={(saved) => {
        setCreated(saved);
        go({ hotel: saved, step: "units" }, true);
      }}
      onClose={() => go({})}
    />
  );
}

/** Requests come to Telegram; the site only advises to connect it (О3). */
function TelegramBanner() {
  const status = useMyTelegramStatus();
  const [asking, setAsking] = useState(false);
  if (!status.data || (telegramConnected(status.data) && !asking)) return null;
  return (
    <>
      <button
        type="button"
        onClick={() => setAsking(true)}
        className="mt-4 flex w-full items-center gap-3 rounded-[14px] border border-[#27A7E7]/30 bg-[#27A7E7]/[0.06] px-4 py-3 text-left transition-colors duration-150 hover:bg-[#27A7E7]/10"
      >
        <TelegramLogo className="h-8 w-8 shrink-0" />
        <span className="min-w-0 flex-1">
          <span className="block text-[15px] font-semibold text-foreground">
            {t.telegram.title}
          </span>
          <span className="block text-[13px] leading-snug text-muted-foreground">
            {t.telegram.text}
          </span>
        </span>
        <span className="shrink-0 text-[14px] font-semibold text-primary">
          {t.telegram.connect}
        </span>
      </button>
      <TelegramConnectDialog
        open={asking}
        onOpenChange={setAsking}
        returnTo="/hotel-cabinet"
        reason={t.telegram.text}
      />
    </>
  );
}

/** No cabinet on this account: the way to it is the application. */
function NoCabinet() {
  return (
    <section className="container-page section-y" data-testid="hotel-cabinet-none">
      <h1 className="h2-display text-foreground">{t.none.title}</h1>
      <p className="mt-3 max-w-xl text-[17px] text-muted-foreground">{t.none.text}</p>
      <Link
        to="/hotel-business"
        className="mt-6 inline-flex h-12 items-center justify-center rounded-full bg-primary px-6 text-[16px] font-semibold text-primary-foreground transition-colors duration-150 hover:bg-primary/90"
      >
        {t.none.cta}
      </Link>
    </section>
  );
}
