import { Check, Loader2 } from "lucide-react";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { FormAlert } from "@/components/auth/AuthForm";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { useLang, useT } from "@/i18n";
import { useAuth } from "@/lib/auth";
import { useXpOn } from "@/lib/xp";
import {
  COVERS,
  coverClass,
  invalidateSocial,
  socialErrorMessage,
  useSavePrivacy,
  type Cover,
  type Privacy,
  type ProfileSection,
  type Visibility,
  type WhoCanAdd,
} from "@/lib/social";
import { untypedSupabase } from "@/lib/tours";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { cn } from "@/lib/utils";
import { primaryBtn, secondaryBtn } from "@/components/social/ProfileActions";

const SECTIONS: ProfileSection[] = ["completed", "wishlist", "upcoming", "reviews", "friends_list"];
const VISIBILITIES: Visibility[] = ["everyone", "friends", "only_me"];
const WHO: WhoCanAdd[] = ["everyone", "friends_of_friends", "nobody"];

export const DEFAULT_PRIVACY: Privacy = {
  completed: "friends",
  wishlist: "friends",
  upcoming: "friends",
  reviews: "everyone",
  friends_list: "friends",
  who_can_add: "everyone",
};

function Select<V extends string>({
  id,
  value,
  options,
  labels,
  onChange,
}: {
  id: string;
  value: V;
  options: V[];
  labels: Record<V, string>;
  onChange: (v: V) => void;
}) {
  return (
    <select
      id={id}
      value={value}
      onChange={(e) => onChange(e.target.value as V)}
      className="h-11 shrink-0 appearance-none rounded-[12px] border border-input bg-card px-3 text-[15px] text-foreground focus-visible:border-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/20"
    >
      {options.map((o) => (
        <option key={o} value={o}>
          {labels[o]}
        </option>
      ))}
    </select>
  );
}

/** Who sees each section and who may add me: the same controls on both screens. */
function PrivacyFields({
  value,
  onChange,
  withAchievements = false,
}: {
  value: Privacy;
  onChange: (p: Privacy) => void;
  /** Not in onboarding: complete_social_onboarding has no such setting. */
  withAchievements?: boolean;
}) {
  const t = useT().social;
  // «Достижения» (docs/xp.md): with the flag «battle» and a database that has the setting.
  const xpOn = useXpOn();
  const achievements = withAchievements && xpOn && value.achievements ? value.achievements : null;
  return (
    <div className="flex flex-col divide-y divide-border rounded-[16px] border border-border bg-card">
      {SECTIONS.map((s) => (
        <label
          key={s}
          htmlFor={`privacy-${s}`}
          className="flex items-center justify-between gap-3 px-4 py-3"
        >
          <span className="text-[15px] font-medium text-foreground">{t.sections[s]}</span>
          <Select
            id={`privacy-${s}`}
            value={value[s]}
            options={VISIBILITIES}
            labels={t.visibility}
            onChange={(v) => onChange({ ...value, [s]: v })}
          />
        </label>
      ))}
      {achievements ? (
        <label
          htmlFor="privacy-achievements"
          className="flex items-center justify-between gap-3 px-4 py-3"
        >
          <span className="text-[15px] font-medium text-foreground">{t.sections.achievements}</span>
          <Select
            id="privacy-achievements"
            value={achievements}
            options={VISIBILITIES}
            labels={t.visibility}
            onChange={(v) => onChange({ ...value, achievements: v })}
          />
        </label>
      ) : null}
      <label htmlFor="privacy-who" className="flex items-center justify-between gap-3 px-4 py-3">
        <span className="text-[15px] font-medium text-foreground">{t.onboarding.whoCanAdd}</span>
        <Select
          id="privacy-who"
          value={value.who_can_add}
          options={WHO}
          labels={t.whoCanAdd}
          onChange={(v) => onChange({ ...value, who_can_add: v })}
        />
      </label>
    </div>
  );
}

