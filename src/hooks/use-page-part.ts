import { useCallback, useEffect, useState, type ComponentType } from "react";
import { toast } from "sonner";
import { loadOptional, reloadForPart } from "@/lib/staleBuild";

/**
 * A sheet of a page in a file of its own, not in the page's first load
 * (docs/seo.md, «Скорость»): the catalog's filters, the form of a request. It
 * comes ahead, once the page is up (`prepare`), or when it is opened; `opening`
 * — asked for, still on its way. The page never falls with it: not loaded
 * ahead — nothing is said; opened and still not there — a new page if the site
 * answers (docs/deploy.md, «Старая вкладка после выкладки»), else the page
 * stays and `failed` says so. Closed meanwhile — neither.
 *
 * `load` is a constant of the module; `id` keeps one message for many taps.
 */
export function usePagePart<P extends object>(
  load: () => Promise<ComponentType<P>>,
  { failed, id }: { failed: string; id: string },
) {
  const [Part, setPart] = useState<ComponentType<P> | null>(null);
  const [open, setOpen] = useState(false);

  const come = useCallback(async () => {
    const part = await loadOptional(load);
    setPart(() => part);
  }, [load]);
  const prepare = useCallback(() => void come().catch(() => {}), [come]);

  useEffect(() => {
    if (!open || Part) return;
    let wanted = true;
    come().catch(async () => {
      if (!wanted || (await reloadForPart()) || !wanted) return;
      setOpen(false);
      toast.error(failed, { id });
    });
    return () => {
      wanted = false;
    };
  }, [open, Part, come, failed, id]);

  return { Part, open, setOpen, prepare, opening: open && !Part };
}
