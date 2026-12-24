import { createFileRoute } from "@tanstack/react-router";
import { Loader2, Pencil, Plus, Trash2, X } from "lucide-react";
import { useEffect, useMemo, useState, type FormEvent, type ReactNode } from "react";
import { toast } from "sonner";
import {
  AdminPageHeader,
  dialogButton,
  dialogField,
  rowButton,
  SearchField,
  table,
  TableMessage,
} from "@/components/admin/AdminUi";
import { SegmentedTabs } from "@/components/SegmentedTabs";
import { FormAlert } from "@/components/auth/AuthForm";
import { ErrorBlock } from "@/components/LoadingBlock";
import { TableSkeleton } from "@/components/Skeletons";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Switch } from "@/components/ui/switch";
import { ActivityIcon } from "@/components/world/ActivityIcon";
import ru from "@/i18n/ru";
import staffTexts from "@/i18n/staffTexts";
import { errorText } from "@/lib/errors";
import { staffHead } from "@/lib/seo";
import { cn } from "@/lib/utils";
import {
  ACTIVITY_ICON_KEYS,
  countryFlag,
  fold,
  useWorldReference,
  WORLD_CONTINENTS,
  type WorldCountry,
} from "@/lib/world";
import {
  useDeleteCollection,
  useMergeCustomActivity,
  useMergeCustomCity,
  useSaveActivity,
  useSaveCity,
  useSaveCollection,
  useStaffWorld,
  type StaffActivity,
  type StaffCity,
  type StaffCollection,
  type StaffCustomActivity,
  type StaffCustomCity,
  type StaffWorld,
} from "@/lib/worldAdmin";

const t = staffTexts.admin.world;
const errorMessage = (e: unknown) => errorText(e) || ru.auth.errors.generic;

export const Route = createFileRoute("/admin/world")({
  head: staffHead((s) => `${s.admin.world.title} — Tourricon`),
  component: WorldAdminPage,
});

type Tab = "collections" | "activities" | "cities" | "custom";

/**
 * /admin/world «Направления» (docs/world-tours.md): the home page's
 * collections, the reference's activities and cities, and the operators' own
 * cities and activities to add to it. Admins and moderators.
 */
function WorldAdminPage() {
  const world = useStaffWorld();
  const [tab, setTab] = useState<Tab>("collections");
  const data = world.data;
  return (
    <div>
      <AdminPageHeader title={t.title} />
      <p className="mb-6 max-w-3xl text-[14px] text-muted-foreground">{t.hint}</p>
      <SegmentedTabs
        value={tab}
        onChange={setTab}
        items={[
          { value: "collections", label: t.tabs.collections, count: data?.collections.length },
          { value: "activities", label: t.tabs.activities, count: data?.activities.length },
          { value: "cities", label: t.tabs.cities, count: data?.cities.length },
          {
            value: "custom",
            label: t.tabs.custom,
            count: data ? data.custom_cities.length + data.custom_activities.length : undefined,
          },
        ]}
      />
      {world.isPending ? (
        <TableSkeleton />
      ) : world.isError || !data ? (
        <ErrorBlock onRetry={() => void world.refetch()} />
      ) : tab === "collections" ? (
        <CollectionsTab data={data} />
      ) : tab === "activities" ? (
        <ActivitiesTab data={data} />
      ) : tab === "cities" ? (
        <CitiesTab data={data} />
      ) : (
        <CustomTab data={data} />
      )}
    </div>
  );
}

const addButton = cn(dialogButton, "mb-4 bg-primary text-primary-foreground hover:bg-primary/90");

/* ---------------- Collections ---------------- */

