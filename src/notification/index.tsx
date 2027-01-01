// "Login speichern?" bar (also "Hat die Anmeldung geklappt?"), rendered in an extension-origin iframe at the top right of the page.
import { render } from "preact";
import { useEffect, useRef, useState } from "preact/hooks";
import type { NotificationData, NotificationTarget } from "../shared/messages";
import { Icon, Logo } from "../popup/icons";
import "./notification.css";

import { initLanguage, t } from "../shared/i18n";
import { initAppearance } from "../shared/appearance";
import { ArmState, isArmed } from "../inline-menu/arming";
const token = decodeURIComponent(location.hash.slice(1));

// Buttons that write ignore clicks right after the bar appeared or changed, while the browser reports it as
// covered, and clicks a script made up: a page must not slide the bar under a click aimed at its own content.
const arm: ArmState = { shownAt: performance.now(), occluded: false };
const rearm = () => {
  arm.shownAt = performance.now();
};
const armed = (ev: Event) => ev.isTrusted && isArmed(arm, performance.now());
document.addEventListener("visibilitychange", () => {
  if (document.visibilityState === "visible") rearm();
});

async function rpc(name: string, args: any) {
  const r = await chrome.runtime.sendMessage({ rpc: name, args });
  if (!r?.ok) throw new Error(r?.error ?? t("Fehler"));
  return r.data;
}

function post(msg: any) {
  window.parent.postMessage({ mwNotify: token, ...msg }, "*");
}

const keyOf = (x: { accountKey: string; itemId: string }) => x.accountKey + "::" + x.itemId;
const EXTRA_LABEL: Record<NotificationTarget["extras"][number], () => string> = {
  notes: () => t("Notizen"),
  totp: () => t("TOTP"),
  attachments: () => t("Anhänge"),
  passkeys: () => t("Passkey"),
};

/** one choosable entry: name, account, username and what it holds (stays untouched) */
function TargetRow(p: { tx: NotificationTarget; checked: boolean; onPick: () => void }) {
  const { tx } = p;
  return (
    <label class={"target-row" + (p.checked ? " on" : "")} data-testid="notify-target">
      <input type="radio" name="target" checked={p.checked} onChange={p.onPick} />
      <span class="dot" style={{ background: tx.accountColor }} />
      <span class="grow tx">
        <b>{tx.name}</b>
        <small class="muted">
          {tx.accountLabel}
          {tx.username ? " · " + tx.username : ""}
        </small>
        {tx.extras.length > 0 && (
          <small class="extras" title={t("Bleibt unverändert")}>
            {tx.extras.map((e) => (
              <span class="chip" key={e}>
                {EXTRA_LABEL[e]()}
              </span>
            ))}
          </small>
        )}
      </span>
    </label>
  );
}

