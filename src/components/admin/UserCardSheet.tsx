import { Link } from "@tanstack/react-router";
import { AlertTriangle, Loader2 } from "lucide-react";
import type { ReactNode } from "react";
import { Tag, UserStatusBadge } from "@/components/admin/AdminUi";
import { XpUserBlock } from "@/components/admin/xp/XpStaff";
import { ErrorBlock } from "@/components/LoadingBlock";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import staffTexts from "@/i18n/staffTexts";
import { formatDate, formatDateTime } from "@/lib/admin";
import { CHAT_FILTER_CATEGORIES } from "@/lib/chatReports";
import { useUserCard, type CountMap, type UserCard } from "@/lib/userCard";
import type { UserStatus } from "@/lib/adminLists";

/*
 * «Карточка пользователя» (docs/moderators.md): the side panel of
 * /admin/users, opened by a click on a row or by ?card=<id> (the link from
 * a report on /admin/chat). Everything comes from staff_user_card; the panel
 * only reads. The hints are hints: the decision stays with the team. Russian
 * only, as the rest of the admin (docs/i18n.md).
 */

const FLAGS: Record<keyof UserCard["flags"], string> = {
  reports_30d: "3+ жалобы за 30 дней",
  new_account: "Аккаунту меньше 7 дней",
  rejected_tours: "Отклонено 3+ тура",
  cancels: "Отменяет больше половины заявок",
};

const BOOKING_STATUSES: Record<string, string> = {
  new: "новых",
  accepted: "подтверждено",
  completed: "состоялось",
  rejected: "отклонено",
  cancelled: "отменено",
};

const TOUR_STATUSES: Record<string, string> = {
  draft: "черновиков",
  pending_review: "на модерации",
  published: "опубликовано",
  rejected: "отклонено",
  hidden: "скрыто",
};

const REPORT_REASONS: Record<string, string> = {
  fraud: "мошенничество",
  drugs: "наркотики или запрещённое",
  harassment: "домогательства или угрозы",
  spam: "спам или реклама",
  fake: "чужое имя или фото",
  offensive: "оскорбления",
  other: "другое",
};

const OPEN = "не разобрано";
const RESOLUTIONS: Record<string, string> = {
  open: OPEN,
  dismissed: "нарушения нет",
  warned: "предупреждение",
  muted_7: "запрет писать 7 дней",
  muted_30: "запрет писать 30 дней",
  blocked: "блокировка",
};

const SIGNAL_KINDS: Record<string, string> = {
  banned: "пытался отправить запрещённое",
  suspicious: "много двусмысленных слов",
  mass: "один текст многим людям",
  blocked_often: "заблокировали трое за неделю",
};

const FILTER_HITS: Record<string, string> = {
  banned: "запрещённое",
  suspicious: "двусмысленное",
  mass: "рассылка",
};

const ACTIONS: Record<string, string> = {
  ...staffTexts.admin.log.actions,
  "profile_report.resolve": "Жалоба на профиль разобрана",
};

/** «1 жалоба», «3 жалобы», «5 жалоб». */
function plural(n: number, one: string, few: string, many: string) {
  const tens = n % 100;
  const ones = n % 10;
  if (tens >= 11 && tens <= 14) return `${n} ${many}`;
  if (ones === 1) return `${n} ${one}`;
  if (ones >= 2 && ones <= 4) return `${n} ${few}`;
  return `${n} ${many}`;
}

/** 45 → «45 мин», 150 → «2 ч 30 мин», 1600 → «1 д 2 ч». */
function formatMinutes(m: number) {
  if (m < 60) return `${m} мин`;
  const h = Math.floor(m / 60);
  if (h < 24) return m % 60 ? `${h} ч ${m % 60} мин` : `${h} ч`;
  const d = Math.floor(h / 24);
  return h % 24 ? `${d} д ${h % 24} ч` : `${d} д`;
}

/** Writing is barred now: until a date ahead, or «infinity» (until a decision). */
function mutedNow(until: string | null) {
  return until === "infinity" || (!!until && new Date(until).getTime() > Date.now());
}

