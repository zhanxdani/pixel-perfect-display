import { Backpack, EyeOff, Eye, Music } from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { toast } from "sonner";
import ru from "@/i18n/ru";
import { errorText } from "@/lib/errors";
import { SHOP_ON } from "@/lib/shop";
import { useSetSiteFlag, useSiteFlags, type SiteFlagKey } from "@/lib/siteFlags";
import { cn } from "@/lib/utils";

const t = ru.admin.overview.switches;

/**
 * «Выключатели сайта» on the panel's overview (administrators): «Магазин для
 * туристов» for visitors (docs/shop.md, «Скрыть раздел») and «Дирижёр и
 * оркестр» in the footer (docs/agents-demo.md, «Выключатель»). One button
 * each, working at once (admin_set_site_flag).
 */
export function SiteSwitchesCard() {
  return (
    <section
      className="mb-4 rounded-[12px] border border-border bg-card p-4 shadow-[var(--shadow-card)]"
      data-testid="site-switches"
    >
      <h2 className="text-[14px] font-semibold text-foreground">{t.title}</h2>
      <p className="mt-0.5 text-[13px] text-muted-foreground">{t.hint}</p>
      <ul className="mt-3 flex flex-col divide-y divide-border">
        <ShopSwitchRow />
        <CreditSwitchRow />
      </ul>
    </section>
  );
}

/** «Снаряжение» (the shop): also on /admin/shop for administrators. */
export function ShopSwitchRow({ asCard = false }: { asCard?: boolean }) {
  const on = useSiteFlags().shop;
  return (
    <SwitchRow
      flag="shop"
      on={on}
      icon={Backpack}
      title={t.shop}
      state={!SHOP_ON ? t.shopEnvOff : on ? t.shopOn : t.shopOff}
      hide={t.shopHide}
      show={t.shopShow}
      hidden={t.shopHidden}
      shown={t.shopShown}
      disabled={!SHOP_ON}
      asCard={asCard}
    />
  );
}

function CreditSwitchRow() {
  const on = useSiteFlags().agents_credit;
  return (
    <SwitchRow
      flag="agents_credit"
      on={on}
      icon={Music}
      title={t.credit}
      state={on ? t.creditOn : t.creditOff}
      hide={t.creditHide}
      show={t.creditShow}
      hidden={t.creditHidden}
      shown={t.creditShown}
    />
  );
}

function SwitchRow({
  flag,
  on,
  icon: Icon,
  title,
  state,
  hide,
  show,
  hidden,
  shown,
  disabled = false,
  asCard = false,
}: {
  flag: SiteFlagKey;
  on: boolean;
  icon: LucideIcon;
  title: string;
  state: string;
  hide: string;
  show: string;
  hidden: string;
  shown: string;
  disabled?: boolean;
  asCard?: boolean;
}) {
  const set = useSetSiteFlag();
  const Tag = asCard ? "div" : "li";
  return (
    <Tag
      className={cn(
        "flex flex-wrap items-center gap-3 py-3",
        asCard && "mb-5 max-w-3xl rounded-[12px] border border-border bg-card px-4",
        !asCard && "first:pt-0 last:pb-0",
      )}
      data-testid={`switch-${flag}`}
      data-on={on ? "true" : "false"}
    >
      <span
        className={cn(
          "flex h-9 w-9 shrink-0 items-center justify-center rounded-[10px]",
          on ? "bg-secondary text-primary" : "bg-warning/10 text-warning",
        )}
      >
        <Icon className="h-4 w-4" aria-hidden />
      </span>
      <div className="min-w-0 flex-1">
        <p className="text-[15px] font-semibold text-foreground">{title}</p>
        <p className={cn("mt-0.5 text-[13px]", on ? "text-muted-foreground" : "text-warning")}>
          {state}
        </p>
      </div>
      <button
        type="button"
        disabled={disabled || set.isPending}
        onClick={() =>
          set.mutate(
            { key: flag, on: !on },
            {
              onSuccess: () => toast.success(on ? hidden : shown),
              onError: (e) => toast.error(errorText(e) || ru.auth.errors.generic),
            },
          )
        }
        className={cn(
          "inline-flex h-10 shrink-0 items-center gap-2 rounded-[10px] px-4 text-[14px] font-semibold transition-colors duration-150 disabled:opacity-50",
          on
            ? "border border-border bg-card text-destructive hover:bg-destructive/5"
            : "bg-primary text-primary-foreground hover:bg-primary/90",
        )}
      >
        {on ? <EyeOff className="h-4 w-4" aria-hidden /> : <Eye className="h-4 w-4" aria-hidden />}
        {on ? hide : show}
      </button>
    </Tag>
  );
}
