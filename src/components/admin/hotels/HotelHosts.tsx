import { Loader2, Pencil, Plus } from "lucide-react";
import { useState, type FormEvent, type ReactNode } from "react";
import { toast } from "sonner";
import { dialogField, SearchField, Tag } from "@/components/admin/AdminUi";
import { OwnerLink } from "@/components/admin/hotels/parts";
import { card, empty, neutral, primary, useLast } from "@/components/admin/moderation";
import { Fact, WhatsApp } from "@/components/admin/ModerationUi";
import { FormAlert } from "@/components/auth/AuthForm";
import type { FieldErrors } from "@/components/hotels/cabinet/forms";
import { ErrorBlock } from "@/components/LoadingBlock";
import { TableSkeleton } from "@/components/Skeletons";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Switch } from "@/components/ui/switch";
import staffTexts from "@/i18n/staffTexts";
import { formatDateTime } from "@/lib/admin";
import { formatWa } from "@/lib/contactLinks";
import { hotelErrorMessage, HOTEL_LIMITS, whatsappValid } from "@/lib/hotelCabinet";
import {
  useSaveStaffHotelHost,
  useStaffHotelHosts,
  type StaffHotelHost,
  type StaffHotelHostPayload,
} from "@/lib/hotelsStaff";
import { useRegions } from "@/lib/organizer";
import { cn } from "@/lib/utils";

const h = staffTexts.admin.hotels.hosts;

/** «Владельцы»: who rents out, with an account or without one. */
export function HotelHostsTab({ onOpen }: { onOpen: (id: string) => void }) {
  const [query, setQuery] = useState("");
  const list = useStaffHotelHosts(query);
  const [editing, setEditing] = useState<StaffHotelHost | "new" | null>(null);
  return (
    <div>
      <p className="mb-4 max-w-3xl text-[14px] text-muted-foreground">{h.hint}</p>
      <div className="mb-4 flex flex-wrap items-center gap-2">
        <SearchField
          value={query}
          onChange={setQuery}
          placeholder={h.search}
          className="w-full sm:w-80"
        />
        <button type="button" onClick={() => setEditing("new")} className={primary}>
          <Plus className="h-4 w-4" />
          {h.add}
        </button>
      </div>
      {list.isPending ? (
        <TableSkeleton />
      ) : !list.data ? (
        <ErrorBlock onRetry={() => void list.refetch()} />
      ) : list.data.length === 0 ? (
        <p className={empty}>{query ? h.notFound : h.empty}</p>
      ) : (
        <ul className="flex flex-col gap-3">
          {list.data.map((x) => (
            <li key={x.id}>
              <article data-testid="admin-hotel-host" className={card}>
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <h2 className="min-w-0 break-words text-[16px] font-semibold">
                    <OwnerLink id={x.id} name={x.name} />
                  </h2>
                  <HostTags host={x} />
                </div>
                <HostFacts host={x} />
                <div className="mt-3 flex flex-wrap gap-2 border-t border-border pt-3">
                  <button type="button" onClick={() => onOpen(x.id)} className={primary}>
                    {h.open}
                  </button>
                  <button type="button" onClick={() => setEditing(x)} className={neutral}>
                    <Pencil className="h-4 w-4" />
                    {h.edit}
                  </button>
                </div>
              </article>
            </li>
          ))}
        </ul>
      )}
      <HostDialog
        value={editing}
        onClose={() => setEditing(null)}
        // A new owner: the next step is their first property.
        onCreated={onOpen}
      />
    </div>
  );
}

export function HostTags({ host: x }: { host: StaffHotelHost }) {
  const tags: ReactNode[] = [];
  if (!x.is_active)
    tags.push(
      <Tag key="off" tone="destructive">
        {h.off}
      </Tag>,
    );
  if (x.account_blocked)
    tags.push(
      <Tag key="blocked" tone="destructive">
        {h.blocked}
      </Tag>,
    );
  if (!x.user_id) tags.push(<Tag key="account">{h.noAccount}</Tag>);
  else if (!x.has_telegram) tags.push(<Tag key="telegram">{h.noTelegram}</Tag>);
  return tags.length ? <span className="flex flex-wrap gap-1.5">{tags}</span> : null;
}

