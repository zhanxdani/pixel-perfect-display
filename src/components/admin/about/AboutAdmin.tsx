import { ExternalLink } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { AdminPageHeader } from "@/components/admin/AdminUi";
import { InvestorsTab } from "@/components/admin/about/InvestorsTab";
import { RoadmapTab } from "@/components/admin/about/RoadmapTab";
import { TeamTab } from "@/components/admin/about/TeamTab";
import { TextsTab, type DraftSetter } from "@/components/admin/about/TextsTab";
import { FormAlert, SubmitButton } from "@/components/auth/AuthForm";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import ru from "@/i18n/ru";
import staffTexts from "@/i18n/staffTexts";
import {
  removeAboutFiles,
  settingsPayload,
  useSaveAboutSettings,
  type AboutSettingsPayload,
  type AdminAbout,
} from "@/lib/about";
import { errorText } from "@/lib/errors";

const t = staffTexts.admin.about;
const TABS = ["texts", "team", "roadmap", "investors"] as const;

/**
 * /admin/about (docs/about.md): one settings draft shared by the «Тексты и
 * фото» and «Инвесторам» tabs with one save button; the team and the roadmap
 * save row by row through their dialogs.
 */
export function AboutAdmin({ data }: { data: AdminAbout }) {
  const save = useSaveAboutSettings();
  const [draft, setDraft] = useState<AboutSettingsPayload>(() => settingsPayload(data.settings));
  const [saved, setSaved] = useState<AboutSettingsPayload>(draft);
  const [notice, setNotice] = useState<{ tone: "success" | "error"; text: string } | null>(null);
  const uploaded = useRef<string[]>([]);
  const dirty = JSON.stringify(draft) !== JSON.stringify(saved);

  // The row saved elsewhere (a member deleted — the founder link cleared) is not lost.
  useEffect(() => {
    if (!dirty) {
      const fresh = settingsPayload(data.settings);
      setDraft(fresh);
      setSaved(fresh);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data.settings]);

  useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => {
      e.preventDefault();
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);

  const set: DraftSetter = (key, value) => {
    setDraft((d) => ({ ...d, [key]: value }));
    setNotice(null);
  };

  const onSave = () => {
    const payload = draft;
    save.mutate(
      {
        payload,
        discard: [saved.hero_image_url, saved.investor_deck_url, ...uploaded.current],
      },
      {
        onSuccess: () => {
          uploaded.current = [];
          setSaved(payload);
          setNotice({ tone: "success", text: t.saved });
        },
        onError: (e) => setNotice({ tone: "error", text: errorText(e) || ru.auth.errors.generic }),
      },
    );
  };

  // Leaving the page with fresh uploads unsaved: they are not needed.
  useEffect(
    () => () => {
      void removeAboutFiles(
        uploaded.current.filter((u) => u !== saved.hero_image_url && u !== saved.investor_deck_url),
      );
    },
    [saved.hero_image_url, saved.investor_deck_url],
  );

  const saveBar = (
    <div className="flex flex-col gap-3">
      {notice ? <FormAlert tone={notice.tone}>{notice.text}</FormAlert> : null}
      <div className="flex flex-wrap items-center gap-3">
        <SubmitButton
          type="button"
          onClick={onSave}
          loading={save.isPending}
          disabled={save.isPending || !dirty}
          className="sm:w-auto sm:px-8"
        >
          {t.save}
        </SubmitButton>
        {dirty ? <span className="text-[14px] text-warning">{t.unsaved}</span> : null}
      </div>
    </div>
  );

  return (
    <div className="flex flex-col gap-5">
      <AdminPageHeader title={t.title}>
        <a
          href="/about"
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex min-h-10 items-center gap-1.5 text-[14px] font-semibold text-primary hover:underline"
        >
          {t.openSite}
          <ExternalLink className="h-4 w-4" />
        </a>
      </AdminPageHeader>
      <p className="max-w-3xl text-[14px] text-muted-foreground">{t.hint}</p>

      <Tabs defaultValue="texts">
        <TabsList className="mb-4 h-auto flex-wrap justify-start">
          {TABS.map((tab) => (
            <TabsTrigger key={tab} value={tab} className="h-9">
              {t.tabs[tab]}
            </TabsTrigger>
          ))}
        </TabsList>
        <TabsContent value="texts" className="flex flex-col gap-5">
          <TextsTab
            draft={draft}
            set={set}
            members={data.members}
            stats={data.stats}
            onUploaded={(url) => uploaded.current.push(url)}
          />
          {saveBar}
        </TabsContent>
        <TabsContent value="team">
          <TeamTab members={data.members} founderId={data.settings?.founder_member_id ?? null} />
        </TabsContent>
        <TabsContent value="roadmap">
          <RoadmapTab items={data.roadmap} promises={data.promises} />
        </TabsContent>
        <TabsContent value="investors" className="flex flex-col gap-5">
          <InvestorsTab draft={draft} set={set} onUploaded={(url) => uploaded.current.push(url)} />
          {saveBar}
        </TabsContent>
      </Tabs>
    </div>
  );
}
