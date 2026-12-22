import assert from "node:assert/strict";
import test from "node:test";
import { parseStrings, resourceName, resources, resourceText } from "./android-strings.mjs";

test("a table is read with its comments and escapes", () => {
  const table = parseStrings('/* "a.b" = "no"; */\n"a.b" = "say \\"hi\\"\\nnow";\n"c" = "x";');
  assert.deepEqual(
    [...table],
    [
      ["a.b", 'say "hi"\nnow'],
      ["c", "x"],
    ],
  );
  assert.throws(() => parseStrings('"a" = "1";\n"a" = "2";'), /twice/);
});

test("a text is written the way Android reads it", () => {
  assert.equal(resourceName("profile.row.bookings"), "profile_row_bookings");
  assert.equal(resourceText("%@ of %@, %lld%%"), "%1$s of %2$s, %3$d%%");
  assert.equal(resourceText("%2$@ then %1$@"), "%2$s then %1$s");
  assert.equal(resourceText("Tourricon'го & <b>\n"), "Tourricon\\'го &amp; &lt;b>\\n");
  assert.equal(resourceText("Вы: "), "Вы:\\u0020");
  assert.equal(resourceText("@name"), "\\@name");
});

test("a text that names the iPhone needs one of its own", () => {
  const read = () => '"a.b" = "On this iPhone";';
  assert.throws(() => resources("en", { tables: ["T"], android: {} }, read), /Apple/);
  const own = { "a.b": { en: "On this phone" } };
  assert.match(resources("en", { tables: ["T"], android: own }, read), />On this phone</);
  assert.throws(() => resources("ru", { tables: ["T"], android: own }, read), /no text in ru/);
});

test("two keys never become one name", () => {
  const read = () => '"a.b" = "1";\n"a_b" = "2";';
  assert.throws(() => resources("en", { tables: ["T"], android: {} }, read), /both a_b/);
});

test("what the Android app has no use for is left out", () => {
  const read = () => '"wallet.add" = "Add to Apple Wallet";\n"wallet.date" = "Date";';
  const xml = resources("en", { tables: ["T"], skip: ["wallet.add"], android: {} }, read);
  assert.match(xml, />Date</);
  assert.doesNotMatch(xml, /Wallet/);
});

test("a table with a prefix keeps its keys apart from another's", () => {
  const read = (_, table) => (table === "A" ? '"error" = "Wait";' : '"error" = "Not sent";');
  const tables = ["A", { table: "B", prefix: "b." }];
  const xml = resources("en", { tables, android: {} }, read);
  assert.match(xml, /name="error">Wait</);
  assert.match(xml, /name="b_error">Not sent</);
  const skipped = resources("en", { tables, skip: ["b."], android: {} }, read);
  assert.doesNotMatch(skipped, /b_error/);
});