/**
 * «Твой профиль путешественника»: shown the first time the owner opens the
 * profile or the friends page. «Готово» saves the settings and lets friends
 * see «Хочу поехать» from now on (👍 were private before).
 */
export function OnboardingDialog({
  open,
  onOpenChange,
  initial,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  initial?: Privacy | null;
}) {
  const lang = useLang();
  const t = useT().social.onboarding;
  const save = useSavePrivacy();
  const [value, setValue] = useState<Privacy>(initial ?? DEFAULT_PRIVACY);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    if (initial) setValue(initial);
  }, [initial]);
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        className="max-h-[90dvh] max-w-[480px] overflow-y-auto rounded-[16px]"
        data-testid="social-onboarding"
      >
        <DialogHeader className="text-left">
          <DialogTitle className="h3-display text-foreground">{t.title}</DialogTitle>
          <DialogDescription className="text-[15px]">{t.text}</DialogDescription>
        </DialogHeader>
        <p className="rounded-[12px] bg-secondary px-4 py-3 text-[14px] text-foreground">
          {t.likesNote}
        </p>
        <p className="text-[14px] text-muted-foreground">{t.everyone}</p>
        {error ? <FormAlert>{error}</FormAlert> : null}
        <PrivacyFields value={value} onChange={setValue} />
        <div className="flex flex-col gap-3 sm:flex-row-reverse">
          <button
            type="button"
            className={cn(primaryBtn, "flex-1")}
            disabled={save.isPending}
            data-testid="social-onboarding-done"
            onClick={() =>
              save.mutate(
                { ...value, onboarding: true },
                {
                  onSuccess: () => onOpenChange(false),
                  onError: (e) => setError(socialErrorMessage(e, lang)),
                },
              )
            }
          >
            {save.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
            {t.done}
          </button>
          <button
            type="button"
            className={cn(secondaryBtn, "flex-1")}
            onClick={() => onOpenChange(false)}
          >
            {t.later}
          </button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

type OwnRow = {
  first_name: string | null;
  last_name: string | null;
  username: string | null;
  bio: string | null;
  phone: string | null;
  city: string | null;
  cover: string | null;
};

/** The owner's own row (profiles own read): city and cover, and what save_my_profile needs back. */
function useOwnRow(enabled: boolean) {
  const { user } = useAuth();
  const uid = user?.id ?? null;
  return useQuery({
    queryKey: ["social", uid, "own-row"],
    enabled: enabled && !!uid,
    queryFn: async (): Promise<OwnRow | null> => {
      const { data, error } = await untypedSupabase
        .from("profiles")
        .select("first_name, last_name, username, bio, phone, city, cover")
        .eq("id", uid!)
        .maybeSingle();
      // Before the migration there is no city or cover: the fields are not shown.
      if (error) return null;
      return data as OwnRow | null;
    },
  });
}

/** «Приватность»: who sees each section, who may add me, the cover and the city. */
export function PrivacySheet({
  open,
  onOpenChange,
  privacy,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  privacy: Privacy | null;
}) {
  const lang = useLang();
  const t = useT().social;
  const { user } = useAuth();
  const uid = user?.id ?? null;
  const qc = useQueryClient();
  const save = useSavePrivacy();
  const own = useOwnRow(open);
  const [value, setValue] = useState<Privacy>(privacy ?? DEFAULT_PRIVACY);
  const [cover, setCover] = useState<Cover>("teal");
  const [city, setCity] = useState("");
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    if (open && privacy) setValue(privacy);
  }, [open, privacy]);
  useEffect(() => {
    if (own.data) {
      setCover(
        ((COVERS as string[]).includes(own.data.cover ?? "") ? own.data.cover : "teal") as Cover,
      );
      setCity(own.data.city ?? "");
    }
  }, [own.data]);

  const saveProfile = useMutation({
    mutationFn: async () => {
      const row = own.data;
      if (!row?.first_name || !row.last_name || !row.username) return;
      const { error: e } = await untypedSupabase.rpc("save_my_profile", {
        first_name: row.first_name,
        last_name: row.last_name,
        username: row.username,
        bio: row.bio ?? "",
        phone: row.phone ?? "",
        city: city.trim(),
        cover,
      });
      if (e) throw e;
    },
    onSettled: () => invalidateSocial(qc, uid),
  });

  const onSave = async () => {
    setError(null);
    const row = own.data;
    const lookChanged = !!row && ((row.city ?? "") !== city.trim() || row.cover !== cover);
    // save_my_profile needs the names: say so instead of «Сохранено».
    if (lookChanged && (!row?.first_name || !row.last_name || !row.username)) {
      setError(t.privacySheet.needNames);
      return;
    }
    try {
      await save.mutateAsync(value);
      if (own.data && ((own.data.city ?? "") !== city.trim() || own.data.cover !== cover)) {
        await saveProfile.mutateAsync();
      }
      toast.success(t.privacySheet.saved);
      onOpenChange(false);
    } catch (e) {
      setError(socialErrorMessage(e, lang));
    }
  };

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent
        side="right"
        className="flex w-full flex-col gap-0 overflow-y-auto p-0 sm:max-w-[480px]"
      >
        <SheetHeader className="space-y-1 border-b border-border p-6 pr-12 text-left">
          <SheetTitle className="text-[22px] font-bold text-foreground">
            {t.privacySheet.title}
          </SheetTitle>
          <SheetDescription className="text-[15px] text-muted-foreground">
            {t.onboarding.everyone}
          </SheetDescription>
        </SheetHeader>
        <div className="flex flex-1 flex-col gap-6 p-6">
          {error ? <FormAlert>{error}</FormAlert> : null}
          {own.data ? (
            <>
              <fieldset className="flex flex-col gap-2">
                <legend className="mb-2 text-[15px] font-semibold text-foreground">
                  {t.privacySheet.cover}
                </legend>
                <div className="flex flex-wrap gap-3">
                  {COVERS.map((c) => (
                    <button
                      key={c}
                      type="button"
                      aria-pressed={cover === c}
                      aria-label={t.covers[c]}
                      title={t.covers[c]}
                      onClick={() => setCover(c)}
                      className={cn(
                        "relative h-12 w-16 rounded-[12px] border-2 transition-colors duration-150",
                        coverClass(c),
                        cover === c ? "border-foreground" : "border-transparent",
                      )}
                    >
                      {cover === c ? (
                        <Check
                          className="absolute inset-0 m-auto h-5 w-5 text-white drop-shadow"
                          aria-hidden
                        />
                      ) : null}
                    </button>
                  ))}
                </div>
              </fieldset>
              <label className="flex flex-col gap-1.5 text-[15px] font-semibold text-foreground">
                {t.privacySheet.city}
                <input
                  value={city}
                  maxLength={60}
                  onChange={(e) => setCity(e.target.value)}
                  className="h-12 w-full rounded-[12px] border border-input bg-card px-4 text-[16px] font-normal text-foreground focus-visible:border-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/20"
                />
                <span className="text-[13px] font-normal text-muted-foreground">
                  {t.profile.cityAndBio}
                </span>
              </label>
            </>
          ) : null}
          <PrivacyFields value={value} onChange={setValue} withAchievements />
        </div>
        <div className="sticky bottom-0 border-t border-border bg-card p-6 pb-[max(1.5rem,var(--safe-bottom))]">
          <button
            type="button"
            className={cn(primaryBtn, "w-full")}
            disabled={save.isPending || saveProfile.isPending}
            onClick={() => void onSave()}
          >
            {save.isPending || saveProfile.isPending ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : null}
            {t.privacySheet.save}
          </button>
        </div>
      </SheetContent>
    </Sheet>
  );
}
