import { Languages } from "lucide-react";
import { useState, type FormEvent } from "react";
import { Field, FormAlert, FormCard, SubmitButton } from "@/components/auth/AuthForm";
import { LoadingBlock } from "@/components/LoadingBlock";
import { textareaClass } from "@/components/tours/TourEditor";
import { useCabinetLang, useCabinetT } from "@/i18n/cabinet";
import type { OrganizerProfile } from "@/lib/organizer";
import {
  translationErrorMessage,
  useOrganizerTranslation,
  useSaveOrganizerTranslation,
  type OrganizerTranslationData,
} from "@/lib/translations";
import type { Lang } from "@/types/i18n";

const DESCRIPTION_MAX = 1000;

/**
 * The organizer's description in another site language
 * (upsert_organizer_translation), a card per language. Empty removes it: the
 * page then shows the profile's own description.
 */
export function OrganizerTranslationForm({
  organizer,
  lang,
}: {
  organizer: OrganizerProfile;
  lang: Lang;
}) {
  const translation = useOrganizerTranslation(organizer.id, lang);
  if (translation.isPending) return <LoadingBlock />;
  // Not critical for the profile page: without it, the form is just not shown.
  if (translation.isError) return null;
  return <Form organizer={organizer} data={translation.data} />;
}

function Form({
  organizer,
  data,
}: {
  organizer: OrganizerProfile;
  data: OrganizerTranslationData;
}) {
  const ui = useCabinetLang();
  const dict = useCabinetT();
  const t = dict.cabinet.organizer.profile.translation;
  const save = useSaveOrganizerTranslation();
  const [description, setDescription] = useState(data.description);
  const [isAuto, setIsAuto] = useState(data.is_auto);
  const [notice, setNotice] = useState<{ tone: "success" | "error"; text: string } | null>(null);
  const id = `org-translation-${data.lang}`;

  const onSubmit = (e: FormEvent) => {
    e.preventDefault();
    setNotice(null);
    const text = description.trim();
    save.mutate(
      { lang: data.lang, description: text },
      {
        onSuccess: () => {
          setIsAuto(false);
          setNotice({ tone: "success", text: text ? t.saved : t.removed });
        },
        onError: (err) => setNotice({ tone: "error", text: translationErrorMessage(err, ui) }),
      },
    );
  };

  return (
    <FormCard>
      <form onSubmit={onSubmit} noValidate className="flex flex-col gap-5">
        <h2 className="h3-display flex items-center gap-2 text-foreground">
          <Languages className="h-5 w-5 text-primary" />
          {t.title[data.lang]}
        </h2>
        {isAuto ? (
          <p className="rounded-[12px] border border-border bg-secondary px-4 py-3 text-[15px] text-foreground">
            {t.autoNote}
          </p>
        ) : null}
        <Field
          id={id}
          label={dict.cabinet.organizer.form.description}
          hint={`${t.hint} ${description.length}/${DESCRIPTION_MAX}`}
        >
          <textarea
            id={id}
            lang={data.lang}
            rows={5}
            maxLength={DESCRIPTION_MAX}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            className={textareaClass}
          />
          <p className="whitespace-pre-line rounded-[10px] bg-muted px-3 py-2 text-[14px] text-muted-foreground">
            <span className="font-semibold">{t.original}: </span>
            {organizer.description?.trim() ? (
              <span lang={organizer.original_language}>{organizer.description}</span>
            ) : (
              t.noOriginal
            )}
          </p>
        </Field>
        {notice ? <FormAlert tone={notice.tone}>{notice.text}</FormAlert> : null}
        <SubmitButton loading={save.isPending} className="sm:w-auto sm:self-start sm:px-6">
          {t.save}
        </SubmitButton>
      </form>
    </FormCard>
  );
}
