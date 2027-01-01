// A new password on a page where no entry matches exactly must reach the existing entry (with its notes)
// instead of a duplicate: related entries first, "choose another entry…" search, the page address added,
// and updates that never overwrite an entry changed meanwhile or holding undecryptable fields.
import "./chrome-stub";
import { resetStorage } from "./chrome-stub";
import { NotificationService } from "../src/background/notify";
import { LoginOutcomes } from "../src/background/login-outcomes";
import { VaultService } from "../src/background/vault-service";
import { local } from "../src/background/store";
import { t } from "../src/shared/i18n";
import { CipherType, DEFAULT_SETTINGS, type ItemView } from "../src/shared/types";

let failed = 0;
const check = (n: string, ok: boolean, info: any = "") => {
  console.log((ok ? "PASS " : "FAIL ") + n + (ok ? "" : " " + JSON.stringify(info)));
  if (!ok) failed++;
};

const login = (id: string, name: string, username: string, password: string, uri: string, over: Partial<ItemView> = {}): ItemView =>
  ({
    accountKey: "a1",
    id,
    type: CipherType.Login,
    name,
    edit: true,
    revisionDate: "2026-01-01T00:00:00Z",
    fields: [],
    attachments: [],
    passwordHistory: [],
    login: { username, password, uris: [{ uri, match: null }], passkeys: 0 },
    ...over,
  }) as unknown as ItemView;

// the owner's case: the device got a host name, the entry still has only its IP (and 2FA backup codes in its notes)
const ARCHIVE = login("arch", "Dokumentenarchiv", "admin", "old-pw", "https://192.0.2.20", { notes: "backup codes" });
// same host on another port, and an unrelated login
const NAS = login("nas", "NAS", "admin", "nas-pw", "https://192.0.2.10");
const OTHER = login("other", "Forum", "alex", "x", "https://forum.example.org");
let ITEMS: ItemView[] = [ARCHIVE, NAS, OTHER];
let BAR_RENDERED = true;
let MATCHES: ItemView[] = [];
const saved: { accountKey: string; item: ItemView; isNew: boolean; opts: any }[] = [];

const svc: any = Object.create(VaultService.prototype);
svc.ready = Promise.resolve();
svc.accounts = [{ key: "a1" }];
svc.settings = { ...DEFAULT_SETTINGS };
svc.matchesForUrl = async () => MATCHES;
svc.findItem = async (accountKey: string, id: string) => ITEMS.find((i) => i.accountKey === accountKey && i.id === id);
svc.getVault = async () => ({ items: ITEMS, folders: [] });
svc.isUnlocked = () => true;
svc.publicAccounts = () => [{ key: "a1", status: "unlocked", label: "Privat", color: "#123456", initials: "P", serverLabel: "x" }];
svc.saveItem = async (accountKey: string, item: ItemView, isNew: boolean, opts: any) => {
  saved.push({ accountKey, item, isNew, opts });
  return item;
};

const ns: any = new (NotificationService as any)(
  svc,
  { injectContentScript: async () => {}, probe: async () => null, barRendered: async () => BAR_RENDERED },
  new LoginOutcomes(local),
);

async function prompt(url: string, username: string, password: string) {
  const token = crypto.randomUUID();
  const p = { token, tabId: 1, url, host: new URL(url).host, username, password, created: Date.now(), shown: false };
  await ns.put(p);
  return token;
}

