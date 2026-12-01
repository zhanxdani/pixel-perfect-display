/**
 * CSV for Excel, shared by the exports of the admin panel and the cabinet
 * (docs/contests.md, docs/departures.md): UTF-8 with a BOM (so Cyrillic opens
 * correctly) and «;» between columns (Excel's separator in Russian locales).
 */

/**
 * Texts people typed (entry titles, names) that start like a formula —
 * = + - @ (also full-width, also after spaces, which some spreadsheets trim on
 * import), a tab or a line break — get a leading apostrophe, so Excel shows
 * them as text instead of running them (CSV injection, OWASP).
 */
const FORMULA_START = /^(?:[\t\r\n]|\s*[=+\-@＝＋－＠])/;

/** One CSV cell. */
export const csvCell = (v: unknown) => {
  let s =
    v === null || v === undefined ? "" : typeof v === "boolean" ? (v ? "да" : "нет") : String(v);
  if (typeof v === "string" && FORMULA_START.test(s)) s = `'${s}`;
  return /[";\n\r\t]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

/** The rows (the first one — the column names) as the text of a CSV file. */
export function csvText(rows: readonly (readonly unknown[])[]): string {
  return `\uFEFF${rows.map((r) => r.map(csvCell).join(";")).join("\r\n")}\r\n`;
}

/** Saves the CSV text as a file in the browser. */
export function downloadCsv(text: string, fileName: string) {
  const blob = new Blob([text], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
