import { Backpack, ChevronDown, EyeOff, Eye, Music, Rocket } from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { SITE_LANGS, type SiteLang } from "@/i18n";
import ru from "@/i18n/ru";
import staffTexts from "@/i18n/staffTexts";
import { errorText } from "@/lib/errors";
import { SHOP_ON } from "@/lib/shop";
import {
  ROLLOUT_FLAGS,
  useFlagRollouts,
  useSetFlagRollout,
  useSetSiteFlag,
  useSiteFlags,
  type FlagAudience,
  type FlagKey,
  type FlagRollout,
  type SiteFlagKey,
} from "@/lib/siteFlags";
import { cn } from "@/lib/utils";

const t = staffTexts.admin.overview.switches;
const tr = t.rollout;

/**
 * «Выключатели сайта» on the panel's overview (administrators): «Магазин для
 * туристов» for visitors (docs/shop.md, «Скрыть раздел») and «Дирижёр и
 * оркестр» in the footer (docs/agents-demo.md, «Выключатель»). One button
 * each, working at once (admin_set_site_flag). Below them, the new features
 * rolled out in stages (docs/flags.md): audience, share and languages
 * (admin_set_site_flag_rollout).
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
      <h3 className="mt-5 flex items-center gap-2 text-[14px] font-semibold text-foreground">
        <Rocket className="h-4 w-4 text-primary" aria-hidden />
        {tr.title}
      </h3>
      <p className="mt-0.5 text-[13px] text-muted-foreground">{tr.hint}</p>
      <RolloutRows />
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
          "inline-flex h-11 lg:h-10 shrink-0 items-center gap-2 rounded-[10px] px-4 text-[14px] font-semibold transition-colors duration-150 disabled:opacity-50",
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

/* ---------------- Rollout flags ---------------- */

const AUDIENCES: readonly FlagAudience[] = ["off", "staff", "percent", "all"];
const OFF: FlagRollout = { audience: "off", percent: null, langs: null };

function RolloutRows() {
  const rollouts = useFlagRollouts();
  return (
    <ul className="mt-3 flex flex-col divide-y divide-border">
      {ROLLOUT_FLAGS.map((key) => {
        const saved = rollouts[key] ?? OFF;
        // A new saved state (this panel or another tab) starts the row again.
        return <RolloutRow key={`${key}:${JSON.stringify(saved)}`} flag={key} saved={saved} />;
      })}
    </ul>
  );
}

/** «Выключена», «Только сотрудники», «25 % посетителей и сотрудники», «Все» (· языки). */
function rolloutState(r: FlagRollout): string {
  const state =
    r.audience === "all"
      ? tr.stateAll
      : r.audience === "staff"
        ? tr.stateStaff
        : r.audience === "percent"
          ? tr.statePercent.replace("{percent}", String(r.percent ?? 0))
          : tr.stateOff;
  return r.langs?.length && r.audience !== "off"
    ? tr.stateLangs.replace("{state}", state).replace("{langs}", r.langs.join(", "))
    : state;
}

function RolloutRow({ flag, saved }: { flag: FlagKey; saved: FlagRollout }) {
  const set = useSetFlagRollout();
  const [audience, setAudience] = useState<FlagAudience>(saved.audience);
  const [percent, setPercent] = useState<string>(String(saved.percent ?? 0));
  const [langs, setLangs] = useState<SiteLang[]>(saved.langs ?? []);
  const percentNum = Number(percent);
  const percentOk =
    percent.trim() !== "" && Number.isInteger(percentNum) && percentNum >= 0 && percentNum <= 100;
  const next: FlagRollout = {
    audience,
    percent: audience === "percent" ? percentNum : null,
    // None or all three: every language.
    langs: langs.length === 0 || langs.length === SITE_LANGS.length ? null : langs,
  };
  const changed =
    next.audience !== saved.audience ||
    next.percent !== saved.percent ||
    (next.langs ?? []).join() !== (saved.langs ?? []).join();
  const on = saved.audience !== "off";
  const name = tr.names[flag];
  const toggleLang = (lang: SiteLang) =>
    setLangs((ls) =>
      ls.includes(lang)
        ? ls.filter((l) => l !== lang)
        : SITE_LANGS.filter((l) => l === lang || ls.includes(l)),
    );
  return (
    <li
      className="flex flex-col gap-2 py-3 first:pt-0 last:pb-0"
      data-testid={`rollout-${flag}`}
      data-audience={saved.audience}
    >
      <div className="min-w-0">
        <p className="text-[15px] font-semibold text-foreground">{name}</p>
        <p
          className={cn("mt-0.5 text-[13px]", on ? "text-primary" : "text-muted-foreground")}
          data-testid="rollout-state"
        >
          {rolloutState(saved)}
        </p>
      </div>
      <div className="flex flex-wrap items-end gap-3">
        <label className="relative block">
          <span className="mb-1 block text-[12px] text-muted-foreground">{tr.audience}</span>
          <select
            value={audience}
            onChange={(e) => setAudience(e.target.value as FlagAudience)}
            aria-label={`${tr.audience}: ${name}`}
            className="h-11 lg:h-10 appearance-none rounded-[10px] border border-border bg-card pl-3 pr-9 text-[14px] text-foreground"
          >
            {AUDIENCES.map((a) => (
              <option key={a} value={a}>
                {tr.audiences[a]}
              </option>
            ))}
          </select>
          <ChevronDown
            className="pointer-events-none absolute bottom-3 right-3 h-4 w-4 text-muted-foreground"
            aria-hidden
          />
        </label>
        {audience === "percent" && (
          <label className="block">
            <span className="mb-1 block text-[12px] text-muted-foreground">{tr.percent}</span>
            <input
              type="number"
              inputMode="numeric"
              min={0}
              max={100}
              step={1}
              value={percent}
              onChange={(e) => setPercent(e.target.value)}
              aria-label={`${tr.percent}: ${name}`}
              aria-invalid={!percentOk}
              className={cn(
                "h-10 w-24 rounded-[10px] border bg-card px-3 text-[14px] text-foreground",
                percentOk ? "border-border" : "border-destructive",
              )}
            />
          </label>
        )}
        <fieldset className="block">
          <legend className="mb-1 block text-[12px] text-muted-foreground">
            {tr.langs}
            {langs.length === 0 && ` (${tr.langsAll})`}
          </legend>
          <div className="flex h-10 items-center gap-3">
            {SITE_LANGS.map((lang) => (
              <label
                key={lang}
                className="inline-flex items-center gap-1.5 text-[14px] text-foreground"
              >
                <input
                  type="checkbox"
                  checked={langs.includes(lang)}
                  onChange={() => toggleLang(lang)}
                  aria-label={`${tr.langs}: ${lang}`}
                  className="h-4 w-4 accent-primary"
                />
                {lang}
              </label>
            ))}
          </div>
        </fieldset>
        <button
          type="button"
          disabled={!changed || set.isPending || (audience === "percent" && !percentOk)}
          onClick={() =>
            set.mutate(
              { key: flag, ...next },
              {
                onSuccess: () => toast.success(tr.saved.replace("{name}", name)),
                onError: (e) => toast.error(errorText(e) || ru.auth.errors.generic),
              },
            )
          }
          className="inline-flex h-11 lg:h-10 shrink-0 items-center rounded-[10px] bg-primary px-4 text-[14px] font-semibold text-primary-foreground transition-colors duration-150 hover:bg-primary/90 disabled:opacity-50"
        >
          {tr.save}
        </button>
      </div>
    </li>
  );
}
