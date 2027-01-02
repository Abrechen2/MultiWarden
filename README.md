<p align="center">
  <img src="static/icons/icon-128.png" width="88" alt="MultiWarden logo">
</p>

<h1 align="center">MultiWarden</h1>

<p align="center">
  <b>One vault for all your Bitwarden accounts.</b><br>
  A browser extension that stays signed in to several Bitwarden and Vaultwarden accounts at once.
</p>

<p align="center">
  <img src="docs/screenshots/vault.png" width="300" alt="One vault with items from several accounts, each marked with an account badge">
</p>

> [!NOTE]
> MultiWarden is an unofficial project and is not affiliated with Bitwarden Inc. It only talks to the public client API and uses Bitwarden's documented encryption format.

## Features

- **One combined vault** for any number of accounts on Bitwarden Cloud (US/EU), self-hosted Bitwarden and Vaultwarden, with a colored badge per account and an account filter.
- **Autofill, inline menu and passkeys across all accounts**, with port-aware matching for self-hosted services.
- **Copy items to another account** and a **cleanup assistant** that finds duplicates across all accounts.
- **Login options of the official client**: master password, device approval, passkey, SSO with trusted devices and Key Connector, two-step login including Duo and security keys.
- **Security-audited, no telemetry**: the master password never leaves the browser.

On top of that come most features of the official Bitwarden extension, including Send.

<details>
<summary><b>All features</b></summary>

### Accounts and login

- **Multiple accounts side by side**, including several accounts on the same server.
- **Master password** (PBKDF2 and Argon2id), new-device verification by email code on Bitwarden Cloud.
- **Log in with device** (approval on another device, with fingerprint phrase) and **sign in with passkey** (with PRF the vault is unlocked right away).
- **SSO** (also Vaultwarden with OpenID Connect) including **trusted devices (TDE)** and **Key Connector**.
- **Two-step login**: authenticator app, email, YubiKey OTP, Duo (Universal Prompt) and security key/FIDO2; "Remember on this device" for all methods.
- Create an account, request the master password hint, **custom server URLs** for individual services.

### Unlock, lock and security

- **Shared unlock**: one password unlocks every account that uses this master password.
- **PIN** for all accounts (optionally only until the browser restarts, disabled after several failed attempts).
- **Biometrics** with Windows Hello, Touch ID or a security key via WebAuthn with the PRF extension (instead of the Bitwarden desktop app).
- **Vault timeout** from "immediately" to "never", action lock or log out, lock when the system locks.
- **Change master password**, approve login requests from other devices, manage devices, show the fingerprint phrase.

### Vault and items

- Search across all accounts (also by folder, collection and account name); filters for account, vault, collection, folder and type (including "Login with passkey"); favorites and autofill suggestions for the current page.
- **Item types**: login (TOTP with countdown and QR code scan from the page), card, identity, secure note, SSH key, as well as bank account, driver's license and passport.
- Create (with target account), edit, clone, delete, restore, archive, assign to an organization and collections; manage folders.
- **Copy to another account** (including passkeys and attachments) and **move an organization item to your personal vault**.
- Per folder: a **naming template** for new items (placeholders for folder, customer, service, host, port and user) and a **password length** for generated passwords.
- **Attachments**: upload and download (encrypted and decrypted in the browser).
- **Quick copy** of username, password and TOTP right in the list; the same actions are always at the top of the ⋮ menu of every login.
- Check passwords against data breaches (Have I Been Pwned, k-anonymity).
- **Live sync**: changes from other devices arrive immediately (Vaultwarden too).

### Autofill and passkeys

