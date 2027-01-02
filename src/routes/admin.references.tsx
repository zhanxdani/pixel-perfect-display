import { createFileRoute } from "@tanstack/react-router";
import { Image as ImageIcon, Info, Loader2, Pencil, Plus, X } from "lucide-react";
import { iconNames } from "lucide-react/dynamic";
import {
  useEffect,
  useMemo,
  useState,
  type FormEvent,
  type KeyboardEvent,
  type ReactNode,
} from "react";
import {
  AdminPageHeader,
  dialogButton,
  dialogField,
  FilterBar,
  rowButton,
  SearchField,
  SelectField,
  TableMessage,
  Tag,
  Thumb,
  table,
} from "@/components/admin/AdminUi";
import { RareIcon } from "@/components/home/hero/CategoryIcon";
import { SegmentedTabs } from "@/components/SegmentedTabs";
import {
  CategoryCoverDialog,
  type CategoryWithCover,
} from "@/components/admin/home/CategoryCoverDialog";
import { FormAlert } from "@/components/auth/AuthForm";
import { ErrorBlock } from "@/components/LoadingBlock";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import staffTexts from "@/i18n/staffTexts";
import {
  adminErrorMessage,
  parseLocationPoint,
  useReferenceData,
  useSaveCategory,
  useSaveLocation,
  useSaveRegion,
  type Category,
  type Location,
  type Region,
} from "@/lib/admin";
import { useAdminCategoryPhotos } from "@/lib/livingHome";
import { cn } from "@/lib/utils";
import type { AdminCategoryPhoto } from "@/types/living";
import { TableSkeleton } from "@/components/Skeletons";
import { noindex } from "@/lib/seo";

type Tab = "categories" | "regions" | "locations";
type Search = {
  tab?: Exclude<Tab, "categories">;
  region?: string;
  q?: string;
  /** «Без координат»: places the tour page cannot show the weather of (docs/weather.md). */
  nopoint?: true;
};

export const Route = createFileRoute("/admin/references")({
  head: () => ({ meta: [noindex()] }),
  validateSearch: (s: Record<string, unknown>): Search => ({
    ...(s["tab"] === "regions" || s["tab"] === "locations" ? { tab: s["tab"] } : {}),
    ...(typeof s["region"] === "string" && s["region"] ? { region: s["region"] } : {}),
    ...(typeof s["q"] === "string" && s["q"] ? { q: s["q"] } : {}),
    ...(s["nopoint"] === true || s["nopoint"] === "1" || s["nopoint"] === "true"
      ? { nopoint: true as const }
      : {}),
  }),
  component: ReferencesPage,
});

const t = staffTexts.admin.references;

const knownIcons = new Set<string>(iconNames);

/** A Lucide icon by its kebab-case name ("mountain-snow"), loaded on demand. */
function CategoryIcon({ name, className }: { name: string | null; className: string }) {
  const key = (name ?? "").trim().toLowerCase();
  return knownIcons.has(key) ? <RareIcon key={key} name={key} className={className} /> : null;
}

