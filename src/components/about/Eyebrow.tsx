/** The small teal label above a section's heading («ВО ЧТО МЫ ВЕРИМ»); teal on dark cards too. */
export function Eyebrow({ children }: { children: string }) {
  return (
    <p className="text-[12px] font-bold uppercase tracking-[0.12em] text-primary">{children}</p>
  );
}