- Logins, cards and identities from all accounts via the popup, the **inline menu** in the field, the context menu or keyboard shortcuts (**Ctrl+Shift+L**, press again for the next match).
- **Port-aware matching** on IP addresses, `localhost` and single-label hosts: `192.0.2.10:8080` and `192.0.2.10:9000` are different services. Matches are ranked from exact URL down to base domain; on such pages the popup shows only the matching logins first.
- **Restrict filling to a domain or subdomain**: per item ("Fill on": whole domain incl. subdomains, only exactly the saved subdomain, or individually per website) and as the default for all items. This is stored as a URI match detection in Bitwarden's format, so the official apps respect it too.
- Fill on page load, HTTP authentication dialogs (Basic/Digest), blocked domains, `data-bwignore` and `data-bwautofill`.
- **"Save login?"** and **"Update password?"** with a choice of account and folder, also for multi-step logins. When the address changed (another port, a new host name), the existing entry is suggested or can be searched for, and the new address is added to it; notes, TOTP and attachments stay untouched.
- Protection against filling the wrong place: foreign origins (e.g. embedded frames of other websites) are never filled, https logins on http pages and non-matching items only after confirmation; "Master password re-prompt" is respected.
- Optional **phishing warning** using Bitwarden's phishing list (checked locally on the device).
- Use **passkeys** from all unlocked accounts and save new ones to an account of your choice; same format as the official client. Inside an item you can show the details of each passkey (website, user, credential ID, creation date …) – the private key stays hidden.

### Generator, import, export and organizations

- Password, passphrase (EFF word list) and username, including forwarded email aliases (addy.io, DuckDuckGo, Fastmail, Firefox Relay, Forward Email, SimpleLogin); encrypted generator history.
- **Export** as JSON, CSV, encrypted JSON and ZIP with attachments (a file that misses anything, such as cards in CSV or an undecryptable passkey, says so on screen); **import** from Bitwarden (encrypted too), KeePass 2 and CSV exports of other password managers.
- Organization **policies** are enforced like in the official client; **event logs** and **at-risk passwords** (Access Intelligence) are supported.

### Tools

A tab of its own in the bottom bar:
- **Duplicate check** in one or all unlocked accounts: duplicate logins (same website and username, optionally also the same password; ports count), cards, identities, notes and SSH keys. Each group shows what is the same and what differs, marks the item that is probably current and moves the rest to the trash with the **Clean up** button only when the evidence is clear; entries with notes, TOTP, attachments or passkeys are only removed one by one. Organization items shared into several accounts count once.
- **Clean up** tab: logins not used on this device for a long time, IP addresses without a port, logins without a valid website, unencrypted http sites, the same password in several accounts. After a login with conflicting duplicates MultiWarden can ask once whether the login worked (no passwords are stored for this).
- **Send**: share text and files (up to 500 MB) end-to-end encrypted via a link – with deletion date, maximum access count, password, private notes, hidden email address and the option to disable it; edit, remove the password and delete. Compatible with Bitwarden and Vaultwarden (cross-checked with the official CLI); the "Remove Send" and "Send options" policies are respected.
- **Receive Send**: open Send links (including ones protected by a password or email verification) right in the extension – show and copy text, download files; decryption happens on the device. If the current tab is a Send link, it is picked up automatically.
- **Password report**: weak and reused passwords, logins on unencrypted http sites, passwords found in data breaches (Have I Been Pwned, on demand) and websites that support authenticator apps but have no TOTP key saved (list from 2fa.directory, on demand).

### Appearance

- Languages: German, English, French and Spanish (system language by default).
- Themes MultiWarden, Mint, Tuvia, Red, Gray and custom colors (built-in color picker or hex code), each in light, dark or following the system.
- Compact mode, several popup widths, settings on one page or in sub-pages, sidebar in Firefox and Opera.

**Not supported:** pairing with the Bitwarden desktop app, Sends of vault items (a new Bitwarden feature), and passkeys in iframes or with algorithms other than ES256 (those requests are still handled by the browser).

</details>

## Install

