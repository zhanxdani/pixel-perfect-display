import { spawn } from "node:child_process";
import { expect, test } from "@playwright/test";
import { PASSWORD, open, signIn, signOut, sql } from "./support/helpers";

// «Стать продавцом» (docs/shop.md; health audit 2026-11-28): not more than
// three documents wait unattached in an account's folder, also when the uploads
// come at once (HA-0031); a shop named «Демо-спорт» is approved, at an address
// without «demo-» (HA-0030).

const id = (n: number) => `e9f20000-0000-0000-0000-0000000000${String(n).padStart(2, "0")}`;
const UPLOADER = { id: id(1), email: "docs-uploader@e2e.kg" };
const APPLICANT = { id: id(2), email: "docs-demo-sport@e2e.kg" };
const DOC = `${APPLICANT.id}/${id(9)}.pdf`;

/** One upload as the storage API makes it, in its own session; the commit waits a little. */
function upload(n: number): Promise<{ ok: boolean; output: string }> {
  const url = process.env["E2E_DATABASE_URL"];
  if (!url) throw new Error("E2E_DATABASE_URL is not set (run the tests through e2e/run.sh)");
  const claims = JSON.stringify({ sub: UPLOADER.id, role: "authenticated" });
  const script = `
    begin;
    select set_config('request.jwt.claim.sub', '${UPLOADER.id}', true);
    select set_config('request.jwt.claims', '${claims}', true);
    set local role authenticated;
    insert into storage.objects (bucket_id, name, owner, metadata)
    values ('shop-documents', '${UPLOADER.id}/${id(10 + n)}.pdf', '${UPLOADER.id}',
      '{"mimetype": "application/pdf", "size": 1000}');
    select pg_sleep(1.5);
    commit;`;
  return new Promise((resolve) => {
    const child = spawn("psql", [url, "-X", "-q", "-At", "-v", "ON_ERROR_STOP=1", "-c", script]);
    let output = "";
    child.stdout.on("data", (d) => (output += String(d)));
    child.stderr.on("data", (d) => (output += String(d)));
    child.on("close", (code) => resolve({ ok: code === 0, output }));
  });
}

test.beforeAll(() => {
  sql(`
    update public.site_flags set is_on = true where key = 'shop';
    insert into auth.users (id, email, encrypted_password, raw_user_meta_data, email_confirmed_at, created_at) values
      ('${UPLOADER.id}', '${UPLOADER.email}', '${PASSWORD}', '{"name": "Нурлан"}', now(), now() - interval '30 days'),
      ('${APPLICANT.id}', '${APPLICANT.email}', '${PASSWORD}', '{"name": "Асель"}', now(), now() - interval '30 days');
    insert into storage.objects (bucket_id, name, owner) values ('shop-documents', '${DOC}', '${APPLICANT.id}');
    insert into public.shop_seller_applications (user_id, name, kind, city, address, hours, whatsapp, about, document_path)
    values ('${APPLICANT.id}', 'Демо-спорт', 'shop', 'Ош', 'ул. Ленина, 1', '10:00–19:00', '996555000311',
      'Палатки и рюкзаки.', '${DOC}');
  `);
});

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() =>
    localStorage.setItem("tourricon:install-dismissed", new Date().toISOString()),
  );
});

test.afterAll(() => {
  sql(`
    delete from storage.objects where bucket_id = 'shop-documents'
      and (name like '${UPLOADER.id}/%' or name like '${APPLICANT.id}/%');
    delete from public.shop_seller_applications where user_id in ('${UPLOADER.id}', '${APPLICANT.id}');
    delete from public.shop_sellers where user_id in ('${UPLOADER.id}', '${APPLICANT.id}');
    delete from public.storage_purge where path like '${UPLOADER.id}/%' or path like '${APPLICANT.id}/%';
    delete from auth.users where id in ('${UPLOADER.id}', '${APPLICANT.id}');
  `);
});

test("six uploads at once: three documents are kept, the rest are refused", async () => {
  const results = await Promise.all([1, 2, 3, 4, 5, 6].map(upload));
  expect(results.filter((r) => r.ok)).toHaveLength(3);
  for (const refused of results.filter((r) => !r.ok))
    expect(refused.output).toContain("row-level security");
  expect(
    sql(
      `select count(*) from storage.objects where bucket_id = 'shop-documents' and name like '${UPLOADER.id}/%'`,
    ),
  ).toBe("3");
});

test("a shop named «Демо-спорт» is approved, at an address without «demo-»", async ({ page }) => {
  await signIn(page, "admin@e2e.kg");
  await open(page, "/admin/shop?tab=applications");
  const card = page.getByTestId("admin-shop-application").filter({ hasText: "Демо-спорт" });
  await card.getByRole("button", { name: "Одобрить" }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog).toContainText("Одобрить заявку «Демо-спорт»?");
  await dialog.getByRole("button", { name: "Одобрить" }).click();
  await expect(page.getByText("«Демо-спорт»: заявка одобрена, магазин создан")).toBeVisible();
  expect(
    sql(
      `select slug || ':' || is_sample from public.shop_sellers where user_id = '${APPLICANT.id}'`,
    ),
  ).toBe("shop-demo-sport:false");
  await signOut(page);
});
