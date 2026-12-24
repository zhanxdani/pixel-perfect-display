/**
 * Every language at once, for the server (src/server.ts): one process draws
 * the pages of all three. The browser loads the page's language only
 * (src/i18n/index.ts, loadPageTexts).
 */
import { addDictionary } from "@/i18n";
import en from "@/i18n/en";
import ky from "@/i18n/ky";
import ru from "@/i18n/ru";

addDictionary("ru", ru);
addDictionary("en", en);
addDictionary("ky", ky);