**Firefox:** download `MultiWarden-<version>.xpi` from the [latest release](https://github.com/Abrechen2/MultiWarden/releases/latest) and drag it into Firefox (or about:addons → gear → "Install Add-on From File"). The add-on is signed by Mozilla and updates itself.

**Chrome, Edge, Opera:** not in the stores. Build it yourself (`npm install && npm run build`, see [Development](docs/development.md)) and load `dist/chrome` (Opera: `dist/opera`) as an unpacked extension.

## Privacy and security

- The master password never leaves the browser; only the derived login hash is sent to the server.
- Only encrypted vault data and tokens are stored locally (`chrome.storage.local`). Decrypted keys live only in volatile session storage – except with the vault timeout "Never", as in the official client.
- Websites and content scripts have no access to this storage. The inline menu runs in an isolated iframe and needs a one-time token bound to the tab, frame and URL.
- PIN and biometrics protect the user key with a key of their own (PIN: Argon2id, biometrics: the authenticator's PRF output).
- External requests only go to your accounts' servers, to your account's icon service for website icons (can be turned off), to Have I Been Pwned (only when checking, with k-anonymity), to Bitwarden's phishing list (only if enabled), to the alias services you use in the generator, to 2fa.directory (only when loading the list in the password report; nothing about your items is sent) and, when receiving a Send, to the server from the link. Firefox itself checks this repository's `updates.json` for new versions.

Details: [privacy notes](https://www.abrechen2.de/en/multiwarden/privacy/).

## Origin

MultiWarden was started by [LordMalto](https://github.com/LordMalto/MultiWarden), whose repository has not changed since October 2026. This repository continues it independently: a security audit with fixes (stricter decryption, Argon2id limits, inline-menu clickjacking protection, visibility checks before filling, stricter domain matching), plus new features such as copying and moving items between accounts, the cleanup assistant and port-aware matching for self-hosted services. Like the original it is licensed under the GPL-3.0.

## Links

- Website: [abrechen2.de](https://www.abrechen2.de/en/)
- Privacy: [MultiWarden privacy notes](https://www.abrechen2.de/en/multiwarden/privacy/)
- Development and tests: [docs/development.md](docs/development.md)

## License

MultiWarden is free software under the **GNU General Public License v3.0 or later** ([`LICENSE`](LICENSE)).

<details>
<summary><b>Open source components</b></summary>

Included in the extension:

| Component | License | Used for |
| --- | --- | --- |
| [Preact](https://github.com/preactjs/preact) | MIT | User interface |
| [noble-ciphers](https://github.com/paulmillr/noble-ciphers) | MIT | AES, XChaCha20-Poly1305 |
| [hash-wasm](https://github.com/Daninet/hash-wasm) | MIT | Argon2id (Argon2 part based on [Go x/crypto](https://github.com/golang/crypto), BSD-3-Clause; BLAKE2b reference code under CC0) |
| [tldts](https://github.com/remusao/tldts) | MIT | Domain detection |
| [Public Suffix List](https://github.com/publicsuffix/list) | MPL-2.0 | Domain suffixes (bundled in tldts) |
| [jsQR](https://github.com/cozmo/jsQR) | Apache-2.0 | QR code scan |
| [fflate](https://github.com/101arrowz/fflate) | MIT | ZIP export |
| [Lucide](https://github.com/lucide-icons/lucide) | ISC (some icons from Feather, MIT) | Icons |
| [EFF Long Wordlist](https://www.eff.org/dice) | CC BY 3.0 US | Passphrases, fingerprint phrase (unmodified) |

The list lives in [`src/shared/third-party.json`](src/shared/third-party.json) and is shown in the settings under "About". During the build, [`scripts/notices.mjs`](scripts/notices.mjs) generates `THIRD-PARTY-NOTICES.txt` from it with the full license texts (from `node_modules` or [`licenses/`](licenses)) and puts it into every package together with `LICENSE.txt`.

Other sources:

- **[Bitwarden Clients](https://github.com/bitwarden/clients)** (GPL-3.0) served as the reference for protocol, data formats and behavior. MultiWarden is written independently; only interface details such as field names and enum values were taken over.
- **[Bitwarden SDK](https://github.com/bitwarden/sdk-internal)** (`GPL-3.0-only OR Bitwarden SDK License`): the test vectors in `tests/crypto.test.ts` and `tests/tools.test.ts` come from it and are used under the GPL-3.0. They are not part of the extension.
- **[Vaultwarden](https://github.com/dani-garcia/vaultwarden)** (AGPL-3.0) and the **Bitwarden CLI** (GPL-3.0) are only used as external programs for the tests.
- Development tools (esbuild, TypeScript, Playwright, Prettier, qrcode) are not part of the extension.

</details>

Bitwarden is a trademark of Bitwarden Inc. MultiWarden is an independent project and is neither endorsed nor reviewed by Bitwarden Inc.

---

<p align="center">
  A project by<br>
  <a href="https://www.abrechen2.de/en/">
    <picture>
      <source media="(prefers-color-scheme: dark)" srcset="static/brand/abrechen2-wordmark-dark.svg">
      <img src="static/brand/abrechen2-wordmark-light.svg" width="160" alt="<abrechen2 />">
    </picture>
  </a><br>
  <sub><code>// Self-built. Self-hosted.</code></sub>
</p>