function ReferencesPage() {
  const search = Route.useSearch();
  const navigate = Route.useNavigate();
  const data = useReferenceData();
  const tab: Tab = search.tab ?? "categories";
  const [category, setCategory] = useState<Category | "new" | null>(null);
  const [cover, setCover] = useState<CategoryWithCover | null>(null);
  const photos = useAdminCategoryPhotos();
  const photoById = useMemo(
    () => new Map((photos.data ?? []).map((p) => [p.id, p])),
    [photos.data],
  );
  const [region, setRegion] = useState<Region | "new" | null>(null);
  const [location, setLocation] = useState<Location | "new" | null>(null);

  const add = () =>
    tab === "categories"
      ? setCategory("new")
      : tab === "regions"
        ? setRegion("new")
        : setLocation("new");

  return (
    <div>
      <AdminPageHeader title={t.title}>
        <button
          type="button"
          onClick={add}
          disabled={!data.data}
          className={cn(dialogButton, "bg-primary text-primary-foreground hover:bg-primary/90")}
        >
          <Plus className="h-4 w-4" />
          {t.add}
        </button>
      </AdminPageHeader>
      <SegmentedTabs
        value={tab}
        onChange={(v) =>
          void navigate({ search: v === "categories" ? {} : { tab: v }, replace: true })
        }
        items={[
          { value: "categories", label: t.tabs.categories, count: data.data?.categories.length },
          { value: "regions", label: t.tabs.regions, count: data.data?.regions.length },
          { value: "locations", label: t.tabs.locations, count: data.data?.locations.length },
        ]}
      />

      {data.isPending ? (
        <TableSkeleton />
      ) : data.isError ? (
        <ErrorBlock onRetry={() => void data.refetch()} />
      ) : tab === "categories" ? (
        <>
          <ul className="mb-4 flex flex-col gap-1 text-[14px] text-muted-foreground">
            <li className="flex items-start gap-2">
              <Info className="mt-0.5 h-4 w-4 shrink-0" />
              {t.orderHint}
            </li>
            <li className="flex items-start gap-2">
              <ImageIcon className="mt-0.5 h-4 w-4 shrink-0" />
              {t.photoHint}
            </li>
          </ul>
          <CategoriesTable
            rows={data.data.categories}
            photos={photoById}
            onEdit={setCategory}
            onPhoto={(c) => setCover(c as CategoryWithCover)}
          />
        </>
      ) : tab === "regions" ? (
        <RegionsTable rows={data.data.regions} locations={data.data.locations} onEdit={setRegion} />
      ) : (
        <LocationsTable
          rows={data.data.locations}
          regions={data.data.regions}
          search={search}
          onSearch={(patch) =>
            void navigate({
              search: (prev) => {
                const merged = { ...prev, ...patch };
                const next: Search = { tab: "locations" };
                if (merged.region) next.region = merged.region;
                if (merged.q) next.q = merged.q;
                if (merged.nopoint) next.nopoint = true;
                return next;
              },
              replace: true,
            })
          }
          onEdit={setLocation}
        />
      )}

      <CategoryDialog value={category} onClose={() => setCategory(null)} />
      <CategoryCoverDialog
        category={cover}
        photo={cover ? photoById.get(cover.id) : undefined}
        onClose={() => setCover(null)}
      />
      <RegionDialog value={region} onClose={() => setRegion(null)} />
      <LocationDialog
        value={location}
        regions={data.data?.regions ?? []}
        defaultRegion={search.region}
        onClose={() => setLocation(null)}
      />
    </div>
  );
}

function EditButton({ onClick }: { onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(rowButton, "text-primary hover:bg-secondary")}
    >
      <Pencil className="h-3.5 w-3.5" />
      {t.edit}
    </button>
  );
}

const photoTones = { category: "success", tour: "muted", none: "warning" } as const;

/** Where the category's photo on the home page comes from. */
function PhotoCell({ photo }: { photo: AdminCategoryPhoto | undefined }) {
  const source = photo?.photo_source ?? "none";
  return (
    <span className="flex items-center gap-2">
      <Thumb url={photo?.photo_url ?? null} />
      {photo ? <Tag tone={photoTones[source]}>{t.photoSources[source]}</Tag> : null}
    </span>
  );
}

