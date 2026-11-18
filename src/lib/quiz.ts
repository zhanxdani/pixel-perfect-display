/**
 * «Какой вы путешественник?» (docs/quiz.md): five questions, four kinds of
 * traveller, the answer that counts most wins. Texts are in the dictionaries
 * (quiz); here only the order of the answers and the catalog filter of each kind.
 */
export const TRAVELLERS = ["nomad", "peak", "lake", "culture"] as const;
export type Traveller = (typeof TRAVELLERS)[number];

/** The order the answers are shown in, per question: not the same place every time. */
export const ANSWER_ORDER: Traveller[][] = [
  ["nomad", "peak", "lake", "culture"],
  ["peak", "culture", "nomad", "lake"],
  ["lake", "nomad", "culture", "peak"],
  ["culture", "lake", "peak", "nomad"],
  ["nomad", "culture", "peak", "lake"],
];

/** The catalog's kind of tour for each traveller: the first slug the site has. */
export const TRAVELLER_CATEGORIES: Record<Traveller, string[]> = {
  nomad: ["horseback-tours", "horse-tours", "type-nomad-home"],
  peak: ["hiking", "mountain-tours"],
  lake: ["lakes"],
  culture: ["excursions"],
};

/** The traveller the answers point to most; a tie goes to the earlier kind. */
export function travellerOf(answers: Traveller[]): Traveller {
  const count = (t: Traveller) => answers.filter((a) => a === t).length;
  return TRAVELLERS.reduce((best, t) => (count(t) > count(best) ? t : best), TRAVELLERS[0]);
}
