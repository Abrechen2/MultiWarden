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
let MATCHES: ItemView[] = [];
const saved: { accountKey: string; item: ItemView; isNew: boolean; opts: any }[] = [];

const svc: any = Object.create(VaultService.prototype);
svc.ready = Promise.resolve();
svc.accounts = [{ key: "a1" }];
svc.settings = { ...DEFAULT_SETTINGS };
svc.matchesForUrl = async () => MATCHES;
svc.findItem = async (accountKey: string, id: string) => ITEMS.find((i) => i.accountKey === accountKey && i.id === id);
svc.getVault = async () => ({ items: ITEMS, folders: [] });
svc.publicAccounts = () => [{ key: "a1", status: "unlocked", label: "Privat", color: "#123456", initials: "P", serverLabel: "x" }];
svc.saveItem = async (accountKey: string, item: ItemView, isNew: boolean, opts: any) => {
  saved.push({ accountKey, item, isNew, opts });
  return item;
};

const ns: any = new (NotificationService as any)(
  svc,
  { injectContentScript: async () => {}, probe: async () => null },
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
  check("update checks the revision of the copy it writes", saved[0]?.opts?.expectRevision === "2026-01-01T00:00:00Z", saved[0]?.opts);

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

  // 4. the related entry already has the submitted password: nothing to ask
  resetStorage();
  token = await prompt("https://192.0.2.10:9443/login", "admin", "nas-pw");
  check("related entry already has this password: no prompt", (await ns.dataFor(token)).kind === "none");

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
  let err = "";
  await real.saveItem("a1", broken, false, {}).catch((e: Error) => (err = e.message));
  check("undecryptable field: not saved", err.includes("nicht vollständig entschlüsselt"), err);
  err = "";
  await real.saveItem("a1", ARCHIVE, false, { expectRevision: "2026-01-01T00:00:00Z" }).catch((e: Error) => (err = e.message));
  check("entry changed since shown: not saved", err.includes("inzwischen geändert"), err);

  console.log(failed ? `${failed} FAILED` : "ALL PASSED");
  process.exit(failed ? 1 : 0);
})();