function CategoriesTable({
  rows,
  photos,
  onEdit,
  onPhoto,
}: {
  rows: Category[];
  photos: Map<string, AdminCategoryPhoto>;
  onEdit: (c: Category) => void;
  onPhoto: (c: Category) => void;
}) {
  return (
    <div className={table.wrap}>
      <table className={table.table}>
        <thead>
          <tr>
            <th className={cn(table.th, "w-16 text-right")}>{t.sortOrder}</th>
            <th className={table.th}>{t.nameRu}</th>
            <th className={cn(table.th, "hidden md:table-cell")}>{t.nameEn}</th>
            <th className={table.th}>{t.photo}</th>
            <th className={table.th}>{t.icon}</th>
            <th className={table.th}>{staffTexts.admin.users.columns.status}</th>
            <th className={table.th}>
              <span className="sr-only">{t.edit}</span>
            </th>
          </tr>
        </thead>
        <tbody>
          {rows.length === 0 ? (
            <TableMessage colSpan={7}>{t.empty}</TableMessage>
          ) : (
            rows.map((c) => {
              return (
                <tr key={c.id} className={table.row}>
                  <td className={cn(table.td, "text-right tabular-nums text-muted-foreground")}>
                    {c.sort_order}
                  </td>
                  <td className={table.td}>
                    <p className="font-semibold text-foreground">{c.name_ru}</p>
                    <p className="text-[13px] text-muted-foreground">{c.slug}</p>
                  </td>
                  <td className={cn(table.td, "hidden md:table-cell")}>{c.name_en}</td>
                  <td className={table.td}>
                    <PhotoCell photo={photos.get(c.id)} />
                  </td>
                  <td className={table.td}>
                    <span className="inline-flex items-center gap-2 text-muted-foreground">
                      <CategoryIcon name={c.icon} className="h-4 w-4 text-foreground" />
                      {c.icon ?? "—"}
                    </span>
                  </td>
                  <td className={table.td}>
                    <Tag tone={c.is_active ? "muted" : "destructive"}>
                      {c.is_active ? t.active : t.inactive}
                    </Tag>
                  </td>
                  <td className={cn(table.td, "text-right")}>
                    <span className="inline-flex gap-1">
                      <button
                        type="button"
                        onClick={() => onPhoto(c)}
                        aria-label={t.photoTitle.replace("{name}", c.name_ru)}
                        className={cn(rowButton, "text-primary hover:bg-secondary")}
                      >
                        <ImageIcon className="h-3.5 w-3.5" />
                        {t.photoButton}
                      </button>
                      <EditButton onClick={() => onEdit(c)} />
                    </span>
                  </td>
                </tr>
              );
            })
          )}
        </tbody>
      </table>
    </div>
  );
}

function RegionsTable({
  rows,
  locations,
  onEdit,
}: {
  rows: Region[];
  locations: Location[];
  onEdit: (r: Region) => void;
}) {
  return (
    <div className={table.wrap}>
      <table className={table.table}>
        <thead>
          <tr>
            <th className={table.th}>{t.nameRu}</th>
            <th className={cn(table.th, "hidden md:table-cell")}>{t.nameEn}</th>
            <th className={cn(table.th, "text-right")}>{t.tabs.locations}</th>
            <th className={table.th}>
              <span className="sr-only">{t.edit}</span>
            </th>
          </tr>
        </thead>
        <tbody>
          {rows.length === 0 ? (
            <TableMessage colSpan={4}>{t.empty}</TableMessage>
          ) : (
            rows.map((r) => (
              <tr key={r.id} className={table.row}>
                <td className={table.td}>
                  <p className="font-semibold text-foreground">{r.name_ru}</p>
                  <p className="text-[13px] text-muted-foreground">{r.slug}</p>
                </td>
                <td className={cn(table.td, "hidden md:table-cell")}>{r.name_en}</td>
                <td className={cn(table.td, "text-right tabular-nums text-muted-foreground")}>
                  {locations.filter((l) => l.region_id === r.id).length}
                </td>
                <td className={cn(table.td, "text-right")}>
                  <EditButton onClick={() => onEdit(r)} />
                </td>
              </tr>
            ))
          )}
        </tbody>
      </table>
    </div>
  );
}

