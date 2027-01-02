// Offline popup tests. Run with tests/run-node.sh tests/transfer.test.ts and CHROMIUM_PATH.
import { localData, resetStorage, sessionData } from "./chrome-stub";
import { VaultService } from "../src/background/vault-service";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { after, before, test, TestContext } from "node:test";
import { buildSync } from "esbuild";
import { strFromU8, strToU8, unzipSync } from "fflate";
import { Browser, chromium } from "playwright-core";
import { encryptFileData, generateCbcHmacKey, serializeKey } from "../src/crypto/bw";
import { chromiumOptions } from "./env.mjs";

const harness = buildSync({
  entryPoints: ["tests/transfer-harness.tsx"],
  bundle: true,
  write: false,
  define: { __TEST__: "false", __FIREFOX__: "false" },
}).outputFiles[0].text;

let browser: Browser;
before(async () => {
  browser = await chromium.launch({ ...chromiumOptions, headless: true });
});
after(() => browser.close());

async function popup(rpc: (message: any) => Promise<unknown>, items?: unknown[]) {
  const page = await browser.newPage({ locale: "de-DE" });
  page.setDefaultTimeout(4000);
  await page.route("https://transfer.test/**", (r) => r.fulfill({ contentType: "text/html", body: "<body></body>" }));
  await page.goto("https://transfer.test/");
  await page.exposeFunction("sendMessage", rpc);
  await page.evaluate((items) => {
    Object.assign(window, { items, chrome: { runtime: { sendMessage: (window as any).sendMessage } } });
  }, items);
  await page.addScriptTag({ content: harness });
  return page;
}

const NO_GAPS = { passkeys: 0, skipped: 0, unreadable: 0 };

async function exportZip(groups: [string, string[]][]) {
  const key = generateCbcHmacKey();
  const items = groups.map(([name, names], i) => ({
    accountKey: "a",
    name,
    id: String(i),
    attachments: names.map((fileName, j) => ({ id: String(j), fileName })),
  }));
  const page = await popup(async ({ rpc, args }) => {
    if (rpc === "verifyMethods") return { ok: true, data: { mp: true } };
    if (rpc === "exportVault") return { ok: true, data: { fileName: "vault.json", data: "{}", gaps: NO_GAPS } };
    const fileName = items[args.itemId].attachments[args.attachmentId].fileName;
    if (fileName === "missing") return { ok: false, error: "offline" };
    const bytes = await encryptFileData(strToU8(`${args.itemId}-${args.attachmentId}`), key);
    const url = "data:application/octet-stream;base64," + Buffer.from(bytes).toString("base64");
    return { ok: true, data: { url, fileName, key: serializeKey(key) } };
  }, items);
  await page.getByTestId("export-format").selectOption("zip");
  await page.fill('input[name="export-secret"]', "test");
  const download = page.waitForEvent("download");
  await page.getByTestId("export-run").click();
  const message = await page.getByRole("status").textContent();
  const banner = (await page.getByTestId("export-incomplete").count()) ? await page.getByTestId("export-incomplete").innerText() : "";
  const files = unzipSync(readFileSync(await (await download).path()));
  await page.close();
  assert.equal(strFromU8(files["data.json"]), "{}");
  delete files["data.json"];
  return { message, files, banner };
}

