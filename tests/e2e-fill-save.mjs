// Browser test against Vaultwarden (server A, see tests/reset-servers.sh) and the test site (:9000):
// after filling an entry that is stored for another address, the save/update bar belongs to that entry
// (not to the other logins of the page with the same username), and "Ausfüllen und speichern" in the
// popup fills and adds the page's address to the entry.
import { chromium } from "playwright-core";
import { mkdirSync, rmSync } from "node:fs";
import path from "node:path";
import { TMP, chromiumOptions } from "./env.mjs";

/** On a host:port page the popup shows only the suggestions; open the full vault list (1.7.0). */
async function expandVault(page) {
  await page.waitForSelector('[data-testid="all-items"], [data-testid="show-vault"]', { timeout: 15000 });
  const more = page.locator('[data-testid="show-vault"]');
  if (await more.count()) await more.click();
  await page.waitForSelector('[data-testid="all-items"]', { timeout: 5000 });
}

const EXT = path.resolve("dist/chrome");
const SHOTS = process.env.SHOTS ?? TMP + "/shots";
const PW = "Test-Passwort-123!";
const SITE = "http://localhost:9000";
mkdirSync(SHOTS, { recursive: true });
const profile = TMP + "/profile-fill-save";
rmSync(profile, { recursive: true, force: true });

let failed = 0;
const check = (n, ok, info = "") => {
  console.log((ok ? "PASS " : "FAIL ") + n + (ok ? "" : " " + info));
  if (!ok) failed++;
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const waitFor = async (fn, ms = 10000) => {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    const v = await fn().catch(() => undefined);
    if (v) return v;
    await sleep(200);
  }
  return undefined;
};

const ctx = await chromium.launchPersistentContext(profile, {
  ...chromiumOptions,
  headless: true,
  locale: "de-DE",
  args: [`--disable-extensions-except=${EXT}`, `--load-extension=${EXT}`, "--no-sandbox", "--lang=de-DE"],
  viewport: { width: 1100, height: 760 },
});
let [sw] = ctx.serviceWorkers();
if (!sw) sw = await ctx.waitForEvent("serviceworker");
const extId = new URL(sw.url()).host;
const ext = await ctx.newPage();
await ext.goto(`chrome-extension://${extId}/inline-menu.html#rpc`);
const rpcRaw = (name, args = {}) => ext.evaluate(([n, a]) => chrome.runtime.sendMessage({ rpc: n, args: a }), [name, args]);
const rpc = async (name, args = {}) => {
  const r = await rpcRaw(name, args);
  if (!r?.ok) throw new Error(name + ": " + r?.error);
  return r.data;
};
const f = await rpc("loginStart", { server: "selfhosted", baseUrl: "http://localhost:8001", email: "alex@privat.test", password: PW });
check("login", f.step === "done", JSON.stringify(f));
await rpc("loginAck");
await rpc("setSettings", { language: "de", theme: "light", promptSave: true, promptUpdate: true });
const A = (await rpc("getState")).accounts[0].key;

const USER = "dev@geraet.test";
const newLogin = async (name, password, uri, username = USER, notes = "") => {
  const r = await rpcRaw("saveItem", {
    accountKey: A,
    isNew: true,
    item: {
      id: "",
      accountKey: A,
      type: 1,
      name,
      favorite: false,
      reprompt: 0,
      edit: true,
      viewPassword: true,
      collectionIds: [],
      fields: [],
      notes,
      folderId: null,
      organizationId: null,
      login: { username, password, totp: "", uris: [{ uri, match: null }], passkeys: 0 },
    },
  });
  if (!r?.ok) throw new Error("saveItem " + name + ": " + r?.error);
};
// the right entry is stored for another address; three stale ones match the page with the same username
await newLogin("Geraet richtig", "Richtig-1", "http://device.example.test");
for (const n of [1, 2, 3]) await newLogin("Geraet alt " + n, "Alt-" + n, SITE);
const itemNamed = async (name) => (await rpc("getVault")).items.find((i) => i.name === name && !i.deletedDate);
const right = await itemNamed("Geraet richtig");

