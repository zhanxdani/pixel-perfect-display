import { createFileRoute, Link } from "@tanstack/react-router";
import {
  ExternalLink,
  FileText,
  Globe2,
  Handshake,
  Loader2,
  Mail,
  Phone,
  UserRound,
} from "lucide-react";
import { useEffect, useState, type ReactNode } from "react";
import { AdminPageHeader, dialogButton, dialogField, Tag } from "@/components/admin/AdminUi";
import { SegmentedTabs } from "@/components/SegmentedTabs";
import { FormAlert } from "@/components/auth/AuthForm";
import { ErrorBlock, LoadingBlock } from "@/components/LoadingBlock";
import staffTexts from "@/i18n/staffTexts";
import { adminErrorMessage, formatDateTime } from "@/lib/admin";
import { useAuth } from "@/lib/auth";
import { errorCode, errorText } from "@/lib/errors";
import {
  fileSizeText,
  partnerFileLink,
  PARTNER_REQUEST_STATUSES,
  useSetPartnerRequest,
  useStaffPartnerRequests,
  type PartnerRequestStatus,
  type StaffPartnerRequest,
} from "@/lib/partnerRequests";
import { isAdminProfile } from "@/lib/staff";
import { noindex } from "@/lib/seo";
import { cn } from "@/lib/utils";

/*
 * «Заявки партнёров» (docs/partners.md, «Стать партнёром»): requests from
 * /partnership for admins and moderators. Each request: the company, the
 * contact (an email link with the subject filled in, the phone, the site),
 * the message, the files (signed links, 10 minutes), the sender's account,
 * a status and an internal note. Every change goes to the journal.
 */

type Search = { status?: PartnerRequestStatus };

export const Route = createFileRoute("/admin/partner-requests")({
  head: () => ({ meta: [noindex()] }),
  validateSearch: (s: Record<string, unknown>): Search =>
    PARTNER_REQUEST_STATUSES.includes(s["status"] as PartnerRequestStatus)
      ? { status: s["status"] as PartnerRequestStatus }
      : {},
  component: PartnerRequestsPage,
});

const t = staffTexts.admin.partnerRequests;

const TONE: Record<PartnerRequestStatus, "muted" | "warning" | "destructive" | "success"> = {
  new: "warning",
  in_progress: "muted",
  accepted: "success",
  declined: "muted",
  spam: "destructive",
};

/** The function is missing: the migration is not applied yet. */
const notReady = (error: unknown) => {
  const code = (error as { code?: string } | null)?.code;
  return code === "PGRST202" || code === "42883";
};

/** The database's own text for our errors, the shared admin messages otherwise. */
const message = (error: unknown) =>
  errorCode(error)?.startsWith("partner_request_") ? errorText(error) : adminErrorMessage(error);

