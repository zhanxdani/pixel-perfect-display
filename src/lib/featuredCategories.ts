/**
 * Tour types marked in gold wherever their button is (docs/living-home.md,
 * «Вокруг света»): a gold ring in the home's story strip, like the ring of a
 * story not seen yet, a gold rim on the hero's chip and on the catalog's type
 * chip. By slug: it stays when the type is renamed (type-agencies was
 * «Тур.фирмы», now «Вокруг света»).
 */
export const GOLD_CATEGORY_SLUGS: ReadonlySet<string> = new Set(["type-agencies"]);

export const isGoldCategory = (slug: string | null | undefined): boolean =>
  !!slug && GOLD_CATEGORY_SLUGS.has(slug);
