import { useQuery } from "@tanstack/react-query";
import { Link, useSearch } from "@tanstack/react-router";
import { BookOpen, Copy, Loader2, Smartphone } from "lucide-react";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { SectionTitle } from "@/components/account/EmptyState";
import { EsimQr } from "@/components/esim/EsimQr";
import { ErrorBlock } from "@/components/LoadingBlock";
import { ListSkeleton } from "@/components/Skeletons";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { formatDate, routeTo, useLang, useT } from "@/i18n";
import {
  destinationFlag,
  destinationName,
  esimErrorText,
  fetchEsimInstallation,
  kickEsimWorker,
  formatUsd,
  packageTitle,
  paymentText,
  useCancelEsimOrder,
  useMyEsimOrders,
  type EsimPayment,
  type EsimStage,
  type MyEsimOrder,
} from "@/lib/esim";
import { cn } from "@/lib/utils";

const STAGE_STYLE: Record<EsimStage, string> = {
  awaiting_payment: "bg-warning/15 text-warning",
  preparing: "bg-secondary text-primary",
  review: "bg-secondary text-primary",
  ready: "bg-primary text-primary-foreground",
  refund_pending: "bg-destructive/10 text-destructive",
  refunded: "bg-secondary text-muted-foreground",
  cancelled: "bg-secondary text-muted-foreground",
};

