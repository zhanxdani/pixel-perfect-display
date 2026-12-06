import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Flag, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { useAuth } from "@/lib/auth";
import { untypedSupabase } from "@/lib/tours";

/*
 * «Пожаловаться» на профиль путешественника (docs/social.md): открытые жалобы
 * в /admin/users для администратора и модератора. Пока миграции нет или
 * жалоб нет — блока нет.
 */

type Report = {
  id: string;
  reason: "fraud" | "drugs" | "harassment" | "spam" | "fake" | "offensive" | "other";
  comment: string | null;
  created_at: string;
  reporter: { id: string; name: string | null; username: string | null };
  target: { id: string; name: string | null; username: string | null; status: string };
  reports: number;
};

const REASONS: Record<Report["reason"], string> = {
  fraud: "Мошенничество",
  drugs: "Наркотики или запрещённое",
  harassment: "Домогательства или угрозы",
  spam: "Спам или реклама",
  fake: "Чужое имя или фото",
  offensive: "Оскорбления",
  other: "Другое",
};

const dateTime = new Intl.DateTimeFormat("ru-RU", {
  day: "numeric",
  month: "long",
  hour: "2-digit",
  minute: "2-digit",
});

export function ProfileReports({
  onFind,
  onCard,
}: {
  onFind: (q: string) => void;
  /** Opens the card of the reported person (docs/moderators.md, «Карточка пользователя»). */
  onCard?: (userId: string) => void;
}) {
  const { user } = useAuth();
  const uid = user?.id ?? null;
  const qc = useQueryClient();
  const key = ["admin", uid, "profile-reports"];
  const reports = useQuery({
    queryKey: key,
    enabled: !!uid,
    queryFn: async (): Promise<Report[]> => {
      const { data, error } = await untypedSupabase.rpc("staff_profile_reports", {
        p_status: "new",
      });
      return error ? [] : ((data ?? []) as Report[]);
    },
  });
  const resolve = useMutation({
    mutationFn: async (id: string) => {
      const { error } = await untypedSupabase.rpc("staff_resolve_profile_report", { p_id: id });
      if (error) throw error;
    },
    onSuccess: () => toast.success("Жалоба закрыта"),
    onError: () => toast.error("Не получилось. Попробуйте ещё раз."),
    onSettled: () => void qc.invalidateQueries({ queryKey: key }),
  });
  const list = reports.data ?? [];
  if (list.length === 0) return null;
  return (
    <section className="mb-6 rounded-[16px] border border-warning/40 bg-card p-4 shadow-[var(--shadow-card)] md:p-5">
      <h2 className="flex items-center gap-2 text-[17px] font-bold text-foreground">
        <Flag className="h-5 w-5 text-warning" />
        Жалобы на профили · {list.length}
      </h2>
      <ul className="mt-3 flex flex-col divide-y divide-border">
        {list.map((r) => (
          <li key={r.id} className="flex flex-col gap-2 py-3 sm:flex-row sm:items-center">
            <div className="min-w-0 flex-1 text-[15px]">
              <p className="text-foreground">
                <button
                  type="button"
                  className="font-semibold text-primary hover:underline"
                  onClick={() => onFind(r.target.name ?? r.target.username ?? "")}
                >
                  {r.target.name}
                  {r.target.username ? ` (@${r.target.username})` : ""}
                </button>
                {r.reports > 1 ? ` · жалоб: ${r.reports}` : ""}
                {r.target.status === "blocked" ? " · заблокирован" : ""}
                {onCard ? (
                  <>
                    {" · "}
                    <button
                      type="button"
                      className="font-semibold text-primary hover:underline"
                      onClick={() => onCard(r.target.id)}
                    >
                      Карточка
                    </button>
                  </>
                ) : null}
              </p>
              <p className="text-muted-foreground">
                {REASONS[r.reason]}
                {r.comment ? `: ${r.comment}` : ""}
              </p>
              <p className="text-[13px] text-muted-foreground">
                От {r.reporter.name}
                {r.reporter.username ? ` (@${r.reporter.username})` : ""},{" "}
                {dateTime.format(new Date(r.created_at))}
              </p>
            </div>
            <button
              type="button"
              disabled={resolve.isPending}
              onClick={() => resolve.mutate(r.id)}
              className="inline-flex h-11 lg:h-10 shrink-0 items-center gap-2 rounded-[12px] border border-border bg-card px-4 text-[14px] font-semibold text-foreground transition-colors duration-150 hover:bg-secondary disabled:opacity-60"
            >
              {resolve.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
              Закрыть жалобу
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}