(async () => {
  // 1. new host name, entry stored with the IP only: no URL rule finds it, the search does (pre-filled with the username)
  resetStorage();
  saved.length = 0;
  let token = await prompt("https://raphael.example.de/geraete", "admin", "new-pw");
  let d = await ns.dataFor(token);
  check("unrelated host: save offered, search pre-filled with the username", d.kind === "save" && d.searchHint === "admin", d);
  const found = (await ns.search(token, "admin")).targets;
  const hit = found.find((x: any) => x.itemId === "arch");
  check("search finds the entry, shows its notes, says it does not match the page", !!hit && hit.extras.includes("notes") && !hit.matchesPage, found);
  check("search by folder-less name works too", (await ns.search(token, "archiv")).targets.some((x: any) => x.itemId === "arch"));
  let r = await ns.update(token, [{ accountKey: "a1", itemId: "arch" }], true);
  const u = saved[0]?.item;
  check("searched entry updated", r.ok && saved.length === 1 && !saved[0].isNew && u.login.password === "new-pw", r);
  check("notes untouched, old password in the history", u?.notes === "backup codes" && u?.passwordHistory[0]?.password === "old-pw", u);
  check(
    "page address added, the IP kept",
    u?.login.uris.map((x: any) => x.uri).join() === "https://192.0.2.20,https://raphael.example.de",
    u?.login.uris,
  );
  check("added address matches this host only", u?.login.uris[1]?.match === 1, u?.login.uris);
  check(
    "update checks the revision of the copy it writes and refuses read-only",
    saved[0]?.opts?.expectRevision === "2026-01-01T00:00:00Z" && saved[0]?.opts?.requireEdit === true,
    saved[0]?.opts,
  );

  // 2. an entry the user was never shown cannot be updated through the token
  resetStorage();
  saved.length = 0;
  token = await prompt("https://raphael.example.de/geraete", "admin", "new-pw");
  r = await ns.update(token, [{ accountKey: "a1", itemId: "arch" }], false);
  check("entry not offered or searched: refused", !r.ok && saved.length === 0, r);

  // 3. same host on another port: offered as a related entry, one at a time, "save new" stays possible
  resetStorage();
  saved.length = 0;
  token = await prompt("https://192.0.2.10:9443/login", "admin", "new-nas-pw");
  d = await ns.dataFor(token);
  check("same host, other port: related update offered", d.kind === "update" && d.related && d.targets[0]?.itemId === "nas" && d.canSave, d);
  check("related target does not match the page yet", d.targets[0]?.matchesPage === false, d.targets);
  r = await ns.update(token, [{ accountKey: "a1", itemId: "nas" }, { accountKey: "a1", itemId: "arch" }], false);
  check("related: two targets refused", !r.ok && saved.length === 0, r);
  r = await ns.update(token, [{ accountKey: "a1", itemId: "nas" }], false);
  check("related: the chosen entry updated, no address added without the tick", r.ok && saved[0]?.item.login!.uris.length === 1, r);

  // 4. the related entry already has the submitted password: still offered (only the address is added), so the
  //    bar's presence does not confirm a guessed password
  resetStorage();
  saved.length = 0;
  token = await prompt("https://192.0.2.10:9443/login", "admin", "nas-pw");
  d = await ns.dataFor(token);
  check("related entry with this password: offered, marked", d.kind === "update" && d.targets[0]?.samePassword === true, d);
  r = await ns.update(token, [{ accountKey: "a1", itemId: "nas" }], true);
  const same = saved[0]?.item;
  check("same password: no history entry, address added", r.ok && !same?.passwordHistory?.length && same?.login.uris.length === 2, same);

  // 4a. "never" and app addresses are no related web logins
  ITEMS = [
    login("nv", "Never", "admin", "x", "https://192.0.2.30", {}),
    login("app", "App", "admin", "x", "androidapp://192.0.2.30", {}),
  ];
  ITEMS[0].login!.uris[0].match = 5 as any;
  resetStorage();
  token = await prompt("https://192.0.2.30:8443/", "admin", "y");
  check("never / app addresses: not related", (await ns.dataFor(token)).kind === "save");
  // 4a'. the default rule "never" and addresses without a scheme
  ITEMS = [login("bare", "Bare", "admin", "x", "192.0.2.30")];
  resetStorage();
  token = await prompt("https://192.0.2.30:8443/", "admin", "y");
  check("address without scheme: related", (await ns.dataFor(token)).related === true);
  svc.settings = { ...DEFAULT_SETTINGS, defaultUriMatch: 5 };
  resetStorage();
  token = await prompt("https://192.0.2.30:8443/", "admin", "y");
  check("default rule never: not related", (await ns.dataFor(token)).kind === "save");
  svc.settings = { ...DEFAULT_SETTINGS };
  ITEMS = [ARCHIVE, NAS, OTHER];

  // 4f. "add address" never changes a password that changed meanwhile, and says when the address is there already
  resetStorage();
  saved.length = 0;
  token = await prompt("https://192.0.2.10:8443/", "admin", "nas-pw");
  await ns.dataFor(token);
  NAS.login!.password = "changed-elsewhere";
  r = await ns.update(token, [{ accountKey: "a1", itemId: "nas" }], true, true);
  check("add address after a password change elsewhere: refused", !r.ok && saved.length === 0, r);
  NAS.login!.password = "nas-pw";
  const exactNas = login("nasx", "NAS exact", "admin", "nas-pw", "https://192.0.2.10:8443", {});
  exactNas.login!.uris[0].match = 3 as any;
  ITEMS = [exactNas];
  resetStorage();
  token = await prompt("https://192.0.2.10:8443/login", "admin", "nas-pw");
  d = await ns.dataFor(token);
  r = await ns.update(token, [{ accountKey: "a1", itemId: "nasx" }], true, true);
  check("address already there (exact rule): reported, not 'added'", !r.ok && /schon im Eintrag/.test(r.error ?? "") && saved.length === 0, { d, r });
  ITEMS = [ARCHIVE, NAS, OTHER];

  // 4g. the bar is hidden or covered on the page: nothing is saved or changed
  BAR_RENDERED = false;
  resetStorage();
  saved.length = 0;
  token = await prompt("https://192.0.2.10:8443/", "admin", "new");
  await ns.dataFor(token);
  r = await ns.update(token, [{ accountKey: "a1", itemId: "nas" }], false);
  const rs = await ns.save(token, "a1");
  check("bar not rendered: update and save refused", !r.ok && !rs.ok && saved.length === 0, { r, rs });
  BAR_RENDERED = true;

  // 4c. https-only entry, http page: the address is not added (it would switch off the https protection)
  resetStorage();
  saved.length = 0;
  token = await prompt("http://192.0.2.10:8080/", "admin", "new");
  d = await ns.dataFor(token);
  check("http page, https-only entry: address cannot be added", d.targets[0]?.itemId === "nas" && d.targets[0]?.canAddUri === false, d.targets);
  r = await ns.update(token, [{ accountKey: "a1", itemId: "nas" }], true);
  check("http page: password updated, no http address", r.ok && saved[0]?.item.login!.uris.length === 1, saved[0]?.item.login);

  // 4d. the entry changed (another device) after the bar showed it: refused once, then allowed
  resetStorage();
  saved.length = 0;
  token = await prompt("https://192.0.2.10:9443/login", "admin", "newer");
  await ns.dataFor(token);
  const nasIdx = ITEMS.indexOf(NAS);
  ITEMS[nasIdx] = { ...NAS, revisionDate: "2026-03-03T00:00:00Z", notes: "changed elsewhere" } as ItemView;
  r = await ns.update(token, [{ accountKey: "a1", itemId: "nas" }], false);
  check("changed since shown: refused once", !r.ok && /inzwischen geändert/.test(r.error) && saved.length === 0, r);
  r = await ns.update(token, [{ accountKey: "a1", itemId: "nas" }], false);
  check("second try: updated on top of the current entry", r.ok && saved[0]?.item.notes === "changed elsewhere", r);
  ITEMS[nasIdx] = NAS;

  // 4e. a closed request stays closed, and an update does not remove a newer request of the tab
  resetStorage();
  token = await prompt("https://raphael.example.de/geraete", "admin", "a");
  await ns.close(token);
  check("closed request: search finds nothing", (await ns.search(token, "admin")).targets.length === 0);
  check("closed request: not revived", (await ns.byToken(token)) === undefined);
  resetStorage();
  const t1 = await prompt("https://raphael.example.de/geraete", "admin", "a");
  await ns.search(t1, "admin");
  const stale = await ns.byToken(t1);
  const t2 = await prompt("https://raphael.example.de/geraete", "admin", "b");
  await ns.drop(stale);
  check("dropping an old request keeps the newer one", (await ns.byToken(t2))?.token === t2);

  // 4b. same host, but another username: a second account, not the same one under another address
  resetStorage();
  token = await prompt("https://192.0.2.10:9443/login", "second", "pw");
  check("same host, other username: save, nothing related", (await ns.dataFor(token)).kind === "save");
  // an entry that already matches the page with another username is no related entry either
  MATCHES = [NAS];
  token = await prompt("https://192.0.2.10/login", "root", "pw");
  d = await ns.dataFor(token);
  check("matching entry with another username: save", d.kind === "save", d);
  MATCHES = [];

  // 5. save stays the default when nothing is related and search finds nothing
  resetStorage();
  token = await prompt("https://new.example.net/", "nobody", "pw");
  d = await ns.dataFor(token);
  check("nothing related: save", d.kind === "save" && !d.related, d);

  // 6. saveItem refuses entries with undecryptable fields and entries changed since they were shown
  const real: any = Object.create(VaultService.prototype);
  real.account = () => ({ id: "u" });
  real.ensureKeys = async () => ({});
  real.rawSync = async () => ({ ciphers: [{ id: "arch", edit: true, revisionDate: "2026-02-02T00:00:00Z" }] });
  real.api = () => ({ send: async () => ({}) });
  real.unlocked = new Map();
  const broken = { ...ARCHIVE, notes: t("[Entschlüsselung fehlgeschlagen]") };
  let errFlag = "";
  await real.saveItem("a1", { ...ARCHIVE, failedFields: true }, false, {}).catch((e: Error) => (errFlag = e.message));
  check("flagged undecryptable field (any language): not saved", errFlag.includes("nicht vollständig entschlüsselt"), errFlag);
  let errRo = "";
  const ro: any = Object.create(real);
  ro.rawSync = async () => ({ ciphers: [{ id: "arch", edit: false, revisionDate: "2026-01-01T00:00:00Z" }] });
  await ro.saveItem("a1", ARCHIVE, false, { requireEdit: true }).catch((e: Error) => (errRo = e.message));
  check("became read-only: refused instead of a folder-only save", errRo !== "", errRo);
  let err = "";
  await real.saveItem("a1", broken, false, {}).catch((e: Error) => (err = e.message));
  check("undecryptable field: not saved", err.includes("nicht vollständig entschlüsselt"), err);
  err = "";
  await real.saveItem("a1", ARCHIVE, false, { expectRevision: "2026-01-01T00:00:00Z" }).catch((e: Error) => (err = e.message));
  check("entry changed since shown: not saved", err.includes("inzwischen geändert"), err);

  console.log(failed ? `${failed} FAILED` : "ALL PASSED");
  process.exit(failed ? 1 : 0);
})();
