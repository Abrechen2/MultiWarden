// An export that cannot hold everything says so: broken passkeys are left out and counted (never written
// with empty fields), CSV counts the entries it has no columns for, and archived entries stay archived
// through export and import (JSON and CSV).
import "./chrome-stub";
import { buildExport, decryptExport } from "../src/background/transfer";
import { encryptString, generateCbcHmacKey } from "../src/crypto/bw";
import { fromBitwardenDoc, parseImport } from "../src/popup/import-formats";
import { CipherType, type ItemView } from "../src/shared/types";

let failed = 0;
const check = (n: string, ok: boolean, info: any = "") => {
  console.log((ok ? "PASS " : "FAIL ") + n + (ok ? "" : " " + JSON.stringify(info)));
  if (!ok) failed++;
};

const PASSKEY_FIELDS = ["credentialId", "keyType", "keyAlgorithm", "keyCurve", "keyValue", "rpId", "userHandle", "userName", "counter", "rpName", "userDisplayName", "discoverable"];

(async () => {
  const userKey = generateCbcHmacKey();
  const otherKey = generateCbcHmacKey();
  const keys = { userKey, orgKeys: new Map() } as any;
  const passkey = async (id: string, brokenField?: string) => {
    const o: any = { creationDate: "2026-01-01T00:00:00Z" };
    for (const k of PASSKEY_FIELDS) o[k] = await encryptString(k === "credentialId" ? id : k + "-value", k === brokenField ? otherKey : userKey);
    return o;
  };
  const login = (id: string, over: Partial<ItemView> = {}): ItemView =>
    ({
      accountKey: "a",
      id,
      type: CipherType.Login,
      name: "Login " + id,
      fields: [],
      attachments: [],
      passwordHistory: [],
      login: { username: "alex", password: "pw", uris: [{ uri: "https://example.org", match: null }], passkeys: 0 },
      ...over,
    }) as unknown as ItemView;
  const card = { accountKey: "a", id: "card", type: CipherType.Card, name: "Karte", fields: [], attachments: [], passwordHistory: [], card: { number: "4111" } } as unknown as ItemView;
  const archived = login("arch", { archivedDate: "2026-06-01T00:00:00.000Z" });
  const withKeys = login("pk", { login: { username: "alex", password: "pw", uris: [], passkeys: 2 } as any });
  const ctx: any = {
    accountKey: "a",
    kdf: { kdf: 0, iterations: 600000 },
    keys,
    raw: {
      ciphers: [
        {
          id: "pk",
          type: CipherType.Login,
          name: await encryptString("Login pk", userKey),
          login: { fido2Credentials: [await passkey("good"), await passkey("bad", "keyValue")] },
        },
      ],
      folders: [],
    },
    items: [withKeys, card, archived],
    folders: [],
  };

  // 1. JSON: the broken passkey is left out and counted, the good one is complete
  const json = await buildExport(ctx, "json");
  const doc = JSON.parse(json.data);
  const fido = doc.items.find((i: any) => i.id === "pk").login.fido2Credentials;
  check("json: broken passkey counted", json.gaps.passkeys === 1, json.gaps);
  check("json: broken passkey not written with empty fields", fido.length === 1 && fido.every((f: any) => PASSKEY_FIELDS.every((k) => f[k] !== "")), fido);
  check("json: good passkey complete", fido[0]?.credentialId === "good" && fido[0]?.keyValue === "keyValue-value", fido[0]);
  check("json: card included, nothing skipped", json.gaps.skipped === 0 && doc.items.some((i: any) => i.type === CipherType.Card));

  // 2. CSV: cards and passkeys cannot be written, and the export says so
  const csv = await buildExport(ctx, "csv");
  check("csv: card counted as left out", csv.gaps.skipped === 1, csv.gaps);
  check("csv: passkeys counted as left out", csv.gaps.passkeys === 2, csv.gaps);
  check("csv: card not in the file", !csv.data.includes("Karte"));

  // 3. the account-encrypted export copies the server data: nothing decrypted, nothing lost
  const enc = await buildExport(ctx, "encrypted_json");
  check("encrypted: no gaps", enc.gaps.passkeys === 0 && enc.gaps.skipped === 0 && enc.gaps.unreadable === 0, enc.gaps);

  // 4. entries with fields that could not be decrypted are counted
  const bad = await buildExport({ ...ctx, items: [login("x", { failedFields: true } as any)] }, "json");
  check("json: undecryptable entry counted", bad.gaps.unreadable === 1, bad.gaps);

  // 5. archive state survives export → import, JSON and CSV
  const jsonItems = fromBitwardenDoc(doc);
  check("json import: archived entry stays archived", jsonItems.find((i) => i.name === "Login arch")?.archivedDate === "2026-06-01T00:00:00.000Z", jsonItems);
  check("json import: other entries not archived", !jsonItems.find((i) => i.name === "Login pk")?.archivedDate);
  const csvItems = parseImport(csv.data, "auto").items;
  check("csv import: archived entry stays archived", csvItems.find((i) => i.name === "Login arch")?.archivedDate === "2026-06-01T00:00:00.000Z", csvItems);
  check("import: a broken date is ignored", fromBitwardenDoc({ items: [{ type: 2, name: "n", secureNote: { type: 0 }, archivedDate: "kaputt" }] })[0].archivedDate === undefined);

  // 6. encrypted file with a broken passkey: left out and reported, not imported with empty fields
  const encDoc = JSON.parse(enc.data);
  encDoc.items.find((i: any) => i.id === "pk").login = ctx.raw.ciphers[0].login;
  const plain = await decryptExport(ctx, encDoc);
  check("encrypted import: broken passkey reported", plain.passkeysLeftOut === 1, plain.passkeysLeftOut);

  console.log(failed ? `${failed} FAILED` : "ALL PASSED");
  process.exit(failed ? 1 : 0);
})();
