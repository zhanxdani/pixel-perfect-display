// What the iPhone app must not forget, read from its Swift sources: a Mac is
// not needed, so «Checks» runs it on every pull request.
import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const ios = join(dirname(fileURLToPath(import.meta.url)), "../ios");
const code = (path) => readFileSync(join(ios, path), "utf8").replace(/^\s*\/\/.*$/gm, "");
const sources = ["Tourricon", "WalletShared"].flatMap((folder) =>
  readdirSync(join(ios, folder), { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile() && entry.name.endsWith(".swift"))
    .map((entry) => relative(ios, join(entry.parentPath, entry.name))),
);

// Apple refuses an app that asks for the camera without saying what for (5.1.1):
// the only camera of the app's own is the check-in of a hike.
test("the camera's request names the check-in of a hike, in every language", () => {
  const cameras = sources.filter((path) => /\bAVCaptureSession\b/.test(code(path)));
  assert.deepEqual(cameras, ["Tourricon/Features/Battle/Claim/Camera.swift"]);
  const asked = (path, form) => readFileSync(join(ios, path), "utf8").match(form)?.[1] ?? "";
  const strings = /"NSCameraUsageDescription" = "([^"]+)"/;
  assert.match(asked("Tourricon/ru.lproj/InfoPlist.strings", strings), /поход/);
  assert.match(asked("Tourricon/en.lproj/InfoPlist.strings", strings), /hike/);
  assert.match(asked("Tourricon/ky.lproj/InfoPlist.strings", strings), /жүрүш/);
  assert.match(
    asked("Config/Info.plist", /<key>NSCameraUsageDescription<\/key>\s*<string>([^<]+)</),
    /hike/,
  );
  assert.match(asked("store/listing.md", /^- Camera and photos: (.+)$/m), /hike/);
});

test("the queue learns every kind of work when the app starts", () => {
  const list = code("Tourricon/App/OutboxKinds.swift");
  const senders = sources.flatMap((path) => {
    const text = code(path);
    const at = text.search(/\boutbox\.register\(/i);
    if (at < 0 || path === "Tourricon/App/OutboxKinds.swift") return [];
    // The type that tells the queue how its work is sent.
    return [...text.slice(0, at).matchAll(/^(?:final )?(?:enum|class|struct) (\w+)/gm)].at(-1)[1];
  });
  assert.ok(senders.length >= 3, `found only ${senders}`);
  for (const type of senders) {
    assert.match(
      list,
      new RegExp(`\\b${type}\\b[\\w.]*\\.register\\(`),
      `${type} is not in OutboxKinds.register`,
    );
  }
  assert.match(code("Tourricon/App/TourriconApp.swift"), /OutboxKinds\.register\(\)/);
});

// Everything that is written to the phone: SwiftData, files, UserDefaults.
const KEEPS =
  /OfflineStore\.(container|directory)\b|\b(defaults|standard|store|shared\??)\.set\(|@AppStorage\(|\.write\(to:/;

test("every place that keeps something says what becomes of it at sign-out", () => {
  const list = code("Tourricon/App/PersonalData.swift");
  const named = [...list.matchAll(/Place\("([^"]+)"/g)].map((match) => match[1]);
  for (const path of named) assert.ok(existsSync(join(ios, path)), `${path} is gone`);
  assert.equal(new Set(named).size, named.length, "a place is named twice");
  const keepers = sources.filter(
    (path) => path !== "Tourricon/Core/Offline/OfflineStore.swift" && KEEPS.test(code(path)),
  );
  assert.ok(keepers.length >= 15, `found only ${keepers}`);
  assert.deepEqual(
    keepers.filter((path) => !named.includes(path)),
    [],
    "add these files to PersonalData.places: do they forget the person at sign-out, or why not",
  );
  assert.match(code("Tourricon/App/TourriconApp.swift"), /PersonalData\.forget\(\)/);
});

// What is put on the phone after an answer of the server: the file and the line
// that puts it. By then the person may have signed out, and PersonalData.forget
// has already run: nobody would take it away again.
const AFTER_AN_ANSWER = [
  ["Features/Chats/ChatsPush.swift", "registered = (token, account)"],
  ["Features/Chats/ChatsPush.swift", "await ReviewReminderCenter.refresh("],
  ["Features/Chats/ChatsPush.swift", "tripsSetAt = Date()"],
  ["Features/Chats/ChatsPush.swift", "await center.add("],
  ["Features/Chats/ChatsCounters.swift", "messages = ChatsCounters.sum("],
  ["Features/Chats/ChatListModel.swift", "cache?.write("],
  ["Features/Chats/ConversationModel.swift", "cache?.write("],
  ["Features/Reviews/ReviewReminders.swift", "await center.add("],
  ["Features/Wallet/WalletLaunch.swift", "HomeWidgets.tickets(tickets)"],
  ["Features/Wallet/WalletLaunch.swift", "await TourDayActivity.shared.sync(with: tickets)"],
  ["Features/Widgets/HomeWidgets.swift", " battle(found)"],
  ["Features/Battle/Home/BattleHomeModel.swift", "HomeWidgets.battle("],
  ["Features/Battle/Home/BattleHomeModel.swift", "xp = mine"],
  ["Features/Battle/Home/BattleHomeModel.swift", "ClaimsOpen.keep("],
  ["Features/Battle/Xp/XpScreen.swift", "ClaimsOpen.keep("],
  ["Features/Passport/PassportModel.swift", "defaults.set(data, forKey: key)"],
  ["Features/Story/Trip.swift", "defaults.set(data, forKey: key)"],
  ["Features/Organizer/ParticipantsStore.swift", "save(list, source: .departure"],
];

test("a late answer does not bring back the person who signed out", () => {
  const unchecked = AFTER_AN_ANSWER.filter(([path, line]) => {
    const text = code(`Tourricon/${path}`);
    const at = text.indexOf(line);
    assert.ok(at >= 0, `${path}: no «${line}» any more`);
    const before = text.slice(0, at);
    return before.lastIndexOf("PhoneOwner().person ==") < before.lastIndexOf("await ");
  });
  assert.deepEqual(
    unchecked,
    [],
    "compare PhoneOwner().person after the last await before the line",
  );
});

// A hike is marked in the mountains: no answer of the server is not «closed».
test("«Отметить поход» does not go when there is no network", () => {
  assert.match(
    code("Tourricon/Features/Battle/Data/BattleAPI.swift"),
    /static func claimsOpen\(signedIn: Bool\) async -> Bool\? \{/,
  );
  const screen = code("Tourricon/Features/Battle/BattleRoot.swift");
  const from = screen.indexOf("switch model.battle {");
  const states = screen
    .slice(from, screen.indexOf("contestCard", from))
    .split(/\bcase \./)
    .slice(1);
  assert.deepEqual(
    states.map((state) => [state.match(/^\w+/)[0], /\bcheckinCard\b/.test(state)]),
    [
      ["loading", true],
      ["failed", true],
      ["loaded", true],
    ],
  );
});

test("a signed-out phone is no longer sent notifications", () => {
  assert.match(
    code("Tourricon/Core/Push/PushBridge.swift"),
    /unregisterForRemoteNotifications\(\)/,
  );
});