export function HostFacts({ host: x }: { host: StaffHotelHost }) {
  return (
    <dl className="mt-3 grid gap-x-6 gap-y-2 text-[14px] sm:grid-cols-2 lg:grid-cols-3">
      <Fact label="WhatsApp">{x.whatsapp ? <WhatsApp digits={x.whatsapp} /> : "—"}</Fact>
      <Fact label={h.account}>{x.account ?? h.noAccount}</Fact>
      <Fact label={h.region}>{x.region ?? "—"}</Fact>
      <Fact label={h.hotels}>{x.hotels}</Fact>
      <Fact label={h.requestsNew}>{x.requests_new}</Fact>
      <Fact label={h.since}>{formatDateTime(x.created_at)}</Fact>
    </dl>
  );
}

/** «Добавить владельца» or the fields of one. */
export function HostDialog({
  value,
  onClose,
  onCreated,
}: {
  value: StaffHotelHost | "new" | null;
  onClose: () => void;
  onCreated?: (id: string) => void;
}) {
  const shown = useLast(value);
  const [saving, setSaving] = useState(false);
  return (
    <Dialog open={!!value} onOpenChange={(open) => !open && !saving && onClose()}>
      <DialogContent className="max-h-[calc(100dvh-2rem)] max-w-[560px] overflow-y-auto rounded-[16px]">
        {shown ? (
          <HostForm
            key={shown === "new" ? "new" : shown.id}
            host={shown === "new" ? null : shown}
            onSaving={setSaving}
            onClose={onClose}
            onCreated={onCreated}
          />
        ) : null}
      </DialogContent>
    </Dialog>
  );
}

const FIELDS = ["name", "whatsapp", "region_id", "account"] as const;
type FieldKey = (typeof FIELDS)[number];

