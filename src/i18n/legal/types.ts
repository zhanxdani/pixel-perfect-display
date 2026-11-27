/**
 * One section of a legal document. `text` holds paragraphs separated by a
 * blank line; a paragraph whose lines all start with «• » is rendered as a
 * list, and a paragraph with single line breaks keeps them (addresses).
 */
export type LegalSection = {
  title: string;
  text: string;
  /**
   * Text the next edition adds to this section (src/lib/legalEdition.ts):
   * shown apart, «С 5 декабря добавляется», until that day, then as part of
   * the section. A list continues the section's list.
   */
  upcoming?: string;
};