test("ZIP preserves original paths and every payload, including numbered and case-only collisions", async () => {
  const { files, message } = await exportZip([
    ["Box", ["Plan.pdf", "Plan.pdf", "Plan_1.pdf", "PLAN.PDF", "plan_2.PDF", "Notes"]],
    ["Box", ["Notes"]],
    ["Box_1", ["Notes"]],
    ["BOX", ["Notes"]],
    ["Box_2", ["Notes"]],
    ["A/B", ["a:b", "a?b", "A_B_1"]],
  ]);
  assert.equal(message, "Tresor exportiert");
  assert.equal(Object.keys(files).length, 13);
  assert.equal(new Set(Object.keys(files).map((p) => p.toLowerCase())).size, 13);
  assert.equal(new Set(Object.keys(files).map((p) => p.split("/")[1].toLowerCase())).size, 6);
  assert.equal(strFromU8(files["attachments/Box/Plan_1.pdf"]), "0-2");
  assert.equal(strFromU8(files["attachments/Box/plan_2.PDF"]), "0-4");
  assert.equal(strFromU8(files["attachments/Box_1/Notes"]), "2-0");
  assert.equal(strFromU8(files["attachments/A_B/A_B_1"]), "5-2");
  assert.deepEqual(
    Object.values(files)
      .map((data) => strFromU8(data))
      .sort(),
    ["0-0", "0-1", "0-2", "0-3", "0-4", "0-5", "1-0", "2-0", "3-0", "4-0", "5-0", "5-1", "5-2"],
  );
});

test("incomplete ZIP reports the missing count", async () => {
  const { files, message, banner } = await exportZip([["Folder", ["ok", "missing", "missing"]]]);
  assert.deepEqual(Object.keys(files), ["attachments/Folder/ok"]);
  assert.match(message!, /unvollständig/);
  assert.match(banner, /keine vollständige Sicherung/);
  assert.match(banner, /2 Anhänge/);
});

test("an export with gaps says so and keeps saying it (CSV without cards, broken passkeys)", async () => {
  const page = await popup(async ({ rpc }) => {
    if (rpc === "verifyMethods") return { ok: true, data: { mp: true } };
    if (rpc === "exportVault")
      return { ok: true, data: { fileName: "vault.csv", data: "name\r\n", gaps: { passkeys: 1, skipped: 3, unreadable: 0 } } };
    throw new Error("unexpected " + rpc);
  }, []);
  await page.getByTestId("export-format").selectOption("csv");
  assert.match(await page.getByTestId("export-csv-hint").innerText(), /nur Logins und Notizen/);
  await page.fill('input[name="export-secret"]', "test");
  const download = page.waitForEvent("download");
  await page.getByTestId("export-run").click();
  await download;
  const message = await page.getByRole("status").textContent();
  const banner = await page.getByTestId("export-incomplete").innerText();
  await page.waitForTimeout(500);
  await page.close();
  assert.doesNotMatch(message!, /Tresor exportiert/);
  assert.match(banner, /3 Einträge/);
  assert.match(banner, /1 Passkeys/);
});

// Exercise the real popup and VaultService with an in-memory account and scripted HTTP responses.
async function importFile(
  t: TestContext,
  failure: "sync" | "view" | "offline" | "timeout" | "local" | "rejected" | "lostReply" | "gateway" | "none",
) {
  resetStorage();
  localData.accounts = [{ key: "a", id: "user", urls: { api: "https://vault.test" }, accessToken: "test", accessTokenExp: 1e12 }];
  sessionData["uk:a"] = serializeKey(generateCbcHmacKey());
  const service = new VaultService(() => {});
  await service.ready;
  const calls: string[] = [];
  const posted: any[] = [];
  let offline = failure === "sync";
  t.mock.method(globalThis, "fetch", async (url: string, init: RequestInit) => {
    if (init.method === "POST" && url.endsWith("/ciphers/import")) {
      calls.push("post");
      posted.push(JSON.parse(String(init.body)));
      if (failure === "offline") throw new Error("offline");
      if (failure === "timeout") return new Response(null, { status: 408 });
      if (failure === "rejected") return Response.json({ message: "Invalid input" }, { status: 400 });
      if (failure === "gateway") return new Response(null, { status: 502 });
      return new Response(null, { status: 204 });
    }
    if (!url.includes("/sync?")) throw new Error("Unexpected request");
    calls.push("sync");
    if (offline) throw new Error("offline");
    return Response.json({ profile: {}, ciphers: [] });
  });
  const page = await popup(async ({ rpc, args }) => {
    if (rpc === "importItems") {
      if (failure === "local") return { ok: false, error: "Konto ist gesperrt" };
      const data = await service.importItems(args.accountKey, args.items);
      if (failure === "lostReply") return undefined;
      return { ok: true, data };
    }
    if (rpc === "sync") {
      const ok = await service.sync(args.accountKey).then(
        () => true,
        () => false,
      );
      return { ok: true, data: { ok, errors: {} } };
    }
    assert.equal(rpc, "getVault");
    calls.push("view");
    if (failure === "view" && calls.length === 3) return { ok: false, error: "offline" };
    return { ok: true, data: await service.getVault() };
  });
  t.after(() => page.close());
  await page.getByTestId("import-file").setInputFiles({
    name: "notes.json",
    mimeType: "application/json",
    buffer: Buffer.from(
      JSON.stringify({
        items: [
          { type: 2, name: "First" },
          { type: 2, name: "Second", archivedDate: "2026-06-01T00:00:00.000Z" },
        ],
      }),
    ),
  });
  await page.getByTestId("import-run").click();
  await page.locator(".banner, .toast").first().waitFor();
  return { page, calls, posted, reconnect: () => (offline = false) };
}