function HostForm({
  host,
  onSaving,
  onClose,
  onCreated,
}: {
  host: StaffHotelHost | null;
  onSaving: (saving: boolean) => void;
  onClose: () => void;
  onCreated?: ((id: string) => void) | undefined;
}) {
  const save = useSaveStaffHotelHost();
  const regions = useRegions();
  const [form, setForm] = useState({
    name: host?.name ?? "",
    whatsapp: host?.whatsapp ? formatWa(host.whatsapp) : "",
    region_id: host?.region_id ?? "",
    account: host?.account ?? "",
  });
  const [active, setActive] = useState(host?.is_active ?? true);
  const [errors, setErrors] = useState<FieldErrors>({});
  const [formError, setFormError] = useState<string | null>(null);

  const set = (key: FieldKey, value: string) => {
    setForm((f) => ({ ...f, [key]: value }));
    setErrors((e) => ({ ...e, [key]: undefined }));
  };

  const onSubmit = (event: FormEvent) => {
    event.preventDefault();
    if (save.isPending) return;
    setFormError(null);
    const found: FieldErrors = {};
    if (form.name.trim().length < HOTEL_LIMITS.nameMin)
      found["name"] = staffTexts.hotelCabinet.profile.errors.name;
    // An owner who never had a number (the samples, a deleted account) can be switched off without one.
    const noNumber = !!host && !host.whatsapp && !active && !form.whatsapp.trim();
    if (!noNumber && !whatsappValid(form.whatsapp))
      found["whatsapp"] = staffTexts.hotelCabinet.profile.errors.whatsapp;
    if (!form.region_id) found["region_id"] = staffTexts.hotelCabinet.profile.errors.region_id;
    setErrors(found);
    const first = Object.keys(found)[0];
    if (first) {
      document.getElementById(`hotel-owner-${first}`)?.focus();
      return;
    }
    const account = form.account.trim();
    const payload: StaffHotelHostPayload = {
      name: form.name.trim(),
      whatsapp: form.whatsapp.trim(),
      region_id: form.region_id,
      is_active: active,
      // Sent only when changed: an account may be shown by its name, which finds nobody.
      ...(account === (host?.account ?? "") ? {} : { account }),
    };
    onSaving(true);
    // A promise, not callbacks: the lists are read again before they are called.
    void save.mutateAsync({ id: host?.id ?? null, payload }).then(
      (id) => {
        onSaving(false);
        toast.success(host ? h.saved : h.created);
        onClose();
        if (!host) onCreated?.(id);
      },
      (e: unknown) => {
        onSaving(false);
        setFormError(hotelErrorMessage(e));
      },
    );
  };

  const field = (key: FieldKey, label: string, input: ReactNode, hint?: string) => (
    <div className="flex min-w-0 flex-col gap-1.5">
      <label htmlFor={`hotel-owner-${key}`} className="text-[14px] font-semibold text-foreground">
        {label}
      </label>
      {input}
      {errors[key] ? (
        <p id={`hotel-owner-${key}-error`} className="text-[13px] text-destructive">
          {errors[key]}
        </p>
      ) : hint ? (
        <p className="text-[13px] text-muted-foreground">{hint}</p>
      ) : null}
    </div>
  );
  const props = (key: FieldKey) => ({
    id: `hotel-owner-${key}`,
    value: form[key],
    "aria-invalid": !!errors[key],
    ...(errors[key] ? { "aria-describedby": `hotel-owner-${key}-error` } : {}),
    onChange: (e: { target: { value: string } }) => set(key, e.target.value),
    className: cn(dialogField, "h-10"),
  });

  return (
    <form onSubmit={onSubmit} noValidate className="flex flex-col gap-4">
      <DialogHeader className="pr-8 text-left">
        <DialogTitle className="text-[20px]">
          {host ? h.editTitle.replace("{name}", host.name) : h.add}
        </DialogTitle>
        <DialogDescription className="text-[14px]">{h.formHint}</DialogDescription>
      </DialogHeader>
      {field(
        "name",
        h.name,
        <input
          {...props("name")}
          type="text"
          maxLength={HOTEL_LIMITS.nameMax}
          autoComplete="off"
        />,
      )}
      {field(
        "whatsapp",
        "WhatsApp",
        <input {...props("whatsapp")} type="tel" maxLength={30} autoComplete="off" />,
        h.whatsappHint,
      )}
      {field(
        "region_id",
        h.region,
        <select {...props("region_id")}>
          <option value="">{h.regionNone}</option>
          {(regions.data ?? []).map((r) => (
            <option key={r.id} value={r.id}>
              {r.name_ru}
            </option>
          ))}
        </select>,
      )}
      {field(
        "account",
        h.account,
        <input
          {...props("account")}
          type="text"
          maxLength={200}
          autoComplete="off"
          autoCapitalize="none"
          spellCheck={false}
          placeholder="@nickname"
        />,
        h.accountHint,
      )}
      {host ? (
        <label className="flex items-start justify-between gap-4 rounded-[10px] bg-muted/60 px-3 py-2.5 text-[14px]">
          <span>
            <span className="block font-semibold text-foreground">{h.active}</span>
            <span className="block text-[13px] text-muted-foreground">{h.activeHint}</span>
          </span>
          <Switch checked={active} onCheckedChange={setActive} aria-label={h.active} />
        </label>
      ) : null}
      {formError ? <FormAlert>{formError}</FormAlert> : null}
      <DialogFooter className="gap-2 sm:gap-2">
        <button type="button" onClick={onClose} disabled={save.isPending} className={neutral}>
          {staffTexts.admin.shop.cancel}
        </button>
        <button type="submit" disabled={save.isPending} className={primary}>
          {save.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
          {h.save}
        </button>
      </DialogFooter>
    </form>
  );
}