const notifyFrame = (site, ms = 8000) => waitFor(async () => site.frames().find((fr) => fr.url().includes("/notification.html")), ms);
async function openSite() {
  const p = await ctx.newPage();
  await p.goto(`${SITE}/login.html`);
  await p.waitForTimeout(500);
  const tabId = await sw.evaluate(async (u) => (await chrome.tabs.query({ url: u + "*" }))[0]?.id, `${SITE}/login.html`);
  return { p, tabId };
}
/** the bar ignores clicks for a moment after it appeared or changed (arming delay against clickjacking) */
async function armedClick(fr, sel) {
  await sleep(700);
  await fr.click(sel);
}
async function submit(p) {
  await p.waitForTimeout(800);
  await p.mouse.click(5, 5);
  await p.click("button[type=submit]");
}

// 1. fill the right entry (explicit choice), log in unchanged: no bar at all (before: "update" for the 3 stale ones)
{
  const { p, tabId } = await openSite();
  const r = await rpcRaw("autofill", { accountKey: A, itemId: right.id, tabId, force: true });
  check("forced fill ok", r?.ok && r.data.ok, JSON.stringify(r));
  check("password filled", (await p.inputValue("#p")) === "Richtig-1");
  await submit(p);
  check("no save/update bar after filling and logging in", !(await notifyFrame(p, 6000)));
  await p.close();
}

// 2. fill the right entry, then type a new password: the bar offers only that entry
{
  const { p, tabId } = await openSite();
  await rpcRaw("autofill", { accountKey: A, itemId: right.id, tabId, force: true });
  await p.fill("#p", "Neu-2");
  await submit(p);
  const fr = await notifyFrame(p, 10000);
  check("update bar shown", !!fr);
  if (fr) {
    await fr.waitForSelector('[data-testid="notify-update"]', { timeout: 10000 });
    await p.waitForTimeout(400);
    await p.screenshot({ path: `${SHOTS}/fill-save-update-bar.png` });
    const body = (await fr.textContent("body")) ?? "";
    check("bar names the filled entry", body.includes("Geraet richtig"), body);
    check("bar names none of the stale entries", !body.includes("Geraet alt"), body);
    // the filled entry is stored for another address: adding the page address is ticked by default;
    // untick it here, step 3 needs the entry to stay unmatched
    check("address tick on for an entry stored elsewhere", await fr.isChecked('[data-testid="notify-add-uri"]'));
    await fr.uncheck('[data-testid="notify-add-uri"]');
    await armedClick(fr, '[data-testid="notify-update"]');
    const pw = await waitFor(async () => ((await itemNamed("Geraet richtig"))?.login.password === "Neu-2" ? true : undefined), 10000);
    check("filled entry updated", !!pw);
    const stale = await itemNamed("Geraet alt 1");
    check("stale entry untouched", stale?.login.password === "Alt-1");
  }
  await p.close();
}

// 3. "Ausfüllen und speichern" in the popup (opened as its own window, so the site stays the active tab)
{
  const { p } = await openSite();
  const popupPromise = ctx.waitForEvent("page");
  await sw.evaluate((u) => chrome.windows.create({ url: u, type: "popup", width: 400, height: 640 }), `chrome-extension://${extId}/popup.html`);
  const pop = await popupPromise;
  await expandVault(pop);
  await pop.waitForTimeout(500);
  const row = pop.locator('[data-testid="item-row"][data-name="Geraet richtig"]');
  await row.locator('button[aria-label="Weitere Optionen"]').click();
  const entry = pop.locator('[data-testid="menu-fill-save"]');
  check("menu offers Ausfüllen und speichern", (await entry.count()) === 1);
  // a matching entry does not offer it
  if ((await entry.count()) === 1) {
    await entry.click();
    const msg = (await pop.textContent('[role="dialog"]')) ?? "";
    check("confirmation names the address", msg.includes(SITE), msg);
    await pop.screenshot({ path: `${SHOTS}/fill-save-confirm.png` });
    await pop.click('[data-testid="confirm-ok"]');
    const uris = await waitFor(async () => {
      const it = await itemNamed("Geraet richtig");
      return it?.login.uris.length === 2 ? it.login.uris.map((u) => u.uri) : undefined;
    }, 10000);
    check("page address added to the entry", JSON.stringify(uris) === JSON.stringify(["http://device.example.test", SITE]), JSON.stringify(uris));
    check("filled after saving", (await p.inputValue("#p")) === "Neu-2");
    const m = await rpc("getPageMatches", { url: `${SITE}/login.html` });
    check("entry now suggested for the page", m.itemIds.includes(`${A}::${right.id}`), JSON.stringify(m));
  }
  if (!pop.isClosed()) await pop.close();
  await p.close();
}

