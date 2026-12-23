import { useEffect, useRef, useState, type ReactNode } from "react";
import { HotelForm } from "@/components/hotels/cabinet/HotelForm";
import type { GoTo, HotelStep } from "@/components/hotels/cabinet/search";
import { ErrorBlock, LoadingBlock } from "@/components/LoadingBlock";
import { useHostHotel } from "@/lib/hotelCabinet";

/**
 * The form of a property by its address (docs/hotels-plan.md, О3): a new one or
 * the saved one as the database has it now. `host`: the owner the team fills it
 * in for (О4), `missing`: what is said when the property is not theirs; otherwise
 * it is the account's own.
 */
export function HotelEditor({
  id,
  step,
  regionId,
  host,
  missing,
  go,
}: {
  id: string;
  step: HotelStep;
  regionId: string;
  host?: string | undefined;
  missing?: ReactNode;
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
  if (host && hotel.data && hotel.data.host_id !== host) return missing;
  return (
    <HotelForm
      key={shown === created ? "new" : shown}
      hotel={hotel.data ?? null}
      made={!!created && shown === created}
      regionId={regionId}
      {...(host ? { host } : {})}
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
