/**
 * One section of a legal document. `text` holds paragraphs separated by a
 * blank line; a paragraph whose lines all start with «• » is rendered as a
 * list, and a paragraph with single line breaks keeps them (addresses).
 */
export type LegalSection = { title: string; text: string };
