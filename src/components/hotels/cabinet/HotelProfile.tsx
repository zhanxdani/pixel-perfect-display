import { Loader2 } from "lucide-react";
import { useState, type FormEvent } from "react";
import { toast } from "sonner";
import { Field, FormAlert, TextInput } from "@/components/auth/AuthForm";
import { invalidProps, type FieldErrors } from "@/components/hotels/cabinet/forms";
import { panelClass, primaryButtonClass, selectClass } from "@/components/hotels/styles";
import { SelectBox } from "@/components/hotels/SelectBox";
import staffTexts from "@/i18n/staffTexts";
import {
  HOTEL_LIMITS,
  hotelErrorMessage,
  useSaveHotelHost,
  whatsappValid,
  type HotelHost,
} from "@/lib/hotelCabinet";
import { useRegions } from "@/lib/organizer";
import { cn } from "@/lib/utils";

const t = staffTexts.hotelCabinet.profile;

/** «Профиль» (docs/hotels-plan.md, О3): what guests see of the owner. */
export function HotelHostProfile({ host, canEdit }: { host: HotelHost; canEdit: boolean }) {
  const regions = useRegions();
  const save = useSaveHotelHost();
  const [form, setForm] = useState({
    name: host.name,
    whatsapp: `+${host.whatsapp}`,
    region_id: host.region_id ?? "",
  });
  const [errors, setErrors] = useState<FieldErrors>({});
  const [formError, setFormError] = useState<string | null>(null);

  const set = (key: keyof typeof form, value: string) => {
    setForm((f) => ({ ...f, [key]: value }));
    setErrors((e) => ({ ...e, [key]: undefined }));
  };

  const onSubmit = (event: FormEvent) => {
    event.preventDefault();
    setFormError(null);
    const found: FieldErrors = {};
    if (form.name.trim().length < HOTEL_LIMITS.nameMin) found["name"] = t.errors.name;
    if (!whatsappValid(form.whatsapp)) found["whatsapp"] = t.errors.whatsapp;
    if (!form.region_id) found["region_id"] = t.errors.region_id;
    setErrors(found);
    const first = Object.keys(found)[0];
    if (first) {
      document.getElementById(`host-${first}`)?.focus();
      return;
    }
    save.mutate(
      { ...form, name: form.name.trim(), whatsapp: form.whatsapp.trim() },
      {
        onSuccess: () => toast.success(t.saved),
        onError: (e) => setFormError(hotelErrorMessage(e)),
      },
    );
  };

  return (
    <form
      noValidate
      onSubmit={onSubmit}
      data-testid="hotel-host-form"
      className={cn(panelClass, "max-w-2xl")}
    >
      <fieldset disabled={!canEdit} className="flex min-w-0 flex-col gap-6">
        <Field id="host-name" label={t.name} error={errors["name"]}>
          <TextInput
            id="host-name"
            value={form.name}
            maxLength={HOTEL_LIMITS.nameMax}
            onChange={(e) => set("name", e.target.value)}
            {...invalidProps("host", "name", errors)}
          />
        </Field>
        <Field
          id="host-whatsapp"
          label={t.whatsapp}
          hint={t.whatsappHint}
          error={errors["whatsapp"]}
        >
          <TextInput
            id="host-whatsapp"
            type="tel"
            inputMode="tel"
            autoComplete="tel"
            maxLength={40}
            value={form.whatsapp}
            onChange={(e) => set("whatsapp", e.target.value)}
            {...invalidProps("host", "whatsapp", errors)}
          />
        </Field>
        <Field id="host-region_id" label={t.region} error={errors["region_id"]}>
          <SelectBox>
            <select
              id="host-region_id"
              value={form.region_id}
              className={selectClass}
              onChange={(e) => set("region_id", e.target.value)}
              {...invalidProps("host", "region_id", errors)}
            >
              <option value="">{staffTexts.hotelCabinet.form.regionPick}</option>
              {(regions.data ?? []).map((r) => (
                <option key={r.id} value={r.id}>
                  {r.name_ru}
                </option>
              ))}
            </select>
          </SelectBox>
        </Field>
        {formError ? <FormAlert>{formError}</FormAlert> : null}
        <button
          type="submit"
          disabled={save.isPending}
          className={cn(primaryButtonClass, "self-start")}
        >
          {save.isPending ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : null}
          {t.save}
        </button>
      </fieldset>
    </form>
  );
}