/** «подтверждено 2 · отменено 1» from {accepted: 2, cancelled: 1}. */
function counts(map: CountMap, labels: Record<string, string>) {
  const parts = Object.entries(map)
    .filter(([, n]) => n > 0)
    .sort((a, b) => b[1] - a[1])
    .map(([k, n]) => `${labels[k] ?? k} ${n}`);
  return parts.length ? parts.join(" · ") : null;
}

export function UserCardSheet({ userId, onClose }: { userId: string | null; onClose: () => void }) {
  const card = useUserCard(userId);
  return (
    <Sheet open={!!userId} onOpenChange={(o) => !o && onClose()}>
      <SheetContent
        side="right"
        className="flex w-full flex-col gap-0 overflow-y-auto p-0 sm:max-w-[520px]"
        data-testid="user-card"
      >
        {card.isPending ? (
          <>
            <SheetHeader className="sr-only">
              <SheetTitle>Карточка пользователя</SheetTitle>
              <SheetDescription>Загрузка</SheetDescription>
            </SheetHeader>
            <div className="flex flex-1 items-center justify-center p-10">
              <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
            </div>
          </>
        ) : card.isError ? (
          <>
            <SheetHeader className="p-6 pr-12 text-left">
              <SheetTitle>Карточка пользователя</SheetTitle>
              <SheetDescription>Не получилось загрузить карточку.</SheetDescription>
            </SheetHeader>
            <div className="p-6 pt-0">
              <ErrorBlock onRetry={() => void card.refetch()} />
            </div>
          </>
        ) : (
          <CardBody card={card.data} />
        )}
      </SheetContent>
    </Sheet>
  );
}

