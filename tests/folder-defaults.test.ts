import { folderTemplates, setFolderTemplate, validTemplate } from "../src/shared/folder-defaults";
import { localData } from "./chrome-stub";
import { strict as assert } from "node:assert";
import { setFolderLength, folderLengths, suggestedName } from "../src/shared/folder-defaults";
import { generateWithSavedOptions } from "../src/shared/generator";
import { searchMatch } from "../src/popup/util";
import { conflictingLogins, plainHttp } from "../src/shared/cleanup";
import { CipherType, ItemView } from "../src/shared/types";

(async () => {
  await setFolderLength("work", "a", 10);
  await setFolderLength("work", "b", 20);
  await setFolderLength("private", "a", 28);
  assert.deepEqual(await folderLengths("work"), { a: 10, b: 20 });
  assert.equal((await folderLengths("private")).a, 28);
  for (const bad of [4, 129, 10.1, NaN]) await assert.rejects(setFolderLength("work", "a", bad));
  localData.generatorOptions = { mode: "password", password: { length: 24 } };
  for (const n of [10, 20, undefined]) assert.equal((await generateWithSavedOptions(n)).length, n ?? 24);
  localData.generatorPolicy = { minLength: 18, minNumbers: 2, minSpecial: 1 };
  assert.equal((await generateWithSavedOptions(10)).length, 18);
  await setFolderLength("work", "a");
  assert.deepEqual(await folderLengths("work"), { b: 20 });
  const item = (password: string, port = 8080, accountKey = "work") => ({
    accountKey, viewPassword: true, name: "NAS", type: CipherType.Login,
    login: { password, username: "admin", uris: [{ uri: "http://nas:" + port + "/login?token=secret" }] },
  } as ItemView);
  const a = item("a"), b = item("b");
  assert.equal(suggestedName(a, "IT/Server"), "IT/Server · nas:8080 · admin");
  assert.equal(suggestedName({ ...a, organizationId: "team" }, "Private"), "nas:8080 · admin");
  const template = "{Kunde} – {Dienst} – {Benutzer}";
  await setFolderTemplate("work", "a", template);
  assert.equal((await folderTemplates("private")).a, undefined);
  assert.equal((await folderTemplates("work")).a, template);
  assert.equal(suggestedName(a, "Kunden/Müller", template), "Müller – nas:8080 – admin");
  assert.equal(suggestedName(a, "IT", "{Host}:{Port} / {Benutzer}"), "nas:8080 / admin");
  assert.equal(suggestedName(item("pw", 80), "IT", "{Host}:{Port} / {Benutzer}"), "nas / admin");
  assert.equal(suggestedName({ ...a, organizationId: "team" }, "Private", template), "nas:8080 – admin");
  assert.equal(suggestedName(a, "Private", "VPN – {Dienst}"), "VPN – nas:8080");
  assert(!validTemplate("{Passwort}"));
  await assert.rejects(setFolderTemplate("work", "a", "{Dienst} {Falsch}"));
  await setFolderTemplate("work", "a");
  assert.deepEqual(await folderTemplates("work"), {});
  assert(searchMatch(a, "ADMIN server", ["IT/Server"]));
  assert(!searchMatch(a, "ADMIN server", ["HR"]));
  assert.deepEqual(plainHttp([a]), [a]);
  assert.deepEqual(conflictingLogins([a,b,item("c",8085),item("c",8080,"private")]), [a,b]);
  console.log("ALL PASSED");
})();