test("a confirmed import survives failed syncs and retry only refreshes the vault", async (t) => {
  const { page, calls, reconnect } = await importFile(t, "sync");
  assert.deepEqual(calls, ["post", "sync"]);
  assert.match(await page.innerText("body"), /Import abgeschlossen/);
  assert.equal(await page.getByTestId("import-run").count(), 0);
  const retry = page.getByRole("button", { name: "Ansicht neu laden" });
  await retry.click();
  await page.locator(".banner.error").waitFor();
  reconnect();
  await retry.click();
  await page.waitForSelector("body[data-back]");
  assert.deepEqual(calls, ["post", "sync", "sync", "sync", "view"]);
});

test("a popup reload failure also keeps the confirmation", async (t) => {
  const { page, calls } = await importFile(t, "view");
  assert.match(await page.innerText("body"), /Import abgeschlossen/);
  await page.getByRole("button", { name: "Ansicht neu laden" }).click();
  await page.waitForSelector("body[data-back]");
  assert.deepEqual(calls, ["post", "sync", "view", "view"]);
});

for (const failure of ["offline", "timeout", "gateway", "lostReply"] as const) {
  test(`uncertain import (${failure}) offers only a refresh and never claims success`, async (t) => {
    const { page, calls } = await importFile(t, failure);
    assert.match(await page.innerText("body"), /Importstatus unklar/);
    assert.equal(await page.getByTestId("import-run").count(), 0);
    await page.getByRole("button", { name: "Ansicht neu laden" }).click();
    await page.waitForSelector("body[data-back]");
    assert.doesNotMatch(await page.innerText("body"), /Einträge importiert/);
    assert.equal(calls.filter((c) => c === "post").length, 1);
    assert.deepEqual(calls.slice(-2), ["sync", "view"]);
  });
}

test("local preparation errors leave the form available without posting", async (t) => {
  const { page, calls } = await importFile(t, "local");
  assert.match(await page.innerText("body"), /Konto ist gesperrt/);
  assert.equal(await page.getByTestId("import-run").isEnabled(), true);
  assert.deepEqual(calls, []);
});

test("a rejected import preserves the form for correction", async (t) => {
  const { page, calls } = await importFile(t, "rejected");
  assert.match(await page.innerText("body"), /Import abgelehnt/);
  assert.equal(await page.getByTestId("import-run").isEnabled(), true);
  assert.deepEqual(calls, ["post"]);
});

test("normal import confirms the count after refreshing", async (t) => {
  const { page, calls, posted } = await importFile(t, "none");
  assert.deepEqual(calls, ["post", "sync", "view"]);
  assert.match(await page.innerText("body"), /2 Einträge importiert/);
  // the archived entry of the file is imported as archived, the other one is not
  assert.deepEqual(
    posted[0].ciphers.map((c: any) => c.archivedDate ?? null),
    [null, "2026-06-01T00:00:00.000Z"],
  );
});