function CollectionsTab({ data }: { data: StaffWorld }) {
  const [edit, setEdit] = useState<StaffCollection | "new" | null>(null);
  const ref = useWorldReference("ru");
  const countryName = (code: string) =>
    ref.data?.countries.find((c) => c.code === code)?.name ?? code;
  const activityName = (slug: string) =>
    data.activities.find((a) => a.slug === slug)?.name_ru ?? slug;
  return (
    <section aria-labelledby="world-collections">
      <h2 id="world-collections" className="text-[18px] font-bold text-foreground">
        {t.collections.title}
      </h2>
      <p className="mb-3 mt-1 max-w-3xl text-[14px] text-muted-foreground">{t.collections.text}</p>
      <button type="button" className={addButton} onClick={() => setEdit("new")}>
        <Plus className="h-4 w-4" />
        {t.collections.add}
      </button>
      <div className={table.wrap}>
        <table className={table.table}>
          <thead>
            <tr>
              <th className={table.th}>{t.collections.name}</th>
              <th className={cn(table.th, "hidden md:table-cell")}>{t.collections.rule}</th>
              <th className={cn(table.th, "text-right")}>{t.collections.tours}</th>
              <th className={table.th}>{t.collections.state}</th>
              <th className={table.th}>
                <span className="sr-only">{t.edit}</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {data.collections.length === 0 ? (
              <TableMessage colSpan={5}>{t.collections.empty}</TableMessage>
            ) : (
              data.collections.map((c) => (
                <tr key={c.id} className={table.row} data-testid="collection-row">
                  <td className={table.td}>
                    <span className="font-semibold text-foreground">
                      {c.emoji ? <span className="mr-1.5">{c.emoji}</span> : null}
                      {c.name_ru}
                    </span>
                  </td>
                  <td
                    className={cn(
                      table.td,
                      "hidden text-[13px] text-muted-foreground md:table-cell",
                    )}
                  >
                    {[
                      ...c.continents.map(
                        (x) => ru.world.continents[x as keyof typeof ru.world.continents] ?? x,
                      ),
                      ...c.countries.map((x) => `${countryFlag(x)} ${countryName(x)}`),
                      ...c.activities.map(activityName),
                      c.flight ? ru.world.withFlight : "",
                      c.all_inclusive ? ru.world.allInclusive : "",
                    ]
                      .filter(Boolean)
                      .join(" · ") || t.collections.anyTour}
                  </td>
                  <td className={cn(table.td, "text-right tabular-nums")}>{c.tours_count}</td>
                  <td className={cn(table.td, "text-[13px]")}>
                    {!c.is_active ? (
                      <span className="text-muted-foreground">{t.off}</span>
                    ) : c.tours_count === 0 ? (
                      <span className="text-muted-foreground">{t.collections.noTours}</span>
                    ) : (
                      <span className="font-semibold text-success">{t.collections.shown}</span>
                    )}
                  </td>
                  <td className={cn(table.td, "text-right")}>
                    <button
                      type="button"
                      className={cn(rowButton, "text-primary hover:bg-secondary")}
                      onClick={() => setEdit(c)}
                      aria-label={`${t.edit}: ${c.name_ru}`}
                    >
                      <Pencil className="h-4 w-4" />
                      {t.edit}
                    </button>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
      <CollectionDialog
        value={edit}
        onClose={() => setEdit(null)}
        activities={data.activities}
        countries={ref.data?.countries ?? []}
      />
    </section>
  );
}

function CollectionDialog({
  value,
  onClose,
  activities,
  countries,
}: {
  value: StaffCollection | "new" | null;
  onClose: () => void;
  activities: StaffActivity[];
  countries: WorldCountry[];
}) {
  const save = useSaveCollection();
  const remove = useDeleteCollection();
  const [form, setForm] = useState(() => collectionForm(null));
  const [error, setError] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const editing = value && value !== "new" ? value : null;

  useEffect(() => {
    if (!value) return;
    setForm(collectionForm(value === "new" ? null : value));
    setError(null);
    setConfirmDelete(false);
  }, [value]);

  const set = <K extends keyof typeof form>(k: K, v: (typeof form)[K]) =>
    setForm((f) => ({ ...f, [k]: v }));
  const toggle = (list: string[], v: string) =>
    list.includes(v) ? list.filter((x) => x !== v) : [...list, v];

  const submit = () => {
    if (form.name_ru.trim().length < 2) return setError(t.nameRequired);
    setError(null);
    save.mutate(
      {
        ...(editing ? { id: editing.id } : {}),
        ...form,
        sort_order: Number(form.sort_order) || 0,
      },
      {
        onSuccess: () => {
          toast.success(t.saved);
          onClose();
        },
        onError: (e) => setError(errorMessage(e)),
      },
    );
  };
  const del = () => {
    if (!editing) return;
    if (!confirmDelete) return setConfirmDelete(true);
    remove.mutate(editing.id, {
      onSuccess: () => {
        toast.success(t.collections.deleted);
        onClose();
      },
      onError: (e) => setError(errorMessage(e)),
    });
  };
  const free = countries.filter((c) => c.code !== "KG" && !form.countries.includes(c.code));

  return (
    <FormDialog
      open={!!value}
      title={editing ? t.collections.editTitle : t.collections.newTitle}
      error={error}
      pending={save.isPending || remove.isPending}
      onClose={onClose}
      onSubmit={submit}
      extra={
        editing ? (
          <button
            type="button"
            onClick={del}
            disabled={remove.isPending}
            className={cn(dialogButton, "mr-auto text-destructive hover:bg-destructive/5")}
          >
            <Trash2 className="h-4 w-4" />
            {confirmDelete ? t.collections.deleteConfirm : t.collections.delete}
          </button>
        ) : null
      }
    >
      <NameFields form={form} onChange={(k, v) => set(k, v)} max={60} />
      <TextField
        label={t.collections.emoji}
        value={form.emoji}
        maxLength={8}
        placeholder="🏖️"
        onChange={(v) => set("emoji", v)}
      />
      <Group label={t.collections.continents}>
        {WORLD_CONTINENTS.map((c) => (
          <ToggleChip
            key={c}
            on={form.continents.includes(c)}
            onClick={() => set("continents", toggle(form.continents, c))}
          >
            {ru.world.continents[c]}
          </ToggleChip>
        ))}
      </Group>
      <Group label={t.collections.countries}>
        {form.countries.map((code) => (
          <span
            key={code}
            className="inline-flex h-9 items-center gap-1 rounded-full border border-primary bg-secondary pl-3 pr-1 text-[13.5px] font-semibold text-primary"
          >
            {countryFlag(code)} {countries.find((c) => c.code === code)?.name ?? code}
            <button
              type="button"
              aria-label={`${t.remove}: ${code}`}
              onClick={() =>
                set(
                  "countries",
                  form.countries.filter((x) => x !== code),
                )
              }
              className="flex h-11 lg:h-7 w-11 lg:w-7 items-center justify-center rounded-full hover:bg-primary/10"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </span>
        ))}
        <select
          aria-label={t.collections.addCountry}
          value=""
          onChange={(e) => e.target.value && set("countries", [...form.countries, e.target.value])}
          className={cn(dialogField, "h-9 w-auto py-0")}
        >
          <option value="">{t.collections.addCountry}</option>
          {free.map((c) => (
            <option key={c.code} value={c.code}>
              {countryFlag(c.code)} {c.name}
            </option>
          ))}
        </select>
      </Group>
      <Group label={t.collections.activities}>
        {activities
          .filter((a) => a.is_active || form.activities.includes(a.slug))
          .map((a) => (
            <ToggleChip
              key={a.slug}
              on={form.activities.includes(a.slug)}
              onClick={() => set("activities", toggle(form.activities, a.slug))}
            >
              <ActivityIcon icon={a.icon} />
              {a.name_ru}
            </ToggleChip>
          ))}
      </Group>
      <SwitchRow
        label={ru.world.withFlight}
        checked={form.flight}
        onChange={(v) => set("flight", v)}
      />
      <SwitchRow
        label={ru.world.allInclusive}
        checked={form.all_inclusive}
        onChange={(v) => set("all_inclusive", v)}
      />
      <div className="grid grid-cols-2 gap-4">
        <TextField
          label={t.order}
          value={form.sort_order}
          maxLength={4}
          onChange={(v) => set("sort_order", v.replace(/[^\d]/g, ""))}
        />
        <SwitchRow
          label={t.collections.active}
          checked={form.is_active}
          onChange={(v) => set("is_active", v)}
        />
      </div>
      <p className="text-[13px] text-muted-foreground">{t.collections.ruleHint}</p>
    </FormDialog>
  );
}

function collectionForm(c: StaffCollection | null) {
  return {
    name_ru: c?.name_ru ?? "",
    name_en: c?.name_en ?? "",
    name_ky: c?.name_ky ?? "",
    emoji: c?.emoji ?? "",
    countries: c?.countries ?? [],
    continents: c?.continents ?? [],
    activities: c?.activities ?? [],
    flight: c?.flight ?? false,
    all_inclusive: c?.all_inclusive ?? false,
    sort_order: String(c?.sort_order ?? 0),
    is_active: c?.is_active ?? true,
  };
}

/* ---------------- Activities ---------------- */

function ActivitiesTab({ data }: { data: StaffWorld }) {
  const [edit, setEdit] = useState<StaffActivity | "new" | null>(null);
  return (
    <section aria-labelledby="world-activities">
      <h2 id="world-activities" className="text-[18px] font-bold text-foreground">
        {t.activities.title}
      </h2>
      <p className="mb-3 mt-1 max-w-3xl text-[14px] text-muted-foreground">{t.activities.text}</p>
      <button type="button" className={addButton} onClick={() => setEdit("new")}>
        <Plus className="h-4 w-4" />
        {t.activities.add}
      </button>
      <div className={table.wrap}>
        <table className={table.table}>
          <thead>
            <tr>
              <th className={table.th}>{t.activities.name}</th>
              <th className={cn(table.th, "hidden md:table-cell")}>{t.nameEn}</th>
              <th className={cn(table.th, "hidden md:table-cell")}>{t.nameKy}</th>
              <th className={cn(table.th, "text-right")}>{t.tours}</th>
              <th className={table.th}>{t.state}</th>
              <th className={table.th}>
                <span className="sr-only">{t.edit}</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {data.activities.map((a) => (
              <tr key={a.id} className={table.row} data-testid="activity-row">
                <td className={table.td}>
                  <span className="inline-flex items-center gap-2 font-semibold text-foreground">
                    <ActivityIcon icon={a.icon} className="text-primary" />
                    {a.name_ru}
                  </span>
                </td>
                <td className={cn(table.td, "hidden text-muted-foreground md:table-cell")}>
                  {a.name_en}
                </td>
                <td className={cn(table.td, "hidden text-muted-foreground md:table-cell")}>
                  {a.name_ky ?? "—"}
                </td>
                <td className={cn(table.td, "text-right tabular-nums")}>{a.tours_count}</td>
                <td className={cn(table.td, "text-[13px]")}>
                  {a.is_active ? (
                    <span className="font-semibold text-success">{t.on}</span>
                  ) : (
                    <span className="text-muted-foreground">{t.off}</span>
                  )}
                </td>
                <td className={cn(table.td, "text-right")}>
                  <button
                    type="button"
                    className={cn(rowButton, "text-primary hover:bg-secondary")}
                    onClick={() => setEdit(a)}
                    aria-label={`${t.edit}: ${a.name_ru}`}
                  >
                    <Pencil className="h-4 w-4" />
                    {t.edit}
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <ActivityDialog value={edit} onClose={() => setEdit(null)} />
    </section>
  );
}

function ActivityDialog({
  value,
  fromCustom,
  onClose,
}: {
  value: StaffActivity | "new" | null;
  /** An operators' own activity: it becomes the new one in their tours. */
  fromCustom?: string | undefined;
  onClose: () => void;
}) {
  const save = useSaveActivity();
  const merge = useMergeCustomActivity();
  const editing = value && value !== "new" ? value : null;
  const [form, setForm] = useState(() => activityForm(null, undefined));
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    if (!value) return;
    setForm(activityForm(editing, fromCustom));
    setError(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value, fromCustom]);
  const set = <K extends keyof typeof form>(k: K, v: (typeof form)[K]) =>
    setForm((f) => ({ ...f, [k]: v }));

  const submit = () => {
    if (!form.name_ru.trim()) return setError(t.nameRequired);
    setError(null);
    save.mutate(
      {
        ...(editing ? { id: editing.id } : {}),
        icon: form.icon,
        name_ru: form.name_ru,
        name_en: form.name_en,
        name_ky: form.name_ky,
        ...(form.sort_order ? { sort_order: Number(form.sort_order) } : {}),
        is_active: form.is_active,
      },
      {
        onSuccess: (id) => {
          if (!fromCustom) {
            toast.success(t.saved);
            onClose();
            return;
          }
          merge.mutate(
            { name: fromCustom, activityId: id },
            {
              onSuccess: () => {
                toast.success(t.custom.added);
                onClose();
              },
              onError: (e) => setError(errorMessage(e)),
            },
          );
        },
        onError: (e) => setError(errorMessage(e)),
      },
    );
  };

  return (
    <FormDialog
      open={!!value}
      title={editing ? t.activities.editTitle : t.activities.newTitle}
      error={error}
      pending={save.isPending || merge.isPending}
      onClose={onClose}
      onSubmit={submit}
    >
      <NameFields form={form} onChange={(k, v) => set(k, v)} max={60} />
      <Group label={t.activities.icon}>
        {ACTIVITY_ICON_KEYS.map((key) => (
          <button
            key={key}
            type="button"
            role="radio"
            aria-checked={form.icon === key}
            aria-label={key}
            title={key}
            onClick={() => set("icon", key)}
            className={cn(
              "flex h-10 w-10 items-center justify-center rounded-[10px] border transition-colors duration-150",
              form.icon === key
                ? "border-primary bg-primary text-primary-foreground"
                : "border-border bg-card text-foreground hover:bg-secondary",
            )}
          >
            <ActivityIcon icon={key} className="h-5 w-5" />
          </button>
        ))}
      </Group>
      <div className="grid grid-cols-2 gap-4">
        <TextField
          label={t.order}
          value={form.sort_order}
          maxLength={4}
          onChange={(v) => set("sort_order", v.replace(/[^\d]/g, ""))}
        />
        <SwitchRow
          label={t.activities.active}
          checked={form.is_active}
          onChange={(v) => set("is_active", v)}
        />
      </div>
    </FormDialog>
  );
}

function activityForm(a: StaffActivity | null, fromCustom: string | undefined) {
  return {
    name_ru: a?.name_ru ?? fromCustom ?? "",
    name_en: a?.name_en ?? "",
    name_ky: a?.name_ky ?? "",
    icon: a?.icon ?? "other",
    sort_order: a ? String(a.sort_order) : "",
    is_active: a?.is_active ?? true,
  };
}

/* ---------------- Cities ---------------- */

const CITIES_SHOWN = 100;

function CitiesTab({ data }: { data: StaffWorld }) {
  const [edit, setEdit] = useState<StaffCity | "new" | null>(null);
  const [q, setQ] = useState("");
  const shown = useMemo(() => {
    const f = fold(q);
    return f
      ? data.cities.filter((c) =>
          [c.name_ru, c.name_en, c.name_ky ?? "", c.country_name].some((n) => fold(n).includes(f)),
        )
      : data.cities;
  }, [data.cities, q]);
  return (
    <section aria-labelledby="world-cities">
      <h2 id="world-cities" className="text-[18px] font-bold text-foreground">
        {t.cities.title}
      </h2>
      <p className="mb-3 mt-1 max-w-3xl text-[14px] text-muted-foreground">{t.cities.text}</p>
      <div className="mb-4 flex flex-wrap items-center gap-3">
        <button type="button" className={cn(addButton, "mb-0")} onClick={() => setEdit("new")}>
          <Plus className="h-4 w-4" />
          {t.cities.add}
        </button>
        <div className="w-full max-w-xs">
          <SearchField value={q} onChange={setQ} placeholder={t.cities.search} />
        </div>
      </div>
      <div className={table.wrap}>
        <table className={table.table}>
          <thead>
            <tr>
              <th className={table.th}>{t.cities.name}</th>
              <th className={table.th}>{t.cities.country}</th>
              <th className={cn(table.th, "hidden md:table-cell")}>{t.nameEn}</th>
              <th className={cn(table.th, "text-right")}>{t.tours}</th>
              <th className={table.th}>
                <span className="sr-only">{t.edit}</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {shown.length === 0 ? (
              <TableMessage colSpan={5}>{t.cities.none}</TableMessage>
            ) : (
              shown.slice(0, CITIES_SHOWN).map((c) => (
                <tr key={c.id} className={table.row} data-testid="city-row">
                  <td className={cn(table.td, "font-semibold text-foreground")}>{c.name_ru}</td>
                  <td className={table.td}>
                    {countryFlag(c.country)} {c.country_name}
                  </td>
                  <td className={cn(table.td, "hidden text-muted-foreground md:table-cell")}>
                    {c.name_en}
                  </td>
                  <td className={cn(table.td, "text-right tabular-nums")}>{c.tours_count}</td>
                  <td className={cn(table.td, "text-right")}>
                    <button
                      type="button"
                      className={cn(rowButton, "text-primary hover:bg-secondary")}
                      onClick={() => setEdit(c)}
                      aria-label={`${t.edit}: ${c.name_ru}`}
                    >
                      <Pencil className="h-4 w-4" />
                      {t.edit}
                    </button>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
      {shown.length > CITIES_SHOWN ? (
        <p className="mt-2 text-[13px] text-muted-foreground">
          {t.cities.more.replace("{n}", String(shown.length - CITIES_SHOWN))}
        </p>
      ) : null}
      <CityDialog value={edit} onClose={() => setEdit(null)} />
    </section>
  );
}

function CityDialog({
  value,
  fromCustom,
  onClose,
}: {
  value: StaffCity | "new" | null;
  /** An operators' own city (its country and name): it becomes this one in their routes. */
  fromCustom?: StaffCustomCity | undefined;
  onClose: () => void;
}) {
  const save = useSaveCity();
  const ref = useWorldReference("ru");
  const editing = value && value !== "new" ? value : null;
  const [form, setForm] = useState(() => cityForm(null, undefined));
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    if (!value) return;
    setForm(cityForm(editing, fromCustom));
    setError(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value, fromCustom]);
  const set = <K extends keyof typeof form>(k: K, v: (typeof form)[K]) =>
    setForm((f) => ({ ...f, [k]: v }));

  const submit = () => {
    if (!form.name_ru.trim()) return setError(t.nameRequired);
    if (!form.country) return setError(t.cities.countryRequired);
    setError(null);
    save.mutate(
      {
        ...(editing ? { id: editing.id } : {}),
        country: form.country,
        name_ru: form.name_ru,
        name_en: form.name_en,
        name_ky: form.name_ky,
        popular: form.popular ? Number(form.popular) : null,
        ...(fromCustom ? { from_custom: fromCustom.name } : {}),
      },
      {
        onSuccess: () => {
          toast.success(fromCustom ? t.custom.added : t.saved);
          onClose();
        },
        onError: (e) => setError(errorMessage(e)),
      },
    );
  };

  return (
    <FormDialog
      open={!!value}
      title={editing ? t.cities.editTitle : t.cities.newTitle}
      error={error}
      pending={save.isPending}
      onClose={onClose}
      onSubmit={submit}
    >
      {editing || fromCustom ? (
        <p className="text-[15px] font-semibold text-foreground">
          {countryFlag(form.country)}{" "}
          {ref.data?.countries.find((c) => c.code === form.country)?.name ?? form.country}
        </p>
      ) : (
        <label className="flex flex-col gap-1.5">
          <span className="text-[14px] font-semibold text-foreground">{t.cities.country}</span>
          <select
            value={form.country}
            onChange={(e) => set("country", e.target.value)}
            className={cn(dialogField, "h-10")}
          >
            <option value="">{t.cities.pickCountry}</option>
            {(ref.data?.countries ?? [])
              .filter((c) => c.code !== "KG")
              .map((c) => (
                <option key={c.code} value={c.code}>
                  {countryFlag(c.code)} {c.name}
                </option>
              ))}
          </select>
        </label>
      )}
      <NameFields form={form} onChange={(k, v) => set(k, v)} max={80} />
      <TextField
        label={t.cities.popular}
        hint={t.cities.popularHint}
        value={form.popular}
        maxLength={2}
        onChange={(v) => set("popular", v.replace(/[^\d]/g, ""))}
      />
    </FormDialog>
  );
}

function cityForm(c: StaffCity | null, fromCustom: StaffCustomCity | undefined) {
  return {
    country: c?.country ?? fromCustom?.country ?? "",
    name_ru: c?.name_ru ?? fromCustom?.name ?? "",
    name_en: c?.name_en ?? "",
    name_ky: c?.name_ky ?? "",
    popular: c?.popular ? String(c.popular) : "",
  };
}

/* ---------------- The operators' own ---------------- */

function CustomTab({ data }: { data: StaffWorld }) {
  const [newCity, setNewCity] = useState<StaffCustomCity | null>(null);
  const [newActivity, setNewActivity] = useState<StaffCustomActivity | null>(null);
  const mergeCity = useMergeCustomCity();
  const mergeActivity = useMergeCustomActivity();
  const [error, setError] = useState<string | null>(null);
  const done = () => toast.success(t.custom.merged);
  return (
    <div className="flex flex-col gap-10">
      <p className="max-w-3xl text-[14px] text-muted-foreground">{t.custom.text}</p>
      {error ? <FormAlert>{error}</FormAlert> : null}
      <section aria-labelledby="world-custom-cities">
        <h2 id="world-custom-cities" className="mb-3 text-[18px] font-bold text-foreground">
          {t.custom.cities}
        </h2>
        <div className={table.wrap}>
          <table className={table.table}>
            <thead>
              <tr>
                <th className={table.th}>{t.custom.name}</th>
                <th className={table.th}>{t.cities.country}</th>
                <th className={cn(table.th, "text-right")}>{t.tours}</th>
                <th className={table.th}>
                  <span className="sr-only">{t.custom.actions}</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {data.custom_cities.length === 0 ? (
                <TableMessage colSpan={4}>{t.custom.noCities}</TableMessage>
              ) : (
                data.custom_cities.map((c) => {
                  const same = data.cities.filter((x) => x.country === c.country);
                  return (
                    <tr
                      key={`${c.country}:${c.name}`}
                      className={table.row}
                      data-testid="custom-city-row"
                    >
                      <td className={cn(table.td, "font-semibold text-foreground")}>{c.name}</td>
                      <td className={table.td}>
                        {countryFlag(c.country)} {c.country_name}
                      </td>
                      <td className={cn(table.td, "text-right tabular-nums")}>{c.tours_count}</td>
                      <td className={cn(table.td, "text-right")}>
                        <div className="flex flex-wrap items-center justify-end gap-2">
                          <button
                            type="button"
                            className={cn(rowButton, "text-primary hover:bg-secondary")}
                            onClick={() => setNewCity(c)}
                          >
                            <Plus className="h-4 w-4" />
                            {t.custom.toList}
                          </button>
                          {same.length > 0 ? (
                            <MergeSelect
                              label={t.custom.isCity}
                              options={same.map((x) => ({ value: x.id, label: x.name_ru }))}
                              pending={mergeCity.isPending}
                              onPick={(id) => {
                                setError(null);
                                mergeCity.mutate(
                                  { country: c.country, name: c.name, cityId: id },
                                  { onSuccess: done, onError: (e) => setError(errorMessage(e)) },
                                );
                              }}
                            />
                          ) : null}
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </section>

      <section aria-labelledby="world-custom-activities">
        <h2 id="world-custom-activities" className="mb-3 text-[18px] font-bold text-foreground">
          {t.custom.activities}
        </h2>
        <div className={table.wrap}>
          <table className={table.table}>
            <thead>
              <tr>
                <th className={table.th}>{t.custom.name}</th>
                <th className={cn(table.th, "text-right")}>{t.tours}</th>
                <th className={table.th}>
                  <span className="sr-only">{t.custom.actions}</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {data.custom_activities.length === 0 ? (
                <TableMessage colSpan={3}>{t.custom.noActivities}</TableMessage>
              ) : (
                data.custom_activities.map((a) => (
                  <tr key={a.name} className={table.row} data-testid="custom-activity-row">
                    <td className={cn(table.td, "font-semibold text-foreground")}>{a.name}</td>
                    <td className={cn(table.td, "text-right tabular-nums")}>{a.tours_count}</td>
                    <td className={cn(table.td, "text-right")}>
                      <div className="flex flex-wrap items-center justify-end gap-2">
                        <button
                          type="button"
                          className={cn(rowButton, "text-primary hover:bg-secondary")}
                          onClick={() => setNewActivity(a)}
                        >
                          <Plus className="h-4 w-4" />
                          {t.custom.toList}
                        </button>
                        <MergeSelect
                          label={t.custom.isActivity}
                          options={data.activities.map((x) => ({ value: x.id, label: x.name_ru }))}
                          pending={mergeActivity.isPending}
                          onPick={(id) => {
                            setError(null);
                            mergeActivity.mutate(
                              { name: a.name, activityId: id },
                              { onSuccess: done, onError: (e) => setError(errorMessage(e)) },
                            );
                          }}
                        />
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </section>

      <CityDialog
        value={newCity ? "new" : null}
        fromCustom={newCity ?? undefined}
        onClose={() => setNewCity(null)}
      />
      <ActivityDialog
        value={newActivity ? "new" : null}
        fromCustom={newActivity?.name}
        onClose={() => setNewActivity(null)}
      />
    </div>
  );
}

/** «Это город…» / «Это активность…»: picking one merges at once. */
function MergeSelect({
  label,
  options,
  pending,
  onPick,
}: {
  label: string;
  options: { value: string; label: string }[];
  pending: boolean;
  onPick: (value: string) => void;
}) {
  return (
    <select
      aria-label={label}
      value=""
      disabled={pending}
      onChange={(e) => e.target.value && onPick(e.target.value)}
      className={cn(dialogField, "h-9 w-auto max-w-[200px] py-0 text-[13px]")}
    >
      <option value="">{label}</option>
      {options.map((o) => (
        <option key={o.value} value={o.value}>
          {o.label}
        </option>
      ))}
    </select>
  );
}

/* ---------------- Form bits ---------------- */

function FormDialog({
  open,
  title,
  error,
  pending,
  onClose,
  onSubmit,
  extra,
  children,
}: {
  open: boolean;
  title: string;
  error: string | null;
  pending: boolean;
  onClose: () => void;
  onSubmit: () => void;
  /** Before «Отмена» (delete). */
  extra?: ReactNode;
  children: ReactNode;
}) {
  const submit = (e: FormEvent) => {
    e.preventDefault();
    onSubmit();
  };
  return (
    <Dialog open={open} onOpenChange={(v) => !v && !pending && onClose()}>
      <DialogContent className="max-h-[92dvh] max-w-[560px] overflow-y-auto rounded-[16px]">
        <DialogHeader>
          <DialogTitle className="text-[20px]">{title}</DialogTitle>
        </DialogHeader>
        <form onSubmit={submit} className="flex flex-col gap-4" noValidate>
          {error ? <FormAlert>{error}</FormAlert> : null}
          {children}
          <DialogFooter className="gap-2 sm:gap-2">
            {extra}
            <button
              type="button"
              onClick={onClose}
              disabled={pending}
              className={cn(
                dialogButton,
                "border border-border bg-card text-foreground hover:bg-secondary",
              )}
            >
              {t.cancel}
            </button>
            <button
              type="submit"
              disabled={pending}
              className={cn(dialogButton, "bg-primary text-primary-foreground hover:bg-primary/90")}
            >
              {pending ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
              {t.save}
            </button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

type Names = { name_ru: string; name_en: string; name_ky: string };

function NameFields<F extends Names>({
  form,
  onChange,
  max,
}: {
  form: F;
  onChange: (k: keyof Names, v: string) => void;
  max: number;
}) {
  return (
    <>
      <TextField
        label={t.nameRu}
        value={form.name_ru}
        maxLength={max}
        onChange={(v) => onChange("name_ru", v)}
      />
      <div className="grid gap-4 sm:grid-cols-2">
        <TextField
          label={t.nameEn}
          value={form.name_en}
          maxLength={max}
          hint={t.nameHint}
          onChange={(v) => onChange("name_en", v)}
        />
        <TextField
          label={t.nameKy}
          value={form.name_ky}
          maxLength={max}
          hint={t.nameHint}
          onChange={(v) => onChange("name_ky", v)}
        />
      </div>
    </>
  );
}

function TextField({
  label,
  value,
  onChange,
  hint,
  maxLength = 100,
  placeholder,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  hint?: string;
  maxLength?: number;
  placeholder?: string;
}) {
  return (
    <label className="flex flex-col gap-1.5">
      <span className="text-[14px] font-semibold text-foreground">{label}</span>
      <input
        value={value}
        maxLength={maxLength}
        placeholder={placeholder}
        onChange={(e) => onChange(e.target.value)}
        className={cn(dialogField, "h-10")}
      />
      {hint ? <span className="text-[13px] text-muted-foreground">{hint}</span> : null}
    </label>
  );
}

function Group({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div role="group" aria-label={label} className="flex flex-col gap-2">
      <span className="text-[14px] font-semibold text-foreground">{label}</span>
      <div className="flex flex-wrap gap-2">{children}</div>
    </div>
  );
}

function ToggleChip({
  on,
  onClick,
  children,
}: {
  on: boolean;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      role="checkbox"
      aria-checked={on}
      onClick={onClick}
      className={cn(
        "inline-flex h-9 items-center gap-1.5 rounded-full border px-3 text-[13.5px] font-semibold transition-colors duration-150",
        on
          ? "border-primary bg-primary text-primary-foreground"
          : "border-border bg-card text-foreground hover:bg-secondary",
      )}
    >
      {children}
    </button>
  );
}

function SwitchRow({
  label,
  checked,
  onChange,
}: {
  label: string;
  checked: boolean;
  onChange: (v: boolean) => void;
}) {
  return (
    <label className="flex items-center justify-between gap-3 self-end py-2 text-[14px] font-semibold text-foreground">
      {label}
      <Switch checked={checked} onCheckedChange={onChange} aria-label={label} />
    </label>
  );
}
