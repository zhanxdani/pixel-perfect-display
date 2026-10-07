/**
 * Database errors in the page's language (docs/i18n.md, «Коды ошибок»).
 *
 * Every error a person can see starts with a stable code («own_tour_booking:
 * Нельзя оставить заявку на собственный тур»). Russian pages keep showing the
 * messages they always did (per-function maps by `hint`); other languages
 * translate by the code, then by the hint, then fall back to a generic text.
 */
import type { SiteLang } from "@/i18n";
import { errorCode } from "@/lib/errors";
import type { DbErrorCode } from "@/types/i18n";

export const EN_DB_ERRORS: Record<DbErrorCode, string> = {
  auth_required: "Please sign in.",
  account_blocked: "Your account is blocked.",
  admin_only: "Admins only.",
  invalid_language: "Unknown language.",
  invalid_mode: "Unknown mode.",
  mode_not_organizer:
    "Tour operator mode becomes available once you create a tour operator profile.",
  organizer_required: "You need a tour operator profile.",
  organizer_exists: "You already have a tour operator profile.",
  organizer_invalid_name: "Enter a name from 2 to 120 characters.",
  organizer_invalid_type: "Choose private guide or company.",
  organizer_invalid_region: "Region not found.",
  organizer_invalid_description: "The description must be up to 1000 characters.",
  organizer_invalid_contacts: "One of the contacts is too long.",
  email_not_confirmed: "Confirm your email first.",
  tour_unavailable: "This tour is not taking requests right now.",
  own_tour_booking: "You cannot send a request for your own tour.",
  booking_invalid_name: "Enter your name.",
  booking_invalid_phone: "Check the phone number.",
  booking_invalid_email: "Check the email.",
  booking_invalid_date: "Choose a date from tomorrow onwards.",
  booking_invalid_participants: "That number of people is not allowed.",
  booking_comment_too_long: "The comment is too long.",
  booking_duplicate: "You have already sent a request for this tour.",
  booking_not_found: "Request not found.",
  own_tour_booking_status: "You cannot be both the traveller and the operator of one request.",
  booking_transition_not_allowed: "This action is not available now. Refresh the page.",
  booking_too_early: "You can mark the tour as done only on or after the requested date.",
  booking_reason_required: "Give a reason.",
  booking_reason_too_long: "The reason is too long.",
  review_booking_not_found: "Request not found.",
  own_tour_review: "You cannot review your own tour.",
  review_not_completed: "You can review a tour only after it has taken place.",
  review_too_late: "The time to write a review has passed.",
  review_duplicate: "You have already reviewed this trip.",
  review_invalid_rating: "Choose a rating from 1 to 5.",
  review_invalid_text: "The review must be 20 to 2000 characters.",
  review_not_found: "Review not found.",
  review_edit_too_late: "The time to edit this review has passed.",
  reply_duplicate: "This review already has a reply.",
  reply_invalid_text: "The reply must be 1 to 1000 characters.",
  report_invalid_reason: "Choose a reason.",
  report_comment_required: "Describe what is wrong.",
  report_comment_too_long: "The comment is too long.",
  report_duplicate: "You have already reported this review.",
  tour_not_found: "Tour not found.",
  tour_invalid_number: "Check the number fields.",
  tour_invalid_title: "The title must be 3 to 120 characters.",
  tour_invalid_short_description: "The short description must be up to 300 characters.",
  tour_invalid_description: "The description must be up to 5000 characters.",
  tour_invalid_format: "Check the format and difficulty.",
  tour_invalid_price: "Check the price.",
  tour_invalid_duration: "Check the duration.",
  tour_invalid_participants: "Check the number of participants.",
  tour_invalid_min_age: "Check the minimum age.",
  tour_invalid_language: "Unknown tour language.",
  tour_text_too_long: "One of the fields is too long.",
  tour_invalid_photos: "Photos must be uploaded by you.",
  tour_invalid_days: "Check the itinerary.",
  tour_too_many_days: "The itinerary has too many days.",
  tour_day_text_too_long: "The itinerary text is too long.",
  tour_submit_not_allowed: "This tour cannot be sent for review now.",
  tour_incomplete: "Fill in the required fields of the tour.",
  tour_no_photos: "Add at least one photo.",
  tour_no_locations: "Add at least one place.",
  tour_hide_not_allowed: "Only a published tour can be hidden.",
  tour_show_not_allowed: "This tour cannot be shown without review.",
  tour_not_pending: "This tour is not waiting for review.",
  tour_not_published: "This tour is not published.",
  list_invalid: "This field must be a list.",
  list_item_too_long: "One of the list items is too long.",
  list_too_many_items: "The list has too many items.",
  translation_invalid_language: "Unknown translation language.",
  translation_same_language:
    "No translation is needed into the original language — edit the tour itself.",
  translation_invalid_data: "No translation data.",
  translation_invalid_title: "The title must be 3 to 120 characters.",
  translation_invalid_short_description: "The short description must be up to 300 characters.",
  translation_invalid_description: "The description must be up to 5000 characters.",
  translation_text_too_long: "The requirements text is too long.",
  translation_invalid_days: "Check the itinerary.",
  translation_invalid_day: "Itinerary day not found.",
  translation_day_text_too_long: "The itinerary text is too long.",
  admin_account_delete: "An admin account cannot be deleted here.",
  admin_invalid_status: "Invalid status.",
  admin_comment_required: "Add a comment.",
  admin_comment_too_long: "The comment is too long.",
  admin_same_status: "The request already has this status.",
  admin_reason_required: "Give a reason.",
  admin_reason_too_long: "The reason is too long.",
  admin_value_required: "No value given.",
  admin_self: "You cannot remove your own admin rights.",
  admin_self_status: "You cannot change the status of your own account.",
  report_not_found: "Report not found.",
  report_already_handled: "The report has already been handled.",
  review_same_status: "The review already has this status.",
  user_not_found: "User not found.",
  category_invalid_icon: "The icon is too long.",
  category_invalid_sort_order: "Invalid sort order.",
  category_not_found: "Category not found.",
  location_invalid_region: "Region not found.",
  location_invalid_synonyms: "Check the synonyms.",
  location_not_found: "Place not found.",
  region_not_found: "Region not found.",
  reference_invalid_name: "The name must be 1 to 100 characters.",
  hero_invalid_data: "No hero data to save.",
  hero_text_too_long: "One of the hero texts is too long.",
  hero_invalid_autoplay: "Photos change every 3 to 30 seconds.",
  hero_too_many_slides: "At most 5 slides.",
  hero_invalid_slide: "Check the slide.",
  hero_invalid_image: "Add a photo to the slide.",
  hero_invalid_label: "The button label must be 1 to 40 characters.",
  hero_invalid_link: "Check where the slide button leads.",
};

const GENERIC: Record<SiteLang, string> = {
  ru: "Что-то пошло не так. Попробуйте ещё раз.",
  en: "Something went wrong. Please try again.",
};

/**
 * The message for a database error: Russian — by hint (as always); other
 * languages — by the stable code, then by the hint, then a generic text.
 */
export function dbErrorMessage(
  error: unknown,
  lang: SiteLang,
  byHint: Readonly<Record<string, string>>,
  generic: string = GENERIC[lang],
): string {
  const hint = (error as { hint?: string } | null)?.hint ?? "";
  if (lang === "ru") return byHint[hint] ?? generic;
  const code = errorCode(error) as DbErrorCode | null;
  return (code && EN_DB_ERRORS[code]) || byHint[hint] || generic;
}
