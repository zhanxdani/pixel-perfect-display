import { Download, Loader2 } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { button, Card } from "@/components/admin/contests/ContestAdminUi";
import staffTexts from "@/i18n/staffTexts";
import { contestErrorMessage } from "@/lib/contests";
import { downloadContestCsv, useContestEmailStats, type AdminContest } from "@/lib/contestsAdmin";
import { canSaveFiles } from "@/lib/saveFile";
import type { ContestEmailStatus } from "@/types/contests";

const t = staffTexts.admin.contests.export;
const EMAIL_STATUSES: ContestEmailStatus[] = ["sent", "pending", "sending", "failed", "skipped"];

/** The CSV of all entries (logged) and how the contest's emails are doing. */
export function ExportTab({ contest }: { contest: AdminContest }) {
  const [busy, setBusy] = useState(false);
  const emails = useContestEmailStats(contest.id);

  const download = async () => {
    setBusy(true);
    try {
      const n = await downloadContestCsv(contest.id, contest.slug);
      toast.success(t.downloaded.replace("{n}", String(n)));
    } catch (e) {
      toast.error(contestErrorMessage(e, "ru"));
    } finally {
      setBusy(false);
    }
  };

  const stats = emails.data;
  const total = stats ? EMAIL_STATUSES.reduce((n, s) => n + (stats[s] ?? 0), 0) : 0;

  return (
    <div className="flex flex-col gap-5">
      <Card title={t.title} hint={t.text}>
        <p className="text-[13px] text-muted-foreground">{t.hint}</p>
        {canSaveFiles() ? (
          <div>
            <button
              type="button"
              onClick={() => void download()}
              disabled={busy}
              className={button.primary}
            >
              {busy ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Download className="h-4 w-4" />
              )}
              {t.download}
            </button>
          </div>
        ) : (
          <p className="text-[14px] text-foreground">{t.browserOnly}</p>
        )}
      </Card>
      <Card title={t.emailsTitle}>
        {emails.isPending ? null : stats === null || stats === undefined ? (
          <p className="text-[14px] text-muted-foreground">{t.emailsUnavailable}</p>
        ) : total === 0 ? (
          <p className="text-[14px] text-muted-foreground">{t.emailsNone}</p>
        ) : (
          <ul className="flex flex-wrap gap-x-6 gap-y-2 text-[14px]">
            {EMAIL_STATUSES.filter((s) => stats[s]).map((s) => (
              <li key={s}>
                <span className="text-[18px] font-bold tabular-nums text-foreground">
                  {stats[s]}
                </span>{" "}
                <span className="text-muted-foreground">{t.emails[s]}</span>
              </li>
            ))}
          </ul>
        )}
      </Card>
    </div>
  );
}
