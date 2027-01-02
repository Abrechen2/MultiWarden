# Development

Requirement: **Node.js 20** or later.

```bash
npm install
npm run build        # dist/chrome, dist/firefox, dist/opera
npm run build:test   # the same with test hooks (for the browser tests)
npm run typecheck
npm run format
npm run package      # release ZIPs (without test hooks) and source ZIP in release/
node scripts/i18n-check.mjs   # missing translations
```

Load `dist/chrome` (Opera: `dist/opera`) as an unpacked extension, or `dist/firefox` as a temporary add-on in Firefox.

## Project layout

| Path | Contents |
| --- | --- |
| `src/background/` | Service worker: accounts, login, sync, live sync, autofill, passkeys, export/import, policies, Send |
| `src/crypto/` | Bitwarden cryptography (EncString, COSE, KDFs), TOTP, fingerprint phrase, WebAuthn |
| `src/content/` | Content scripts: form detection, filling, passkey bridge |
| `src/popup/` | Popup, sidebar and settings (Preact) |
| `src/inline-menu/`, `src/notification/`, `src/fido2/` | Inline menu, save bar, passkey dialog |
| `src/shared/` | Shared types, translations, themes, policies, duplicate and cleanup logic, list of open source components |
| `static/` | Manifest, HTML pages, icons, store texts (`_locales`) |
| `scripts/` | Packaging, license notices, translation tools, icon rendering |
| `tests/` | Node and browser tests, test websites, server mocks |

## Tests

### Without servers

```bash
bash tests/run-node.sh tests/crypto.test.ts
```

The same works for `policies`, `hardening`, `autofill-hardening`, `clickjacking`, `copy-item`, `move-item`,
`move-item-org`, `duplicates-compare`, `dup-evidence`, `cleanup`, `uri-match`, `folder-defaults`,
`notify-filled`, `notify-existing`, `notify-outcome`, `login-attempt`, `login-outcomes` and `export-gaps`.

Two tests drive a real Chromium without servers: `content-dom` (form detection, visibility, filling) and
`confirm-dialog`. Set `CHROMIUM_PATH` to a Chromium binary (or run `npx playwright-core install chromium`):

```bash
CHROMIUM_PATH=/path/to/chrome bash tests/run-node.sh tests/content-dom.test.ts
```

### Against Vaultwarden

These tests run against real Vaultwarden servers and a Playwright-controlled Chromium with the extension loaded.

Requirements:

- a recent **Vaultwarden** binary with SSO support (directory in `VW_DIR`),
- **Chromium**: either `npx playwright-core install chromium` or the path in `CHROMIUM_PATH`,
- optionally the **official Bitwarden CLI** (`npm i -g @bitwarden/cli`, otherwise the path in `BW_CLI`) for the compatibility test.

```bash
export VW_DIR=$HOME/vaultwarden                  # contains the "vaultwarden" binary
export MW_TEST_TMP=/tmp/multiwarden-tests        # working directory (default: $TMPDIR/multiwarden-tests)
mkdir -p $MW_TEST_TMP
openssl req -x509 -newkey rsa:2048 -nodes -subj /CN=localhost -days 365 \
  -keyout $MW_TEST_TMP/tls.key -out $MW_TEST_TMP/tls.crt

bash tests/reset-servers.sh                      # Vaultwarden on 8001, 8002 (test data) and 8003 (SSO), IdP on 9100 (OIDC_PORT)
node tests/serve.mjs &                           # test websites on 9000
node tests/tls-proxy.mjs 8443 8001 $MW_TEST_TMP/tls.key $MW_TEST_TMP/tls.crt &   # https for the CLI
bash tests/run-all.sh                            # all server tests (up to about 20 minutes)
```

If port 9100 is taken, set `OIDC_PORT` to a free port before `reset-servers.sh`. Use a current Vaultwarden release.

Single tests: `bash tests/run-node.sh tests/service.test.ts` (Node, `chrome.*` is mocked) or
`node tests/e2e-ui.mjs` (browser, run `npm run build:test` first). Reset the servers before tests that change
the test data.

| Test | Covers |
| --- | --- |
| `crypto`, `policies` | Cryptography with test vectors from the Bitwarden SDK, TOTP, fingerprint, policies |
| `service`, `twofactor`, `features`, `sso` | Login, sync, editing, two-step login, attachments, PIN, passkeys and SSO against Vaultwarden |
| `tde`, `e2e-passkey` | TDE, Key Connector, Duo, passkey login and at-risk passwords against server mocks |
| `tools` | Send (crypto, create, edit, receive incl. files), Send links, duplicate check, password strength, domain/subdomain matching |
| `compat` | Passkeys, export/import, fingerprint and Send cross-checked with the official CLI |
| `e2e`, `e2e-autofill`, `e2e-fill` | Filters, search and filling (popup, inline menu, iframes, context menu, shortcuts, Basic auth) |
| `e2e-fill-save` | Save and update bar after a fill, related entries, "choose another entry", "Fill and save" for logins that do not match the page |
| `e2e-ui` | Languages, themes, layout, quick copy, menus, filters, color picker, sidebar, phishing warning, license info |
| `e2e-toolbox` | Tools tab (duplicates, password report, Send, receive), passkey filter and details, "Fill on" with real subdomains |
| `e2e-cleanup` | Duplicates across accounts, login outcome question, bulk cleanup, Cleanup tab, move to personal vault |
| `e2e-items`, `e2e-tools` | Attachments, archive, folders, item types, generator, export and import |
| `e2e-account`, `e2e-org`, `e2e-live`, `e2e-features` | Account, biometrics, policies, event logs, live sync, security keys, SSO |

`run-all.sh` does not include `e2e-fill-save` and `e2e-cleanup` yet; run them on their own after a server reset.