// 4. no entry matches exactly, but one is stored for the same host on another port (same username):
//    "change the password in the existing entry?", notes untouched, the page address added
await newLogin("Relativ", "Rel-1", "http://localhost:8123", "rel@geraet.test", "Backup-Codes 1234");
{
  const { p } = await openSite();
  await p.fill("#u", "rel@geraet.test");
  await p.fill("#p", "Rel-2");
  await submit(p);
  const fr = await notifyFrame(p, 10000);
  check("related: bar shown", !!fr);
  if (fr) {
    await fr.waitForSelector('[data-testid="notify-target"]', { timeout: 10000 });
    await p.waitForTimeout(400);
    await p.screenshot({ path: `${SHOTS}/fill-save-related-bar.png` });
    const body = (await fr.textContent("body")) ?? "";
    check("related: asks to change the existing entry", body.includes("Passwort in bestehendem Eintrag ändern?") && body.includes("Relativ"), body);
    check("related: shows that the entry has notes", body.includes("Notizen"), body);
    check("related: offers saving a new entry instead", (await fr.locator('[data-testid="notify-save-new"]').count()) === 1);
    check("related: address tick on", await fr.isChecked('[data-testid="notify-add-uri"]'));
    await armedClick(fr, '[data-testid="notify-update"]');
    const it = await waitFor(async () => {
      const x = await itemNamed("Relativ");
      return x?.login.password === "Rel-2" ? x : undefined;
    }, 10000);
    check("related: entry updated", !!it);
    check("related: notes untouched", it?.notes === "Backup-Codes 1234", it?.notes);
    check("related: page address added", JSON.stringify(it?.login.uris.map((u) => u.uri)) === JSON.stringify(["http://localhost:8123", SITE]), JSON.stringify(it?.login.uris));
    const all = (await rpc("getVault")).items.filter((i) => i.name === "Relativ" || i.name === "localhost");
    check("related: no duplicate created", all.length === 1, all.map((i) => i.name).join());
  }
  await p.close();
}

// 5. the owner's case: the device got a host name, the entry has only its IP. Save bar → "update an existing
//    entry instead…" → search pre-filled with the username → the entry gets the password and the address
await newLogin("Dokumentenarchiv", "Archiv-1", "http://192.0.2.20", "archiv-admin", "2FA-Backup: 1111 2222");
{
  const { p } = await openSite();
  await p.fill("#u", "archiv-admin");
  await p.fill("#p", "Archiv-2");
  await submit(p);
  const fr = await notifyFrame(p, 10000);
  check("search: save bar shown", !!fr);
  if (fr) {
    await fr.waitForSelector('[data-testid="notify-pick"]', { timeout: 10000 });
    await fr.click('[data-testid="notify-pick"]');
    check("search: pre-filled with the username", (await fr.inputValue('[data-testid="notify-search"]')) === "archiv-admin");
    const row = fr.locator('[data-testid="notify-target"]', { hasText: "Dokumentenarchiv" });
    await row.waitFor({ timeout: 10000 });
    await row.click();
    await p.waitForTimeout(300);
    await p.screenshot({ path: `${SHOTS}/fill-save-search-bar.png` });
    check("search: address tick on", await fr.isChecked('[data-testid="notify-add-uri"]'));
    // right after the choice changed, a click does not count (a page could have slid the bar under it)
    await fr.uncheck('[data-testid="notify-add-uri"]');
    await fr.check('[data-testid="notify-add-uri"]');
    await fr.click('[data-testid="notify-update"]');
    await sleep(1500);
    check("search: click right after a change ignored", (await itemNamed("Dokumentenarchiv"))?.login.password === "Archiv-1");
    await armedClick(fr, '[data-testid="notify-update"]');
    const it = await waitFor(async () => {
      const x = await itemNamed("Dokumentenarchiv");
      return x?.login.password === "Archiv-2" ? x : undefined;
    }, 10000);
    check("search: entry updated", !!it);
    check("search: notes untouched", it?.notes === "2FA-Backup: 1111 2222", it?.notes);
    check("search: old password in the history", it?.passwordHistory?.[0]?.password === "Archiv-1", JSON.stringify(it?.passwordHistory));
    check("search: address added, IP kept", JSON.stringify(it?.login.uris.map((u) => u.uri)) === JSON.stringify(["http://192.0.2.20", SITE]), JSON.stringify(it?.login.uris));
    check("search: no new entry", !(await rpc("getVault")).items.some((i) => i.name === "localhost" && !i.deletedDate));
  }
  await p.close();
}