function LocationsTable({
  rows,
  regions,
  search,
  onSearch,
  onEdit,
}: {
  rows: Location[];
  regions: Region[];
  search: Search;
  onSearch: (patch: {
    region?: string | undefined;
    q?: string | undefined;
    nopoint?: true | undefined;
  }) => void;
  onEdit: (l: Location) => void;
}) {
  const regionName = useMemo(() => new Map(regions.map((r) => [r.id, r.name_ru])), [regions]);
  const q = (search.q ?? "").toLowerCase();
  const withoutPoint = rows.filter((l) => l.lat === null).length;
  const visible = rows.filter(
    (l) =>
      (!search.region || l.region_id === search.region) &&
      (!search.nopoint || l.lat === null) &&
      (!q ||
        l.name_ru.toLowerCase().includes(q) ||
        l.name_en.toLowerCase().includes(q) ||
        l.synonyms.some((s) => s.toLowerCase().includes(q))),
  );

  return (
    <>
      <FilterBar>
        <SearchField
          value={search.q ?? ""}
          onChange={(v) => onSearch({ q: v || undefined })}
          placeholder={t.search}
          className="w-full sm:w-64"
        />
        <SelectField
          label={t.region}
          value={search.region}
          onChange={(v) => onSearch({ region: v })}
          allLabel={t.allRegions}
          options={regions.map((r) => ({ value: r.id, label: r.name_ru }))}
          className="w-full sm:w-64"
        />
        <label className="inline-flex h-11 lg:h-10 cursor-pointer items-center gap-2 rounded-[10px] border border-input bg-card px-3 text-[14px] font-semibold text-foreground">
          <input
            type="checkbox"
            checked={!!search.nopoint}
            onChange={(e) => onSearch({ nopoint: e.target.checked ? true : undefined })}
            className="h-4 w-4 accent-primary"
          />
          {t.withoutPoint}
        </label>
        <span className="text-[14px] text-muted-foreground">
          {t.locationsCount.replace("{count}", String(visible.length))}
          {" · "}
          {t.withoutPointCount.replace("{count}", String(withoutPoint))}
        </span>
      </FilterBar>
      <div className={table.wrap}>
        <table className={table.table}>
          <thead>
            <tr>
              <th className={table.th}>{t.nameRu}</th>
              <th className={cn(table.th, "hidden md:table-cell")}>{t.region}</th>
              <th className={table.th}>{t.synonyms}</th>
              <th className={table.th}>{t.point}</th>
              <th className={table.th}>
                <span className="sr-only">{t.edit}</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {visible.length === 0 ? (
              <TableMessage colSpan={5}>
                {rows.length ? staffTexts.admin.table.empty : t.empty}
              </TableMessage>
            ) : (
              visible.map((l) => (
                <tr key={l.id} className={table.row}>
                  <td className={table.td}>
                    <p className="font-semibold text-foreground">{l.name_ru}</p>
                    <p className="text-[13px] text-muted-foreground">{l.name_en}</p>
                  </td>
                  <td className={cn(table.td, "hidden text-muted-foreground md:table-cell")}>
                    {regionName.get(l.region_id) ?? "—"}
                  </td>
                  <td className={table.td}>
                    <div className="flex min-w-[160px] flex-wrap gap-1">
                      {l.synonyms.length ? (
                        l.synonyms.map((s) => <Tag key={s}>{s}</Tag>)
                      ) : (
                        <span className="text-muted-foreground">—</span>
                      )}
                    </div>
                  </td>
                  <td className={cn(table.td, "whitespace-nowrap")} data-testid="location-point">
                    {l.lat !== null && l.lng !== null ? (
                      <span className="text-foreground">
                        {formatPoint(l.lat, l.lng)}
                        {l.altitude !== null ? (
                          <span className="text-muted-foreground"> · {l.altitude} м</span>
                        ) : null}
                      </span>
                    ) : (
                      <span className="text-muted-foreground">{t.noPoint}</span>
                    )}
                  </td>
                  <td className={cn(table.td, "text-right")}>
                    <EditButton onClick={() => onEdit(l)} />
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </>
  );
}

/** «41.83, 75.13»: the numbers as stored, without trailing zeros. */
const formatPoint = (lat: number, lng: number) => `${Number(lat)}, ${Number(lng)}`;

/* ---------------- Dialogs ---------------- */

function useDialogValue<T>(value: T | "new" | null) {
  // Keep the last value while the dialog animates closed.
  const [last, setLast] = useState(value);
  useEffect(() => {
    if (value) setLast(value);
  }, [value]);
  return value ?? last;
}

function FormDialog({
  open,
  title,
  error,
  pending,
  onClose,
  onSubmit,
  children,
}: {
  open: boolean;
  title: string;
  error: string | null;
  pending: boolean;
  onClose: () => void;
  onSubmit: () => void;
  children: ReactNode;
}) {
  const submit = (e: FormEvent) => {
    e.preventDefault();
    onSubmit();
  };
  return (
    <Dialog open={open} onOpenChange={(v) => !v && !pending && onClose()}>
      <DialogContent className="max-w-[480px] rounded-[16px]">
        <DialogHeader>
          <DialogTitle className="text-[20px]">{title}</DialogTitle>
        </DialogHeader>
        <form onSubmit={submit} className="flex flex-col gap-4" noValidate>
          {error ? <FormAlert>{error}</FormAlert> : null}
          {children}
          <DialogFooter className="gap-2 sm:gap-2">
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

function namesError(ru_: string, en: string) {
  return ru_.trim() && en.trim() ? null : staffTexts.admin.errors.invalid_name;
}

function CategoryDialog({
  value: open,
  onClose,
}: {
  value: Category | "new" | null;
  onClose: () => void;
}) {
  const value = useDialogValue(open);
  const save = useSaveCategory();
  const [form, setForm] = useState({
    name_ru: "",
    name_en: "",
    icon: "",
    sort_order: "0",
    is_active: true,
  });
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setError(null);
    setForm(
      open === "new"
        ? { name_ru: "", name_en: "", icon: "", sort_order: "0", is_active: true }
        : {
            name_ru: open.name_ru,
            name_en: open.name_en,
            icon: open.icon ?? "",
            sort_order: String(open.sort_order),
            is_active: open.is_active,
          },
    );
  }, [open]);

  const submit = () => {
    const err = namesError(form.name_ru, form.name_en);
    if (err) return setError(err);
    const order = Number(form.sort_order);
    if (!Number.isInteger(order)) return setError(staffTexts.admin.errors.invalid_sort_order);
    setError(null);
    save.mutate(
      {
        id: value && value !== "new" ? value.id : null,
        name_ru: form.name_ru.trim(),
        name_en: form.name_en.trim(),
        icon: form.icon.trim(),
        sort_order: order,
        is_active: form.is_active,
      },
      { onSuccess: onClose, onError: (e) => setError(adminErrorMessage(e)) },
    );
  };

  return (
    <FormDialog
      open={!!open}
      title={value === "new" ? t.newCategory : t.editCategory}
      error={error}
      pending={save.isPending}
      onClose={onClose}
      onSubmit={submit}
    >
      <TextField
        label={t.nameRu}
        value={form.name_ru}
        onChange={(v) => setForm({ ...form, name_ru: v })}
      />
      <TextField
        label={t.nameEn}
        value={form.name_en}
        onChange={(v) => setForm({ ...form, name_en: v })}
        {...(value === "new" ? { hint: t.slugHint } : {})}
      />
      <div className="grid grid-cols-[minmax(0,1fr)_110px] gap-3">
        <label className="flex flex-col gap-1.5">
          <span className="text-[14px] font-semibold text-foreground">{t.icon}</span>
          <span className="relative">
            <input
              value={form.icon}
              maxLength={50}
              placeholder="mountain"
              onChange={(e) => setForm({ ...form, icon: e.target.value })}
              className={cn(dialogField, "h-10 pr-10")}
            />
            <CategoryIcon
              name={form.icon}
              className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-primary"
            />
          </span>
          <span className="text-[13px] text-muted-foreground">{t.iconHint}</span>
        </label>
        <TextField
          label={t.sortOrder}
          value={form.sort_order}
          maxLength={6}
          onChange={(v) => setForm({ ...form, sort_order: v.replace(/[^\d-]/g, "") })}
        />
      </div>
      <label className="flex items-start gap-3">
        <input
          type="checkbox"
          checked={form.is_active}
          onChange={(e) => setForm({ ...form, is_active: e.target.checked })}
          className="mt-1 h-4 w-4 accent-[var(--primary)]"
        />
        <span>
          <span className="block text-[14px] font-semibold text-foreground">{t.active}</span>
          <span className="block text-[13px] text-muted-foreground">{t.activeHint}</span>
        </span>
      </label>
    </FormDialog>
  );
}

function RegionDialog({
  value: open,
  onClose,
}: {
  value: Region | "new" | null;
  onClose: () => void;
}) {
  const value = useDialogValue(open);
  const save = useSaveRegion();
  const [form, setForm] = useState({ name_ru: "", name_en: "" });
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setError(null);
    setForm(
      open === "new"
        ? { name_ru: "", name_en: "" }
        : { name_ru: open.name_ru, name_en: open.name_en },
    );
  }, [open]);

  const submit = () => {
    const err = namesError(form.name_ru, form.name_en);
    if (err) return setError(err);
    setError(null);
    save.mutate(
      {
        id: value && value !== "new" ? value.id : null,
        name_ru: form.name_ru.trim(),
        name_en: form.name_en.trim(),
      },
      { onSuccess: onClose, onError: (e) => setError(adminErrorMessage(e)) },
    );
  };

  return (
    <FormDialog
      open={!!open}
      title={value === "new" ? t.newRegion : t.editRegion}
      error={error}
      pending={save.isPending}
      onClose={onClose}
      onSubmit={submit}
    >
      <TextField
        label={t.nameRu}
        value={form.name_ru}
        onChange={(v) => setForm({ ...form, name_ru: v })}
      />
      <TextField
        label={t.nameEn}
        value={form.name_en}
        onChange={(v) => setForm({ ...form, name_en: v })}
        {...(value === "new" ? { hint: t.slugHint } : {})}
      />
    </FormDialog>
  );
}

function LocationDialog({
  value: open,
  regions,
  defaultRegion,
  onClose,
}: {
  value: Location | "new" | null;
  regions: Region[];
  defaultRegion: string | undefined;
  onClose: () => void;
}) {
  const value = useDialogValue(open);
  const save = useSaveLocation();
  const [form, setForm] = useState({
    region_id: "",
    name_ru: "",
    name_en: "",
    synonyms: [] as string[],
    lat: "",
    lng: "",
    altitude: "",
  });
  const [error, setError] = useState<string | null>(null);
  const [pasted, setPasted] = useState(false);
  const str = (v: number | null) => (v === null ? "" : String(Number(v)));

  useEffect(() => {
    if (!open) return;
    setError(null);
    setPasted(false);
    setForm(
      open === "new"
        ? {
            region_id: defaultRegion ?? "",
            name_ru: "",
            name_en: "",
            synonyms: [],
            lat: "",
            lng: "",
            altitude: "",
          }
        : {
            region_id: open.region_id,
            name_ru: open.name_ru,
            name_en: open.name_en,
            synonyms: [...open.synonyms],
            lat: str(open.lat),
            lng: str(open.lng),
            altitude: str(open.altitude),
          },
    );
    // defaultRegion only seeds a new location when the dialog opens.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const submit = () => {
    if (!form.region_id) return setError(staffTexts.admin.errors.invalid_region);
    const err = namesError(form.name_ru, form.name_en);
    if (err) return setError(err);
    const point = parseLocationPoint(form.lat, form.lng, form.altitude);
    if (point === "invalid_point") return setError(staffTexts.admin.errors.invalid_point);
    const was = value && value !== "new" ? value : null;
    const samePoint =
      (was?.lat ?? null) === point.lat &&
      (was?.lng ?? null) === point.lng &&
      (was?.altitude ?? null) === point.altitude;
    setError(null);
    save.mutate(
      {
        id: was ? was.id : null,
        region_id: form.region_id,
        name_ru: form.name_ru.trim(),
        name_en: form.name_en.trim(),
        synonyms: form.synonyms,
        ...(samePoint ? {} : { point }),
      },
      { onSuccess: onClose, onError: (e) => setError(adminErrorMessage(e)) },
    );
  };

  return (
    <FormDialog
      open={!!open}
      title={value === "new" ? t.newLocation : t.editLocation}
      error={error}
      pending={save.isPending}
      onClose={onClose}
      onSubmit={submit}
    >
      <label className="flex flex-col gap-1.5">
        <span className="text-[14px] font-semibold text-foreground">{t.region}</span>
        <select
          value={form.region_id}
          onChange={(e) => setForm({ ...form, region_id: e.target.value })}
          className={cn(dialogField, "h-10")}
        >
          <option value="" disabled>
            {t.allRegions}
          </option>
          {regions.map((r) => (
            <option key={r.id} value={r.id}>
              {r.name_ru}
            </option>
          ))}
        </select>
      </label>
      <TextField
        label={t.nameRu}
        value={form.name_ru}
        onChange={(v) => setForm({ ...form, name_ru: v })}
      />
      <TextField
        label={t.nameEn}
        value={form.name_en}
        onChange={(v) => setForm({ ...form, name_en: v })}
        {...(value === "new" ? { hint: t.slugHint } : {})}
      />
      <SynonymsInput
        value={form.synonyms}
        onChange={(synonyms) => setForm({ ...form, synonyms })}
      />
      <fieldset className="flex flex-col gap-1.5">
        <legend className="mb-1.5 text-[14px] font-semibold text-foreground">{t.point}</legend>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <TextField
            label={t.lat}
            value={form.lat}
            maxLength={40}
            placeholder="41.83"
            onChange={(v) => {
              // «41.83, 75.13» copied from a map: both coordinates at once.
              const both = /^\s*(-?\d{1,3}\.\d+)\s*[,;\s]\s*(-?\d{1,3}\.\d+)\s*$/.exec(v);
              setForm(both ? { ...form, lat: both[1]!, lng: both[2]! } : { ...form, lat: v });
              setPasted(!!both);
            }}
          />
          <TextField
            label={t.lng}
            value={form.lng}
            maxLength={20}
            placeholder="75.13"
            onChange={(v) => setForm({ ...form, lng: v })}
          />
          <TextField
            label={t.altitude}
            value={form.altitude}
            maxLength={6}
            placeholder="3016"
            onChange={(v) => setForm({ ...form, altitude: v })}
          />
        </div>
        <span className="text-[13px] text-muted-foreground" aria-live="polite">
          {pasted ? t.pointPaste : t.pointHint}
        </span>
      </fieldset>
    </FormDialog>
  );
}

/** Chips with a text box: Enter or a comma adds, Backspace on an empty box removes the last. */
function SynonymsInput({ value, onChange }: { value: string[]; onChange: (v: string[]) => void }) {
  const [text, setText] = useState("");
  const add = (raw: string) => {
    const items = raw
      .split(",")
      .map((s) => s.trim())
      .filter((s) => s && !value.includes(s));
    if (items.length) onChange([...value, ...items].slice(0, 30));
    setText("");
  };
  const onKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Enter" || e.key === ",") {
      e.preventDefault();
      add(text);
    } else if (e.key === "Backspace" && !text && value.length) {
      onChange(value.slice(0, -1));
    }
  };

  return (
    <div className="flex flex-col gap-1.5">
      <span className="text-[14px] font-semibold text-foreground">{t.synonyms}</span>
      <div className="flex min-h-10 flex-wrap items-center gap-1.5 rounded-[10px] border border-input bg-card px-2 py-1.5 focus-within:border-primary focus-within:ring-2 focus-within:ring-ring/20">
        {value.map((s) => (
          <span
            key={s}
            className="inline-flex items-center gap-1 rounded-full bg-secondary py-0.5 pl-2.5 pr-1 text-[13px] font-semibold text-primary"
          >
            {s}
            <button
              type="button"
              onClick={() => onChange(value.filter((v) => v !== s))}
              aria-label={t.removeSynonym.replace("{value}", s)}
              className="inline-flex h-5 w-5 items-center justify-center rounded-full hover:bg-primary/10"
            >
              <X className="h-3 w-3" />
            </button>
          </span>
        ))}
        <input
          value={text}
          maxLength={100}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={onKeyDown}
          onBlur={() => text.trim() && add(text)}
          placeholder={value.length ? "" : t.synonymPlaceholder}
          aria-label={t.synonyms}
          className="min-w-[120px] flex-1 bg-transparent px-1 text-[15px] text-foreground outline-none placeholder:text-muted-foreground"
        />
      </div>
      <span className="text-[13px] text-muted-foreground">{t.synonymsHint}</span>
    </div>
  );
}