/** «Мои eSIM»: /account/esim, /en/account/esim, /ky/account/esim (?id= — a new order). */
export function MyEsimsPage() {
  const lang = useLang();
  const dict = useT();
  const t = dict.esim.my;
  const { id } = useSearch({ strict: false }) as { id?: string };
  const q = useMyEsimOrders();
  // No schedule: while an eSIM is being prepared, this page starts the worker.
  const waiting = q.data?.orders.some((o) => o.stage === "preparing" || o.stage === "review");
  useEffect(() => {
    if (!waiting) return;
    kickEsimWorker();
    const id = setInterval(kickEsimWorker, 15_000);
    return () => clearInterval(id);
  }, [waiting]);

  useEffect(() => {
    if (!id || !q.data) return;
    document.getElementById(`esim-${id}`)?.scrollIntoView({ block: "center" });
  }, [id, q.data]);

  return (
    <div>
      <SectionTitle>{t.title}</SectionTitle>
      <div className="mt-8">
        {q.isPending ? (
          <ListSkeleton />
        ) : q.isError ? (
          <ErrorBlock onRetry={() => void q.refetch()} />
        ) : q.data.orders.length === 0 ? (
          <div className="flex flex-col items-start gap-5 rounded-[16px] border border-border bg-card p-8 shadow-[var(--shadow-card)]">
            <span className="flex h-12 w-12 items-center justify-center rounded-[12px] bg-secondary text-primary">
              <Smartphone className="h-6 w-6" />
            </span>
            <p className="text-[15px] text-muted-foreground">{t.empty}</p>
            <Link
              to={routeTo(lang, "/esim")}
              className="inline-flex h-11 items-center justify-center rounded-[12px] bg-primary px-5 text-[15px] font-semibold text-primary-foreground transition-colors duration-150 hover:bg-primary/90"
            >
              {t.browse}
            </Link>
          </div>
        ) : (
          <ul className="flex flex-col gap-5">
            {q.data.orders.map((o) => (
              <li key={o.id} id={`esim-${o.id}`}>
                <OrderCard order={o} payment={q.data.payment} highlighted={o.id === id} />
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}

function OrderCard({
  order,
  payment,
  highlighted,
}: {
  order: MyEsimOrder;
  payment: EsimPayment;
  highlighted: boolean;
}) {
  const lang = useLang();
  const dict = useT();
  const t = dict.esim.my;
  const stageText = t[`stage_${order.stage}`];
  const date = formatDate(lang, new Date(order.created_at), { day: "numeric", month: "long" });

  return (
    <article
      className={cn(
        "rounded-[16px] border bg-card p-5 shadow-[var(--shadow-card)] md:p-6",
        highlighted ? "border-primary" : "border-border",
      )}
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 className="text-[18px] font-bold leading-snug text-foreground">
            <span aria-hidden>{destinationFlag(order.package.destination_code)} </span>
            {destinationName(lang, order.package.destination_code)} ·{" "}
            {packageTitle(lang, dict.esim.shop.perDay, order.package)}
          </h2>
          <p className="mt-1 text-[14px] text-muted-foreground">
            {t.order.replace("{n}", String(order.number))} · {date} · {formatUsd(order.price_usd)}
          </p>
        </div>
        <span
          className={cn(
            "rounded-full px-3 py-1 text-[13px] font-semibold",
            STAGE_STYLE[order.stage],
          )}
        >
          {stageText}
        </span>
      </div>

      <div className="mt-4">
        {order.stage === "awaiting_payment" ? (
          <PayBlock order={order} payment={payment} />
        ) : order.stage === "preparing" ? (
          <p className="flex items-center gap-2 text-[15px] text-foreground">
            <Loader2 className="h-4 w-4 animate-spin text-primary" aria-hidden />
            {t.preparing}
          </p>
        ) : order.stage === "review" ? (
          <p className="text-[15px] text-foreground">{t.review}</p>
        ) : order.stage === "ready" ? (
          <ReadyBlock order={order} />
        ) : (
          <p className="text-[15px] text-muted-foreground">
            {order.stage === "refund_pending"
              ? t.refundPending
              : order.stage === "refunded"
                ? t.refunded
                : t.cancelled}
          </p>
        )}
      </div>
    </article>
  );
}

function PayBlock({ order, payment }: { order: MyEsimOrder; payment: EsimPayment }) {
  const lang = useLang();
  const dict = useT();
  const t = dict.esim.my;
  const cancel = useCancelEsimOrder();
  const [asking, setAsking] = useState(false);
  const text = paymentText(payment, lang);

  return (
    <div className="flex flex-col gap-4 md:flex-row md:items-start">
      <div className="min-w-0 flex-1">
        <h3 className="text-[16px] font-semibold text-foreground">{t.payTitle}</h3>
        <p className="mt-2 text-[15px] text-foreground">
          {t.amount}: <strong>{formatUsd(order.price_usd)}</strong>
        </p>
        <p className="mt-1 text-[15px] text-foreground">
          {t.purpose.replace("{n}", String(order.number))}
        </p>
        <p className="mt-3 whitespace-pre-line text-[15px] text-foreground">
          {text ?? t.noInstructions}
        </p>
        <p className="mt-3 text-[14px] text-muted-foreground">{t.payAfter}</p>
        <button
          type="button"
          onClick={() => setAsking(true)}
          className="mt-4 inline-flex h-10 items-center rounded-[12px] border border-border px-4 text-[14px] font-semibold text-foreground transition-colors duration-150 hover:bg-secondary"
        >
          {t.cancel}
        </button>
      </div>
      {payment.qr_url ? (
        <img
          src={payment.qr_url}
          alt={t.payTitle}
          width={200}
          height={200}
          className="h-[200px] w-[200px] shrink-0 rounded-[12px] border border-border bg-white object-contain p-2"
        />
      ) : null}

      <AlertDialog open={asking} onOpenChange={setAsking}>
        <AlertDialogContent className="rounded-[16px]">
          <AlertDialogHeader>
            <AlertDialogTitle>
              {t.cancelConfirm.replace("{n}", String(order.number))}
            </AlertDialogTitle>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t.cancelKeep}</AlertDialogCancel>
            <AlertDialogAction
              onClick={() =>
                cancel.mutate(order.id, {
                  onError: (e) => toast.error(esimErrorText(lang, e, dict.common.genericError)),
                })
              }
            >
              {t.cancel}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}

function ReadyBlock({ order }: { order: MyEsimOrder }) {
  const lang = useLang();
  const t = useT().esim.my;
  const [open, setOpen] = useState(false);
  const expires = order.esim_expires_at
    ? formatDate(lang, new Date(order.esim_expires_at), {
        day: "numeric",
        month: "long",
        year: "numeric",
      })
    : null;

  return (
    <div>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[14px] text-muted-foreground">
        {order.iccid ? (
          <span>
            {t.iccid}: {order.iccid}
          </span>
        ) : null}
        {expires ? <span>{t.expires.replace("{date}", expires)}</span> : null}
      </div>
      <div className="mt-4 flex flex-wrap items-center gap-x-5 gap-y-3">
        <button
          type="button"
          aria-expanded={open}
          onClick={() => setOpen((v) => !v)}
          className="inline-flex h-11 items-center justify-center rounded-[12px] bg-primary px-5 text-[15px] font-semibold text-primary-foreground transition-colors duration-150 hover:bg-primary/90"
        >
          {open ? t.hide : t.show}
        </button>
        <Link
          to={routeTo(lang, "/esim")}
          hash="guide"
          className="inline-flex items-center gap-2 text-[15px] font-medium text-primary hover:underline"
        >
          <BookOpen className="h-4 w-4" aria-hidden />
          {t.guideLink}
        </Link>
      </div>
      {open ? <Installation orderId={order.id} /> : null}
    </div>
  );
}

/** The QR code and the details: fetched when shown, dropped from memory when hidden. */
function Installation({ orderId }: { orderId: string }) {
  const t = useT().esim.my;
  const q = useQuery({
    queryKey: ["esim", "installation", orderId],
    queryFn: () => fetchEsimInstallation(orderId),
    staleTime: Infinity,
    gcTime: 0,
    retry: 1,
  });

  if (q.isPending) {
    return (
      <p className="mt-4 flex items-center gap-2 text-[15px] text-muted-foreground">
        <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
      </p>
    );
  }
  if (q.isError) return <p className="mt-4 text-[15px] text-destructive">{t.loadError}</p>;

  const d = q.data;
  return (
    <div className="mt-5 grid gap-6 md:grid-cols-[auto_minmax(0,1fr)]">
      <div>
        <EsimQr value={d.activationCode} label={t.installTitle} />
        <p className="mt-3 max-w-[232px] text-[13px] text-muted-foreground">{t.secret}</p>
      </div>
      <div className="min-w-0">
        <h3 className="text-[16px] font-semibold text-foreground">{t.installTitle}</h3>
        <p className="mt-2 text-[15px] text-foreground">{t.scanHint}</p>
        <ul className="mt-3 flex flex-col gap-1 text-[14px] text-muted-foreground">
          <li>{t.ios}</li>
          <li>{t.android}</li>
        </ul>
        <h4 className="mt-5 text-[15px] font-semibold text-foreground">{t.manual}</h4>
        <dl className="mt-2 flex flex-col gap-3">
          <Field label={t.smdp} value={d.smdpAddress} />
          <Field label={t.matchingId} value={d.matchingId} />
          <Field label={t.activationCode} value={d.activationCode} />
          {d.apn ? <Field label={t.apn} value={d.apn} /> : null}
        </dl>
      </div>
    </div>
  );
}

function Field({ label, value }: { label: string; value: string }) {
  const t = useT().esim.my;
  const copy = () =>
    void navigator.clipboard?.writeText(value).then(
      () => toast.success(t.copied),
      () => {},
    );
  return (
    <div>
      <dt className="text-[13px] text-muted-foreground">{label}</dt>
      <dd className="mt-1 flex items-center gap-2">
        <code className="min-w-0 flex-1 break-all rounded-[8px] bg-secondary px-3 py-2 text-[14px] text-foreground">
          {value}
        </code>
        <button
          type="button"
          onClick={copy}
          aria-label={`${t.copy}: ${label}`}
          className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-[10px] border border-border text-muted-foreground transition-colors duration-150 hover:bg-secondary hover:text-foreground"
        >
          <Copy className="h-4 w-4" aria-hidden />
        </button>
      </dd>
    </div>
  );
}