function CardBody({ card }: { card: UserCard }) {
  const a = card.account;
  const t = card.tourist;
  const o = card.organizer;
  const s = card.safety;
  const flags = (Object.keys(FLAGS) as (keyof UserCard["flags"])[]).filter((k) => card.flags[k]);
  return (
    <>
      <SheetHeader className="space-y-1 border-b border-border p-6 pr-12 text-left">
        <SheetTitle className="text-[22px] font-bold text-foreground">
          {a.name ?? a.email ?? "Без имени"}
        </SheetTitle>
        <SheetDescription asChild>
          <div className="flex flex-wrap items-center gap-1.5 text-[14px] text-muted-foreground">
            <span>{a.email ?? "почты нет"}</span>
            {a.username ? <span>· @{a.username}</span> : null}
            <UserStatusBadge status={a.status as UserStatus} />
            {a.is_admin ? <Tag>Админ</Tag> : null}
            {a.is_moderator ? <Tag>Модератор</Tag> : null}
            {a.is_organizer ? <Tag>Организатор</Tag> : null}
          </div>
        </SheetDescription>
      </SheetHeader>

      <div className="flex flex-col gap-5 p-6">
        {flags.length ? (
          <section
            data-testid="user-card-flags"
            className="rounded-[12px] border border-warning/40 bg-warning/10 p-3"
          >
            <ul className="flex flex-wrap gap-1.5">
              {flags.map((k) => (
                <li
                  key={k}
                  data-flag={k}
                  className="inline-flex items-center gap-1 rounded-full bg-warning/20 px-2.5 py-1 text-[13px] font-semibold text-warning"
                >
                  <AlertTriangle className="h-3.5 w-3.5" />
                  {FLAGS[k]}
                </li>
              ))}
            </ul>
            <p className="mt-2 text-[12px] text-muted-foreground">
              Подсказки, а не решение: решает команда, посмотрев историю ниже.
            </p>
          </section>
        ) : null}

        <Section title="Аккаунт">
          <Row label="Зарегистрирован">{formatDate(a.created_at)}</Row>
          <Row label="Последний вход">
            {a.last_sign_in_at ? formatDateTime(a.last_sign_in_at) : "не входил"}
          </Row>
          <Row label="Почта">{a.email_confirmed ? "подтверждена" : "не подтверждена"}</Row>
          <Row label="Telegram">{a.telegram ? "привязан" : "нет"}</Row>
          {a.can_edit_tours ? <Row label="Право править туры">есть</Row> : null}
          {a.contests_banned_until && new Date(a.contests_banned_until) > new Date() ? (
            <Row label="Конкурсы">ограничены до {formatDate(a.contests_banned_until)}</Row>
          ) : null}
        </Section>

        <Section title="Как путешественник">
          <Row label="Заявок">
            {t.requests}
            {counts(t.by_status, BOOKING_STATUSES)
              ? ` (${counts(t.by_status, BOOKING_STATUSES)})`
              : ""}
          </Row>
          <Row label="Отменил сам">
            {t.cancelled_by_self}
            {t.cancel_share !== null ? ` · ${Math.round(t.cancel_share * 100)} %` : ""}
          </Row>
          {t.no_shows !== null ? <Row label="Не пришёл">{t.no_shows}</Row> : null}
        </Section>

        {/* Experience (docs/xp.md, «Персонал»): its own query, staff_xp_user —
            staff_user_card stays as it is. */}
        <Section title={staffTexts.admin.xp.block.title} testId="user-card-xp">
          <XpUserBlock userId={a.id} withLedger />
        </Section>

        {o ? (
          <Section title="Как организатор" testId="user-card-organizer">
            <Row label="Организатор">
              <Link
                to="/organizers/$slug"
                params={{ slug: o.slug }}
                target="_blank"
                className="font-semibold text-primary hover:underline"
              >
                {o.name}
              </Link>
            </Row>
            <Row label="Туров">
              {o.tours}
              {counts(o.tours_by_status, TOUR_STATUSES)
                ? ` (${counts(o.tours_by_status, TOUR_STATUSES)})`
                : ""}
            </Row>
            <Row label="Отклоняли">
              {plural(o.rejections, "раз", "раза", "раз")} ·{" "}
              {plural(o.rejected_tours, "тур", "тура", "туров")}
            </Row>
            <Row label="Заявки на туры">
              {counts(o.requests_by_status, BOOKING_STATUSES) ?? "нет"}
            </Row>
            <Row label="Ответ за 30 дней">
              {o.response.median_minutes !== null
                ? `медиана ${formatMinutes(o.response.median_minutes)} · ответил на ${o.response.answered} из ${o.response.requests}`
                : o.response.requests
                  ? `не ответил ни на одну из ${o.response.requests}`
                  : "заявок не было"}
              {o.response.waiting_over_day
                ? ` · ждут больше суток: ${o.response.waiting_over_day}`
                : ""}
            </Row>
            <Row label="Рейтинг">
              {o.total_reviews
                ? `${Number(o.average_rating).toFixed(1)} · ${plural(o.total_reviews, "отзыв", "отзыва", "отзывов")}`
                : "отзывов нет"}
            </Row>
          </Section>
        ) : null}

        <Section title="Безопасность" testId="user-card-safety">
          <Row label="Жалоб за 30 дней">{s.reports_30d}</Row>
          <Row label="На переписку">
            {s.chat_reports.total}
            {s.chat_reports.open ? ` · открытых ${s.chat_reports.open}` : ""}
            {counts(s.chat_reports.by_reason, REPORT_REASONS)
              ? ` · ${counts(s.chat_reports.by_reason, REPORT_REASONS)}`
              : ""}
          </Row>
          {s.chat_reports.total ? (
            <Row label="Решения">{counts(s.chat_reports.by_resolution, RESOLUTIONS)}</Row>
          ) : null}
          <Row label="На профиль">
            {s.profile_reports.total}
            {s.profile_reports.open ? ` · открытых ${s.profile_reports.open}` : ""}
            {counts(s.profile_reports.by_reason, REPORT_REASONS)
              ? ` · ${counts(s.profile_reports.by_reason, REPORT_REASONS)}`
              : ""}
          </Row>
          <Row label="Переписка">
            {mutedNow(s.restriction?.muted_until ?? null)
              ? s.restriction?.auto
                ? "отправка приостановлена до решения"
                : s.restriction?.muted_until === "infinity"
                  ? "писать нельзя"
                  : `писать нельзя до ${formatDateTime(s.restriction?.muted_until ?? "")}`
              : "без ограничений"}
            {s.restriction?.warned_at
              ? ` · предупреждён ${formatDate(s.restriction.warned_at)}`
              : ""}
          </Row>
          <Row label="Заблокировали">{plural(s.blocked_by, "человек", "человека", "человек")}</Row>
          <Row label="Фильтр за 30 дней">{counts(s.filter_hits_30d, FILTER_HITS) ?? "ничего"}</Row>
          {s.signals.length ? (
            <Row label="Сигналы">
              {s.signals
                .map(
                  (x) =>
                    `${SIGNAL_KINDS[x.kind] ?? x.kind} (${x.count}${
                      x.categories.length
                        ? `: ${x.categories.map((c) => CHAT_FILTER_CATEGORIES[c] ?? c).join(", ")}`
                        : ""
                    }) — ${x.status === "new" ? "не разобран" : (RESOLUTIONS[x.resolution ?? ""] ?? "разобран")}`,
                )
                .join("; ")}
            </Row>
          ) : null}

          {s.chat_reports.recent.length || s.profile_reports.recent.length ? (
            <ul className="mt-2 flex flex-col gap-2" data-testid="user-card-reports">
              {s.chat_reports.recent.map((r) => (
                <ReportItem
                  key={r.id}
                  kind={`Переписка${r.context ? ` · ${r.context}` : ""}`}
                  reason={r.reason}
                  comment={r.comment}
                  by={r.reporter_name}
                  at={r.created_at}
                  outcome={
                    r.status === "new"
                      ? OPEN
                      : `${RESOLUTIONS[r.resolution ?? ""] ?? "разобрано"}${r.note ? ` — ${r.note}` : ""}`
                  }
                />
              ))}
              {s.profile_reports.recent.map((r) => (
                <ReportItem
                  key={r.id}
                  kind="Профиль"
                  reason={r.reason}
                  comment={r.comment}
                  by={r.reporter_name}
                  at={r.created_at}
                  outcome={r.status === "new" ? OPEN : "разобрано"}
                />
              ))}
            </ul>
          ) : null}
          {s.chat_reports.open ? (
            <Link
              to="/admin/chat"
              search={{ tab: "reports" }}
              className="mt-1 w-fit text-[14px] font-semibold text-primary hover:underline"
            >
              Открытые жалобы на переписку →
            </Link>
          ) : null}
        </Section>

        <Section title="История" testId="user-card-history">
          {card.history.length ? (
            <ul className="flex flex-col divide-y divide-border">
              {card.history.map((h) => {
                const reason = h.new_value?.["reason"];
                return (
                  <li key={h.id} className="py-2 text-[14px]">
                    <p className="font-semibold text-foreground">{ACTIONS[h.action] ?? h.action}</p>
                    {typeof reason === "string" && reason ? (
                      <p className="text-foreground">Причина: {reason}</p>
                    ) : null}
                    <p className="text-[13px] text-muted-foreground">
                      {formatDateTime(h.created_at)}
                      {h.by ? ` · ${h.by}` : ""}
                    </p>
                  </li>
                );
              })}
            </ul>
          ) : (
            <p className="text-[14px] text-muted-foreground">Записей в журнале нет.</p>
          )}
        </Section>
      </div>
    </>
  );
}