function Bar() {
  const [d, setD] = useState<NotificationData | null>(null);
  const [account, setAccount] = useState("");
  const [folder, setFolder] = useState("");
  const [target, setTarget] = useState("");
  /** the user switched to "save as a new entry" or to "choose another entry…" */
  const [mode, setMode] = useState<"auto" | "save" | "pick">("auto");
  const [query, setQuery] = useState("");
  const [found, setFound] = useState<NotificationTarget[]>([]);
  const [picked, setPicked] = useState<NotificationTarget | null>(null);
  const [addUri, setAddUri] = useState(true);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const root = useRef<HTMLDivElement>(null);
  /** while saving / after success, vault broadcasts must not replace the bar's content */
  const acting = useRef(false);

  const load = async () => {
    if (acting.current) return;
    try {
      const data: NotificationData = await rpc("notifyData", { token });
      if (acting.current) return;
      setD(data);
      setAccount((a) => (a && data.accounts.some((x) => x.key === a) ? a : (data.defaultAccount ?? data.accounts[0]?.key ?? "")));
      // never "all" by default: the best entry is preselected, the user sees which one
      setTarget((cur) =>
        cur && (cur === "all" || data.targets.some((x) => keyOf(x) === cur)) ? cur : data.targets[0] ? keyOf(data.targets[0]) : "",
      );
      setQuery((q) => q || data.searchHint || "");
      if (data.kind === "none") post({ close: true });
    } catch {
      post({ close: true });
    }
  };

  useEffect(() => {
    load();
    const l = (msg: any) => {
      if (msg?.event === "stateChanged" || msg?.event === "vaultChanged") load();
    };
    chrome.runtime.onMessage.addListener(l);
    return () => chrome.runtime.onMessage.removeListener(l);
  }, []);

  useEffect(() => {
    if (!root.current) return;
    const ro = new ResizeObserver(() => post({ height: Math.ceil(root.current!.getBoundingClientRect().height) + 2 }));
    ro.observe(root.current);
    return () => ro.disconnect();
  }, [root.current]);

  useEffect(() => setFolder(""), [account]);

  // what a click would write changed: wait again before it counts
  useEffect(rearm, [d, mode, target, picked, addUri, account, folder, found]);

  // IntersectionObserver v2 (Chromium): the bar covered by other content or made transparent
  useEffect(() => {
    if (!root.current) return;
    let io: IntersectionObserver | undefined;
    try {
      io = new IntersectionObserver(
        (entries) => {
          for (const e of entries) {
            const visible = (e as any).isVisible;
            if (typeof visible !== "boolean") return; // no v2 support (Firefox)
            if (visible && arm.occluded) rearm();
            arm.occluded = !visible;
          }
        },
        { trackVisibility: true, delay: 100, threshold: [0, 1] } as IntersectionObserverInit,
      );
      io.observe(root.current);
    } catch {
      /* not supported */
    }
    return () => io?.disconnect();
  }, [root.current]);

  // a new search result list: a choice that is no longer listed is dropped, nothing hidden gets the password
  useEffect(() => {
    if (picked && !found.some((x) => keyOf(x) === keyOf(picked))) setPicked(null);
  }, [found]);

  useEffect(() => {
    if (mode !== "pick") return;
    const q = query.trim();
    if (!q) return setFound([]);
    setFound([]);
    const timer = setTimeout(() => {
      rpc("notifySearch", { token, query: q })
        .then((r: { targets: NotificationTarget[] }) => setFound(r.targets))
        .catch(() => setFound([]));
    }, 200);
    return () => clearTimeout(timer);
  }, [mode, query]);

  if (!d) return <div ref={root} />;

  const close = async () => {
    await rpc("notifyClose", { token }).catch(() => {});
    post({ close: true });
  };
  const finish = (msg: string) => {
    setDone(msg);
    setTimeout(() => post({ close: true }), 1600);
  };
  const act = async (ev: Event, fn: () => Promise<any>, msg: string) => {
    if (!armed(ev)) return;
    setBusy(true);
    setErr(null);
    acting.current = true;
    try {
      const r = await fn();
      if (r && r.ok === false) {
        acting.current = false;
        setErr(r.error ?? t("Fehlgeschlagen"));
      } else finish(msg);
    } catch (e: any) {
      acting.current = false;
      setErr(e.message);
    } finally {
      setBusy(false);
    }
  };

  const folders = d.folders.filter((f) => f.accountKey === account);
  const title = d.locked
    ? t("Login speichern?")
    : mode === "pick"
      ? t("Welcher Eintrag bekommt das neue Passwort?")
      : mode === "save"
        ? t("Login speichern?")
        : d.kind === "update" && d.related && d.targets.find((x) => keyOf(x) === target)?.samePassword
          ? t("Adresse zu bestehendem Eintrag hinzufügen?")
          : d.kind === "update" && d.related
            ? t("Passwort in bestehendem Eintrag ändern?")
          : d.kind === "update"
            ? t("Passwort aktualisieren?")
      : d.kind === "confirmLogin"
        ? t("Hat die Anmeldung mit „{name}“ geklappt?", { name: d.confirmItem?.name ?? d.host })
        : t("Login speichern?");
  const answer = (ev: Event, a: "yes" | "no" | "never", msg: string) => act(ev, () => rpc("notifyOutcome", { token, answer: a }), msg);

  const updateUri = (show: boolean) =>
    show && (
      <label class="check">
        <input type="checkbox" checked={addUri} onChange={(e) => setAddUri((e.target as HTMLInputElement).checked)} data-testid="notify-add-uri" />
        {t("Adresse {host} zum Eintrag hinzufügen", { host: d.host })}
      </label>
    );

  /** the proposed entries; the best one is preselected */
  const updateView = () => {
    const chosen = d.targets.find((x) => keyOf(x) === target);
    const needsUri = target === "all" ? d.targets.some((x) => x.canAddUri) : !!chosen?.canAddUri;
    const onlyUri = target !== "all" && !!chosen?.samePassword;
    const chosenTargets = (target === "all" ? d.targets : d.targets.filter((x) => keyOf(x) === target)).map((tx) => ({
      accountKey: tx.accountKey,
      itemId: tx.itemId,
    }));
    return (
      <>
        <div class="targets">
          {d.targets.map((tx) => (
            <TargetRow key={keyOf(tx)} tx={tx} checked={target === keyOf(tx)} onPick={() => setTarget(keyOf(tx))} />
          ))}
          {d.targets.length > 1 && !d.related && (
            <label class={"target-row" + (target === "all" ? " on" : "")}>
              <input type="radio" name="target" checked={target === "all"} onChange={() => setTarget("all")} />
              <span class="grow">
                {t("Alle")} {d.targets.length} {t("Einträge")}
              </span>
            </label>
          )}
        </div>
        {updateUri(needsUri)}
        <div class="links">
          <button class="link" onClick={() => setMode("pick")} data-testid="notify-pick">
            {t("Anderen Eintrag wählen…")}
          </button>
          {d.canSave && (
            <button class="link" onClick={() => setMode("save")} data-testid="notify-save-new">
              {t("Als neuen Eintrag speichern")}
            </button>
          )}
        </div>
        <div class="row">
          <button class="btn ghost" onClick={close}>
            {t("Nicht jetzt")}
          </button>
          <span class="grow" />
          <button
            class="btn primary"
            disabled={busy || !chosenTargets.length || (onlyUri && !(needsUri && addUri))}
            data-testid="notify-update"
            onClick={(ev) =>
              act(
                ev,
                () => rpc("notifyUpdate", { token, targets: chosenTargets, addUri: needsUri && addUri, onlyUri }),
                onlyUri ? t("Adresse hinzugefügt") : t("Passwort aktualisiert"),
              )
            }
          >
            {onlyUri ? t("Adresse hinzufügen") : t("Passwort ändern")}
          </button>
        </div>
      </>
    );
  };

  /** "choose another entry…": search over all unlocked accounts, pre-filled with the username */
  const pickView = () => (
    <>
      <input
        class="search"
        type="search"
        value={query}
        autoFocus
        placeholder={t("Name, Benutzer, Adresse oder Ordner")}
        aria-label={t("Eintrag suchen")}
        data-testid="notify-search"
        onInput={(e) => setQuery((e.target as HTMLInputElement).value)}
      />
      <div class="targets">
        {found.map((tx) => (
          <TargetRow key={keyOf(tx)} tx={tx} checked={!!picked && keyOf(picked) === keyOf(tx)} onPick={() => setPicked(tx)} />
        ))}
        {query.trim() && !found.length && <div class="muted small">{t("Kein Eintrag gefunden")}</div>}
      </div>
      {updateUri(!!picked?.canAddUri)}
      <div class="row">
        <button class="btn ghost" onClick={() => setMode("auto")}>
          {t("Zurück")}
        </button>
        <span class="grow" />
        <button
          class="btn primary"
          disabled={busy || !picked || (picked.samePassword && !(picked.canAddUri && addUri))}
          data-testid="notify-update"
          onClick={(ev) =>
            picked &&
            act(
              ev,
              () =>
                rpc("notifyUpdate", {
                  token,
                  targets: [{ accountKey: picked.accountKey, itemId: picked.itemId }],
                  addUri: addUri && picked.canAddUri,
                  onlyUri: picked.samePassword,
                }),
              picked.samePassword ? t("Adresse hinzugefügt") : t("Passwort aktualisiert"),
            )
          }
        >
          {picked?.samePassword ? t("Adresse hinzufügen") : t("Passwort ändern")}
        </button>
      </div>
    </>
  );

  return (
    <div ref={root} class="bar" role="dialog" aria-label={title}>
      <div class="head">
        <Logo size={22} />
        <div class="t">
          {/* related entries: always one line, so the bar's height cannot tell the page whether the password is reused */}
          <b class={!done && d.kind === "update" && d.related && mode === "auto" ? "one" : undefined}>{done ?? title}</b>
          {!done && (
            <small>
              {d.host}
              {d.username ? " · " + d.username : ""}
            </small>
          )}
        </div>
        <button class="x" onClick={close} aria-label={t("Schließen")} title={t("Schließen")}>
          <Icon name="x" size={16} />
        </button>
      </div>
      {!done && (
        <>
          {d.locked ? (
            <div class="row">
              <span class="grow muted">{t("Entsperre MultiWarden, um den Login zu speichern.")}</span>
              <button class="btn primary" onClick={() => rpc("openPopup", {})} data-testid="notify-unlock">
                <Icon name="unlock" size={14} />
                {t("Entsperren")}
              </button>
            </div>
          ) : d.kind === "confirmLogin" ? (
            <>
              {d.confirmItem && (
                <div class="muted small target">
                  <span class="dot" style={{ background: d.confirmItem.accountColor }} />
                  {d.confirmItem.name} · {d.confirmItem.accountLabel}
                </div>
              )}
              <div class="row">
                <button
                  class="btn ghost"
                  disabled={busy}
                  onClick={(ev) => answer(ev, "never", t("Für diese Website wird nicht mehr gefragt"))}
                  data-testid="notify-outcome-never"
                >
                  {t("Nicht mehr fragen")}
                </button>
                <span class="grow" />
                <button class="btn ghost" disabled={busy} onClick={(ev) => answer(ev, "no", t("Gespeichert"))} data-testid="notify-outcome-no">
                  {t("Nein")}
                </button>
                <button class="btn primary" disabled={busy} onClick={(ev) => answer(ev, "yes", t("Gespeichert"))} data-testid="notify-outcome-yes">
                  {t("Ja")}
                </button>
              </div>
            </>
          ) : mode === "pick" ? (
            pickView()
          ) : d.kind === "update" && mode === "auto" ? (
            updateView()
          ) : (
            <>
              <div class="selects">
                {d.accounts.length > 1 && (
                  <select
                    value={account}
                    onChange={(e) => setAccount((e.target as HTMLSelectElement).value)}
                    aria-label={t("Konto")}
                    data-testid="notify-account"
                  >
                    {d.accounts.map((a) => (
                      <option value={a.key} key={a.key} title={a.serverLabel}>
                        {d.accounts.filter((x) => x.label === a.label).length > 1 ? `${a.label} · ${a.serverLabel}` : a.label}
                      </option>
                    ))}
                  </select>
                )}
                {folders.length > 0 && (
                  <select value={folder} onChange={(e) => setFolder((e.target as HTMLSelectElement).value)} aria-label={t("Ordner")}>
                    <option value="">{t("Kein Ordner")}</option>
                    {folders.map((f) => (
                      <option value={f.id} key={f.id}>
                        {f.name}
                      </option>
                    ))}
                  </select>
                )}
              </div>
              <div class="links">
                <button class="link" onClick={() => setMode("pick")} data-testid="notify-pick">
                  {t("Stattdessen bestehenden Eintrag ändern…")}
                </button>
              </div>
              <div class="row">
                {mode === "save" ? (
                  <button class="btn ghost" onClick={() => setMode("auto")}>
                    {t("Zurück")}
                  </button>
                ) : (
                  <button
                    class="btn ghost"
                    disabled={busy}
                    onClick={(ev) => act(ev, () => rpc("notifyNever", { token }), t("Für diese Website wird nicht mehr gefragt"))}
                    data-testid="notify-never"
                  >
                    {t("Nie für diese Website")}
                  </button>
                )}
                <span class="grow" />
                <button
                  class="btn primary"
                  disabled={busy || !account}
                  data-testid="notify-save"
                  onClick={(ev) =>
                    act(ev, () => rpc("notifySave", { token, accountKey: account, folderId: folder || undefined }), t("Login gespeichert"))
                  }
                >
                  {mode === "save" ? t("Neu speichern") : t("Speichern")}
                </button>
              </div>
            </>
          )}
          {err && <div class="err">{err}</div>}
        </>
      )}
    </div>
  );
}

Promise.all([initLanguage(() => rerender()), initAppearance({ surfaceAsBg: true })]).finally(() => rerender());
function rerender() {
  render(<Bar />, document.getElementById("root")!);
}
