import { useState } from "react";
import { ShareSheet } from "@/components/xp/ShareSheet";
import { useLang } from "@/i18n";
import {
  drawAchievementImage,
  drawBattleImage,
  drawLeagueImage,
  drawSeasonResultImage,
  xpImageFile,
  type XpImageFormat,
  type XpImageMap,
} from "@/lib/xpImage";

/*
 * The dev page /dev/xp-share (src/routes/dev.xp-share.tsx): every picture in
 * every format through the real «Поделиться» window. Not in production.
 */

const INVITE = "https://tourricon.com/battle?ref=nurbek";

// A stand-in for the map of task 2 (src/lib/battleMap.ts): three boxes.
const DEMO_MAP: XpImageMap = {
  viewBox: "0 0 100 60",
  regions: [
    { code: "chui", d: "M5 5h40v20h-40z" },
    { code: "issyk_kul", d: "M50 5h45v25h-45z" },
    { code: "naryn", d: "M30 30h40v25h-40z" },
  ],
};

type Case = {
  key: string;
  label: string;
  title: string;
  text: string;
  url: string;
  files?: (format: XpImageFormat) => Promise<File[]>;
};

export function XpShareShowcase() {
  const lang = useLang();
  const [format, setFormat] = useState<XpImageFormat>("story");
  // ?open=<case> mounts that window already open, as a caller showing it at once would.
  const [open, setOpen] = useState<string | null>(() =>
    typeof window === "undefined" ? null : new URLSearchParams(window.location.search).get("open"),
  );

  const cases: Case[] = [
    {
      key: "achievement",
      label: "Достижение",
      title: "Поделиться достижением",
      text: "Я побывал во всех областях Кыргызстана!",
      url: "https://tourricon.com/u/nurbek/a/regions_all?ref=nurbek",
      files: async (f) => [
        xpImageFile(
          await drawAchievementImage({
            format: f,
            lang,
            code: "regions_all",
            name: "Весь Кыргызстан",
            shareText: "Я побывал во всех областях Кыргызстана!",
            rarity: "legendary",
            nick: "nurbek",
            league: "gold",
            inviteUrl: INVITE,
          }),
          "achievement",
          "regions_all",
          f,
        ),
      ],
    },
    {
      key: "league",
      label: "Лига",
      title: "Поделиться лигой",
      text: "Я теперь Легенда Тянь-Шаня",
      url: INVITE,
      files: async (f) => [
        xpImageFile(
          await drawLeagueImage({
            format: f,
            lang,
            league: "legend",
            leagueName: "Легенда Тянь-Шаня",
            total: 12450,
            nextThreshold: null,
            nick: "nurbek",
            inviteUrl: INVITE,
          }),
          "league",
          "legend",
          f,
        ),
      ],
    },
    {
      key: "battle",
      label: "Батл",
      title: "Поделиться местом в батле",
      text: "Я за Иссык-Кульскую область в Батле областей! Поддержите",
      url: INVITE,
      files: async (f) => [
        xpImageFile(
          await drawBattleImage({
            format: f,
            lang,
            regionCode: "issyk_kul",
            regionName: "Иссык-Кульская область",
            place: 7,
            seasonName: "Зима 2026",
            nick: "nurbek",
            inviteUrl: INVITE,
            map: DEMO_MAP,
          }),
          "battle",
          "issyk_kul",
          f,
        ),
      ],
    },
    {
      key: "season",
      label: "Итоги сезона",
      title: "Итоги сезона",
      text: "Иссык-Кульская область — победитель сезона «Зима 2026»!",
      url: "https://tourricon.com/battle",
      files: async (f) => [
        xpImageFile(
          await drawSeasonResultImage({
            format: f,
            lang,
            seasonName: "Зима 2026",
            places: [
              { regionName: "Иссык-Кульская область", points: 12840 },
              { regionName: "Бишкек", points: 11920 },
              { regionName: "Нарынская область", points: 9310 },
            ],
            map: DEMO_MAP,
          }),
          "season",
          "winter_2026",
          f,
        ),
      ],
    },
    {
      key: "link",
      label: "Только ссылка",
      title: "Позови друзей в батл",
      text: "Выходи со мной на Батл областей",
      url: INVITE,
    },
  ];

  return (
    <div className="container-page py-10">
      <h1 className="h2-display text-foreground">Картинки «поделиться»</h1>
      <fieldset className="mt-6 flex flex-wrap gap-4">
        <legend className="mb-2 text-[14px] text-muted-foreground">Формат</legend>
        {(["story", "post", "og"] as const).map((f) => (
          <label key={f} className="inline-flex items-center gap-2 text-[15px]">
            <input
              type="radio"
              name="format"
              checked={format === f}
              onChange={() => setFormat(f)}
            />
            {f}
          </label>
        ))}
      </fieldset>
      <div className="mt-6 flex flex-wrap gap-2">
        {cases.map((c) => (
          <button
            key={c.key}
            type="button"
            onClick={() => setOpen(c.key)}
            className="press h-11 rounded-[12px] border border-border px-4 text-[15px] font-semibold"
          >
            {c.label}
          </button>
        ))}
      </div>
      {cases.map((c) => (
        <ShareSheet
          key={c.key}
          open={open === c.key}
          onOpenChange={(o) => setOpen(o ? c.key : null)}
          title={c.title}
          text={c.text}
          url={c.url}
          files={
            c.files
              ? () => {
                  // Counted for the e2e: a window draws its picture once per opening.
                  const w = window as unknown as { __xpFilesCalls?: number };
                  w.__xpFilesCalls = (w.__xpFilesCalls ?? 0) + 1;
                  return c.files!(format);
                }
              : undefined
          }
          analytics={{ type: c.key }}
        />
      ))}
    </div>
  );
}
