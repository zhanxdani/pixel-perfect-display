import { Link } from "@tanstack/react-router";
import staffTexts from "@/i18n/staffTexts";
import { formatDateTime } from "@/lib/admin";

/** What the tabs of /admin/hotels share (docs/hotels-plan.md, О4). */

const t = staffTexts.admin.hotels;

/** Who decided and when. */
export function Reviewed({ name, at }: { name: string | null; at: string | null }) {
  return (
    <p className="mt-2 text-[13px] text-muted-foreground">
      {t.reviewedBy.replace("{name}", name ?? "—").replace("{date}", at ? formatDateTime(at) : "—")}
    </p>
  );
}

export function Reason({ text }: { text: string }) {
  return (
    <p className="mt-2 break-words text-[14px] text-foreground">
      <span className="font-semibold">{t.reason}:</span> {text}
    </p>
  );
}

/** An owner's name, the way to their page. */
export function OwnerLink({ id, name }: { id: string; name: string }) {
  return (
    <Link
      to="/admin/hotels"
      search={{ host: id }}
      className="font-medium text-primary hover:underline"
    >
      {name}
    </Link>
  );
}
