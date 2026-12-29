// Offline popup tests. Run with tests/run-node.sh tests/transfer.test.ts and CHROMIUM_PATH.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { after, before, test } from "node:test";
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

async function popup(rpc: (message: any) => Promise<unknown>, items: unknown[]) {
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
    if (rpc === "exportVault") return { ok: true, data: { fileName: "vault.json", data: "{}" } };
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
  const files = unzipSync(readFileSync(await (await download).path()));
  await page.close();
  assert.equal(strFromU8(files["data.json"]), "{}");
  delete files["data.json"];
  return { message, files };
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
  const { files, message } = await exportZip([["Folder", ["ok", "missing", "missing"]]]);
  assert.deepEqual(Object.keys(files), ["attachments/Folder/ok"]);
  assert.match(message!, /2 Anhänge/);
});
