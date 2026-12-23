import { useEffect, useState } from "preact/hooks";
import { folderLengths, setFolderLength, validLength } from "../../shared/folder-defaults";
import { t } from "../../shared/i18n";
import { useToast } from "../components";

export function FolderLength({ account, id }: { account: string; id: string }) {
  const [length, setLength] = useState<number>();
  const [draft, setDraft] = useState("");
  const [ready, setReady] = useState(false);
  const toast = useToast();
  useEffect(() => {
    let active = true;
    function update(values: Record<string, number>) {
      if (!active) return;
      const n = values[id];
      setLength(validLength(n) ? n : undefined);
      setDraft(validLength(n) ? String(n) : "");
      setReady(true);
    }
    folderLengths(account).then(update).catch(() => toast.show(t("Fehler"), "error"));
    return () => { active = false; };
  }, [account, id]);

  async function save(n?: number) {
    setReady(false);
    try {
      await setFolderLength(account, id, n);
      setLength(n);
      setDraft(n ? String(n) : "");
      toast.show(t("Gespeichert"));
    } catch {
      toast.show(t("Fehler"), "error");
    } finally {
      setReady(true);
    }
  }

  return (
    <details class="small" style={{ margin: "6px 0 10px" }}>
      <summary style={{ cursor: "pointer" }} data-testid="folder-length">
        {t("Passwortlänge")} · {length ? t("{n} Zeichen", { n: length }) : t("Standard")}
      </summary>
      <div class="row-gap" style={{ marginTop: 6 }}>
        <input type="text" inputMode="numeric" maxLength={3} value={draft} disabled={!ready} style={{ width: 76 }}
          aria-label={t("Passwortlänge")} data-testid="folder-length-input"
          onKeyDown={e => {
            if (e.key !== "Enter") return;
            e.preventDefault();
            if (ready && validLength(Number(draft))) save(Number(draft));
          }}
          onInput={e => setDraft(e.currentTarget.value.replace(/[^0-9]/g, ""))} />
        <button type="button" class="btn btn-primary btn-sm" disabled={!ready || !validLength(Number(draft))}
          onClick={() => save(Number(draft))} data-testid="folder-length-save">{t("Speichern")}</button>
        <button type="button" class="btn btn-ghost btn-sm" disabled={!ready || !length}
          onClick={() => save()}>{t("Standard")}</button>
      </div>
      <div class="hint">{t("5–128 Zeichen für neue Passwörter auf diesem Gerät. Firmenrichtlinien haben Vorrang.")}</div>
    </details>
  );
}
