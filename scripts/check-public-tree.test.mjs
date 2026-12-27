import assert from "node:assert/strict";
import { test } from "node:test";
import { findViolations, parseDenylist, privateAddresses } from "./check-public-tree.mjs";

const files = (map) => [Object.keys(map), (p) => map[p] ?? ""];

test("a tracked agent file, spec or local note fails even when .gitignore covers it", () => {
  const [paths, read] = files({
    "CLAUDE.md": "",
    "CLAUDE.local.md": "",
    "AGENTS.md": "",
    ".claude/settings.json": "",
    "docs/superpowers/specs/x.md": "",
    "handovers/2026-12-01/UEBERGABE.md": "",
    "notes.local.txt": "",
    "PENTEST_FINDINGS.md": "",
    ".serena/project.yml": "",
  });
  assert.equal(findViolations(paths, read, null).length, paths.length);
});

test("product files pass", () => {
  const [paths, read] = files({
    "README.md": "",
    "docs/development.md": "",
    "src/background/notify.ts": "",
    "static/manifest.json": "",
    ".github/workflows/ci.yml": "",
  });
  assert.deepEqual(findViolations(paths, read, null), []);
});

test("a private address in product code fails; tests and SVGs may carry one", () => {
  assert.deepEqual(privateAddresses("src/x.ts", 'url = "http://192.168.7.5:3010"'), ["192.168.7.5"]);
  assert.deepEqual(privateAddresses("src/x.ts", "ip 172.20.0.1 and 10.1.2.3"), ["172.20.0.1", "10.1.2.3"]);
  assert.deepEqual(privateAddresses("tests/cleanup.test.ts", "10.0.0.5"), []);
  assert.deepEqual(privateAddresses("static/icons/icon.svg", "M10.0.0.5"), []);
  assert.deepEqual(privateAddresses("a.ts", "8.8.8.8 172.32.0.1 10.82.642.546 v110.0.0.1"), []);
});

test("a denylisted term fails at a word boundary, case-insensitively, and never echoes the term", () => {
  const deny = parseDenylist("# names\nJane Roe\nQX7K2M\n!LICENSE\n");
  const [paths, read] = files({
    "a.test.ts": 'owner: ["jane roe"]',
    "b.ts": "ref QX7K2MZ",
    LICENSE: "Copyright Jane Roe",
  });
  const out = findViolations(paths, read, deny);
  assert.deepEqual(out, ["a.test.ts: contains the term on denylist line-entry 1"]);
  assert.ok(!out.join("\n").toLowerCase().includes("jane"));
});