function PartnerRequestsPage() {
  const search = Route.useSearch();
  const navigate = Route.useNavigate();
  const status = search.status ?? null;
  const list = useStaffPartnerRequests(status);
  const counts = list.data?.counts;

  return (
    <div>
      <AdminPageHeader title={t.title} count={counts?.all} />
      <p className="-mt-2 mb-5 max-w-3xl text-[14px] text-muted-foreground">{t.hint}</p>
      <div aria-label={t.filtersLabel}>
        <SegmentedTabs<PartnerRequestStatus | "all">
          value={status ?? "all"}
          onChange={(v) =>
            void navigate({ search: v === "all" ? {} : { status: v }, replace: true })
          }
          items={[
            { value: "all", label: t.filters.all, count: counts?.all },
            ...PARTNER_REQUEST_STATUSES.map((s) => ({
              value: s,
              label: t.filters[s],
              count: counts?.[s],
            })),
          ]}
        />
      </div>

      {list.isPending ? (
        <LoadingBlock />
      ) : list.isError ? (
        notReady(list.error) ? (
          <FormAlert>{t.migration}</FormAlert>
        ) : (
          <ErrorBlock onRetry={() => void list.refetch()} />
        )
      ) : list.data.items.length === 0 ? (
        <p className="rounded-[12px] border border-border bg-card px-4 py-10 text-center text-[14px] text-muted-foreground">
          {status ? t.emptyFilter : t.empty}
        </p>
      ) : (
        <ul className="flex flex-col gap-4">
          {list.data.items.map((r) => (
            <li key={r.id}>
              <RequestCard request={r} />
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function RequestCard({ request: r }: { request: StaffPartnerRequest }) {
  const { profile } = useAuth();
  const save = useSetPartnerRequest();
  const [status, setStatus] = useState<PartnerRequestStatus>(r.status);
  const [note, setNote] = useState(r.staff_note ?? "");
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  // A fresh read (another tab, another moderator) replaces what is shown.
  useEffect(() => {
    setStatus(r.status);
    setNote(r.staff_note ?? "");
  }, [r.status, r.staff_note]);
  const dirty = status !== r.status || note.trim() !== (r.staff_note ?? "");

  const subject = encodeURIComponent(t.replySubject.replace("{company}", r.company));
  const mailto = `mailto:${r.email}?subject=${subject}`;

  const onSave = () => {
    setError(null);
    setSaved(false);
    save.mutate(
      { id: r.id, status, note },
      { onSuccess: () => setSaved(true), onError: (e) => setError(message(e)) },
    );
  };

  return (
    <article
      data-testid="partner-request"
      className={cn(
        "rounded-[14px] border bg-card p-4 shadow-[var(--shadow-card)] md:p-5",
        r.status === "new" ? "border-warning/50" : "border-border",
      )}
    >
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="text-[18px] font-bold leading-snug text-foreground">{r.company}</h2>
            <Tag tone={TONE[r.status]}>{t.status[r.status]}</Tag>
            <Tag>{t.kinds[r.kind]}</Tag>
          </div>
          <p className="mt-1 text-[13px] text-muted-foreground">
            {t.received.replace("{date}", formatDateTime(r.created_at))} · {t.lang}:{" "}
            {t.langs[r.lang]}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <a
            href={mailto}
            className={cn(dialogButton, "bg-primary text-primary-foreground hover:bg-primary/90")}
          >
            <Mail className="h-4 w-4" />
            {t.reply}
          </a>
          {isAdminProfile(profile) && r.status === "accepted" ? (
            <Link
              to="/admin/partners"
              className={cn(dialogButton, "border border-border bg-card hover:bg-secondary")}
            >
              <Handshake className="h-4 w-4" />
              {t.addPartner}
            </Link>
          ) : null}
        </div>
      </header>

      <dl className="mt-4 grid gap-x-6 gap-y-2 text-[14px] sm:grid-cols-2">
        <Line icon={UserRound} label={t.contact}>
          {r.contact_name} ·{" "}
          <a href={mailto} className="font-medium text-primary hover:underline">
            {r.email}
          </a>
        </Line>
        {r.phone ? (
          <Line icon={Phone} label={t.phone}>
            <a href={`tel:${r.phone.replace(/[^\d+]/g, "")}`} className="hover:underline">
              {r.phone}
            </a>
          </Line>
        ) : null}
        {r.website ? (
          <Line icon={Globe2} label={t.website}>
            <a
              href={r.website}
              target="_blank"
              rel="noopener noreferrer nofollow"
              className="inline-flex items-center gap-1 break-all font-medium text-primary hover:underline"
            >
              {r.website.replace(/^https?:\/\//, "")}
              <ExternalLink className="h-3.5 w-3.5 shrink-0" />
            </a>
          </Line>
        ) : null}
        <Line icon={UserRound} label={t.sender}>
          <span className="text-muted-foreground">{t.sender}: </span>
          {r.user_id ? (
            r.sender_username ? (
              <Link
                to="/u/$username"
                params={{ username: r.sender_username }}
                className="hover:underline"
              >
                {r.sender_name ?? r.sender_username}
              </Link>
            ) : (
              (r.sender_name ?? "—")
            )
          ) : (
            <span className="text-muted-foreground">{t.senderDeleted}</span>
          )}
        </Line>
      </dl>

      <section className="mt-4">
        <h3 className="text-[12px] font-semibold uppercase tracking-wide text-muted-foreground">
          {t.message}
        </h3>
        <p className="mt-1.5 whitespace-pre-line break-words text-[15px] text-foreground">
          {r.message}
        </p>
      </section>

      <section className="mt-4">
        <h3 className="text-[12px] font-semibold uppercase tracking-wide text-muted-foreground">
          {t.files}
        </h3>
        {r.attachments.length === 0 ? (
          <p className="mt-1.5 text-[14px] text-muted-foreground">{t.noFiles}</p>
        ) : (
          <ul className="mt-2 flex flex-wrap gap-2">
            {r.attachments.map((f) => (
              <li key={f.path}>
                <FileButton path={f.path} name={f.name} size={f.size} />
              </li>
            ))}
          </ul>
        )}
      </section>

      <div className="mt-5 grid gap-3 border-t border-border pt-4 md:grid-cols-[200px_minmax(0,1fr)_auto] md:items-start">
        <label className="flex flex-col gap-1.5">
          <span className="text-[13px] font-semibold text-foreground">{t.statusLabel}</span>
          <select
            value={status}
            onChange={(e) => {
              setStatus(e.target.value as PartnerRequestStatus);
              setSaved(false);
            }}
            className={cn(dialogField, "h-10")}
          >
            {PARTNER_REQUEST_STATUSES.map((s) => (
              <option key={s} value={s}>
                {t.status[s]}
              </option>
            ))}
          </select>
        </label>
        <label className="flex flex-col gap-1.5">
          <span className="text-[13px] font-semibold text-foreground">{t.note}</span>
          <textarea
            value={note}
            rows={2}
            maxLength={2000}
            placeholder={t.notePlaceholder}
            onChange={(e) => {
              setNote(e.target.value);
              setSaved(false);
            }}
            className={cn(dialogField, "resize-y")}
          />
        </label>
        <div className="flex flex-col gap-1.5 md:pt-[22px]">
          <button
            type="button"
            onClick={onSave}
            disabled={!dirty || save.isPending}
            className={cn(dialogButton, "bg-primary text-primary-foreground hover:bg-primary/90")}
          >
            {save.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
            {t.save}
          </button>
          {saved && !dirty ? (
            <span role="status" className="text-[13px] text-success">
              {t.saved}
            </span>
          ) : null}
        </div>
      </div>
      {r.handled_at ? (
        <p className="mt-2 text-[13px] text-muted-foreground">
          {t.handled
            .replace("{name}", r.handled_by_name ?? "—")
            .replace("{date}", formatDateTime(r.handled_at))}
        </p>
      ) : null}
      {error ? (
        <div className="mt-3">
          <FormAlert>{error}</FormAlert>
        </div>
      ) : null}
    </article>
  );
}

function Line({
  icon: Icon,
  label,
  children,
}: {
  icon: typeof Mail;
  label: string;
  children: ReactNode;
}) {
  return (
    <div className="flex min-w-0 items-start gap-2">
      <Icon className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" />
      <dt className="sr-only">{label}</dt>
      <dd className="min-w-0 text-foreground">{children}</dd>
    </div>
  );
}

/** Opens a file by a signed link (the bucket is private) in a new tab. */
function FileButton({ path, name, size }: { path: string; name: string; size: number | null }) {
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const open = async () => {
    setBusy(true);
    setFailed(false);
    // Opened right away (a tab opened after an await is blocked as a popup).
    const tab = window.open("", "_blank");
    try {
      const url = await partnerFileLink(path);
      if (tab) tab.location.href = url;
      else window.location.href = url;
    } catch {
      tab?.close();
      setFailed(true);
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="flex flex-col gap-1">
      <button
        type="button"
        onClick={() => void open()}
        disabled={busy}
        title={t.openFile}
        className="inline-flex h-11 lg:h-10 max-w-[320px] items-center gap-2 rounded-[10px] border border-border bg-background px-3 text-[14px] font-medium text-foreground transition-colors duration-150 hover:bg-secondary disabled:opacity-60"
      >
        {busy ? (
          <Loader2 className="h-4 w-4 shrink-0 animate-spin" />
        ) : (
          <FileText className="h-4 w-4 shrink-0 text-primary" />
        )}
        <span className="truncate">{name}</span>
        {size ? (
          <span className="shrink-0 text-[12px] text-muted-foreground">
            {fileSizeText(size, "ru")}
          </span>
        ) : null}
      </button>
      {failed ? <span className="text-[12px] text-destructive">{t.fileFailed}</span> : null}
    </div>
  );
}