// 6. the background saves only while the bar is really on screen: the page's own tab answers for its bar,
//    and a page that hides it (opacity on an ancestor – Firefox cannot see that in the framed bar) gets a "no"
{
  const { p, tabId } = await openSite();
  await p.fill("#u", "verdeckt");
  await p.fill("#p", "Verdeckt-1");
  await submit(p);
  const fr = await notifyFrame(p, 10000);
  check("covered: save bar shown", !!fr);
  if (fr) {
    await fr.waitForSelector('[data-testid="notify-save"]', { timeout: 10000 });
    // the bar counts only after it has been on screen for the arming delay
    await p.waitForTimeout(700);
    const token = decodeURIComponent(new URL(fr.url()).hash.slice(1));
    const ask = () => sw.evaluate(([id, tok]) => chrome.tabs.sendMessage(id, { cmd: "barRendered", token: tok }, { frameId: 0 }), [tabId, token]);
    check("covered: visible bar reported as rendered", (await ask())?.rendered === true);
    check("covered: other token not rendered", (await sw.evaluate((id) => chrome.tabs.sendMessage(id, { cmd: "barRendered", token: "x" }, { frameId: 0 }), tabId))?.rendered === false);
    await p.evaluate(() => (document.documentElement.style.opacity = "0.02"));
    check("covered: hidden bar reported as not rendered", (await ask())?.rendered === false);
    await p.evaluate(() => {
      document.documentElement.style.opacity = "";
      const d = document.createElement("div");
      d.id = "cover";
      d.style.cssText = "position:fixed;inset:0;z-index:2147483647;background:#fff";
      document.body.appendChild(d);
    });
    await p.waitForTimeout(200);
    check("covered: bar under another element not rendered", (await ask())?.rendered === false);
    // uncovered only at the moment of the click: not yet visible long enough
    await p.evaluate(() => document.getElementById("cover").remove());
    await p.waitForTimeout(50);
    check("covered: shown again just now, not confirmed", (await ask())?.rendered === false);
    await p.waitForTimeout(700);
    check("covered: visible long enough again, confirmed", (await ask())?.rendered === true);
    // slid away slowly (1 px per frame stays under any per-frame tolerance): the period restarts
    await p.evaluate(
      () =>
        new Promise((done) => {
          // the root moves (the bar's own styles are guarded and would close it)
          let n = 0;
          const step = () => {
            document.documentElement.style.setProperty("translate", `${-++n}px 0`);
            if (n < 20) requestAnimationFrame(step);
            else done();
          };
          requestAnimationFrame(step);
        }),
    );
    check("covered: slowly moved bar not confirmed", (await ask())?.rendered === false);
    check("covered: bar still open after the drift", (await p.locator("mw-notification").count()) === 1);
  }
  await p.close();
}

await ctx.close();
console.log(failed ? `E2E ${failed} FAILED` : "E2E ALL PASSED");
process.exit(failed ? 1 : 0);