function Section({
  title,
  testId,
  children,
}: {
  title: string;
  testId?: string;
  children: ReactNode;
}) {
  return (
    <section data-testid={testId} className="flex flex-col gap-1">
      <h3 className="mb-1 text-[13px] font-bold uppercase tracking-wide text-muted-foreground">
        {title}
      </h3>
      {children}
    </section>
  );
}

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="grid grid-cols-[150px_1fr] gap-2 text-[14px]">
      <span className="text-muted-foreground">{label}</span>
      <span className="min-w-0 break-words text-foreground">{children}</span>
    </div>
  );
}

function ReportItem({
  kind,
  reason,
  comment,
  by,
  at,
  outcome,
}: {
  kind: string;
  reason: string;
  comment: string | null;
  by: string | null;
  at: string;
  outcome: string;
}) {
  return (
    <li className="rounded-[10px] bg-secondary/50 p-3 text-[14px]">
      <p className="font-semibold text-foreground">
        {kind} · {REPORT_REASONS[reason] ?? reason}
      </p>
      {comment ? <p className="text-foreground">«{comment}»</p> : null}
      <p className="text-[13px] text-muted-foreground">
        {by ?? "аккаунт удалён"}, {formatDateTime(at)} · {outcome}
      </p>
    </li>
  );
}
