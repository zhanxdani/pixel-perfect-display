import { createFileRoute } from "@tanstack/react-router";
import { AdminPageHeader } from "@/components/admin/AdminUi";
import { SegmentedTabs } from "@/components/SegmentedTabs";
import { FormAlert } from "@/components/auth/AuthForm";
import { ErrorBlock, LoadingBlock } from "@/components/LoadingBlock";
import { TrashList } from "@/components/trash/TrashList";
import staffTexts from "@/i18n/staffTexts";
import { useAuth } from "@/lib/auth";
import { noindex } from "@/lib/seo";
import { isAdminProfile } from "@/lib/staff";
import { useStaffTrash, type TrashKind } from "@/lib/trash";

/*
 * «Корзина» (docs/trash.md): deleted tours and shop items for administrators
 * and moderators — when each is wiped out, who deleted it, «Восстановить»;
 * administrators also «Стереть сейчас». A tour with travellers' requests is
 * kept for good.
 */

type Search = { kind?: TrashKind };

export const Route = createFileRoute("/admin/trash")({
  head: () => ({ meta: [noindex()] }),
  validateSearch: (s: Record<string, unknown>): Search =>
    s["kind"] === "tour" || s["kind"] === "shop_item" || s["kind"] === "shop"
      ? { kind: s["kind"] }
      : {},
  component: TrashPage,
});

const t = staffTexts.trash;

/** The function is missing: the migration is not applied yet. */
const notReady = (error: unknown) => {
  const code = (error as { code?: string } | null)?.code;
  return code === "PGRST202" || code === "42883";
};

function TrashPage() {
  const search = Route.useSearch();
  const navigate = Route.useNavigate();
  const { profile } = useAuth();
  const list = useStaffTrash();
  const all = list.data ?? [];
  const shown = search.kind ? all.filter((e) => e.kind === search.kind) : all;
  const count = (kind: TrashKind) => all.filter((e) => e.kind === kind).length;

  return (
    <div>
      <AdminPageHeader title={t.title} count={list.data ? all.length : undefined} />
      <p className="-mt-2 mb-5 max-w-3xl text-[14px] text-muted-foreground">{t.hint}</p>
      <SegmentedTabs<TrashKind | "all">
        value={search.kind ?? "all"}
        onChange={(v) => void navigate({ search: v === "all" ? {} : { kind: v }, replace: true })}
        items={[
          { value: "all", label: t.filters.all, count: all.length },
          { value: "tour", label: t.filters.tour, count: count("tour") },
          { value: "shop_item", label: t.filters.shop_item, count: count("shop_item") },
          { value: "shop", label: t.filters.shop, count: count("shop") },
        ]}
      />
      {list.isPending ? (
        <LoadingBlock />
      ) : list.isError ? (
        notReady(list.error) ? (
          <FormAlert>{t.migration}</FormAlert>
        ) : (
          <ErrorBlock onRetry={() => void list.refetch()} />
        )
      ) : shown.length === 0 ? (
        <p className="rounded-[12px] border border-border bg-card px-4 py-10 text-center text-[14px] text-muted-foreground">
          {search.kind ? t.emptyFilter : t.empty}
        </p>
      ) : (
        <TrashList entries={shown} staff canPurge={isAdminProfile(profile)} />
      )}
    </div>
  );
}
