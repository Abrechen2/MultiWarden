import { useEffect, useState } from "preact/hooks";
import {
  defaultTemplate, folderTemplates, renderName, setFolderTemplate, suggestedName, tokens, validTemplate,
} from "../../shared/folder-defaults";
import { t } from "../../shared/i18n";
import type { ItemView } from "../../shared/types";
import { useToast } from "../components";

type Props = {
  account: string;
  id: string;
  folder: string;
  item?: ItemView;
  onChange?: (template?: string) => void;
};

export function FolderTemplate({ account, id, folder, item, onChange }: Props) {
  const [saved, setSaved] = useState<string>();
  const [draft, setDraft] = useState(defaultTemplate);
  const [ready, setReady] = useState(false);
  const toast = useToast();
  function update(value?: string) {
    setSaved(value);
    setDraft(value ?? defaultTemplate);
    onChange?.(value);
    setReady(true);
  }
  useEffect(() => {
    let active = true;
    folderTemplates(account).then(values => {
      if (active) update(values[id]);
    }).catch(() => toast.show(t("Fehler"), "error"));
    return () => { active = false; };
  }, [account, id]);

  async function save(value?: string) {
    setReady(false);
    try {
      await setFolderTemplate(account, id, value);
      update(value);
      toast.show(t("Gespeichert"));
    } catch {
      setReady(true);
      toast.show(t("Fehler"), "error");
    }
  }

  const valid = validTemplate(draft);
  const preview = item ? suggestedName(item, folder, draft)
    : renderName(draft, folder, new URL("https://nas:8080"), "admin");
  return (
    <details class="small" style={{ margin: "6px 0 10px", whiteSpace: "normal", overflowWrap: "anywhere" }}>
      <summary style={{ cursor: "pointer" }} data-testid="folder-template">
        {t("Namensvorlage")} · {saved ?? t("Standard")}
      </summary>
      <input type="text" style={{ width: "100%", marginTop: 6 }} maxLength={160} value={draft}
        disabled={!ready} aria-label={t("Namensvorlage")} data-testid="template-input" autoComplete="off"
        onInput={e => setDraft(e.currentTarget.value)}
        onKeyDown={e => {
          if (e.key === "Enter") {
            e.preventDefault();
            if (ready && valid) save(draft.trim());
          }
        }} />
      <div class="row-gap" style={{ flexWrap: "wrap", margin: "6px 0" }}>
        {tokens.map(token => <button key={token} type="button" class="btn btn-ghost btn-sm"
          disabled={!ready || draft.length + token.length > 160}
          onClick={() => setDraft(draft + token)}>{token}</button>)}
      </div>
      <div class="hint">{t("{Kunde} ist der letzte Teil des Ordnernamens. {Dienst} enthält den Port.")}</div>
      {item?.organizationId && <div class="hint">{t("Bei geteilten Einträgen entfallen {Kunde} und {Ordner}.")}</div>}
      <div style={{ margin: "6px 0" }} data-testid="template-preview" aria-live="polite">
        {valid ? preview || t("Noch keine passenden Daten") : t("Verwende mindestens einen gültigen Platzhalter.")}
      </div>
      <div class="hint">{t("Die Vorlage wird lokal unverschlüsselt gespeichert. Keine vertraulichen Angaben eintragen.")}</div>
      <div class="row-gap" style={{ flexWrap: "wrap", marginTop: 6 }}>
        <button type="button" class="btn btn-primary btn-sm" disabled={!ready || !valid}
          onClick={() => save(draft.trim())} data-testid="template-save">{t("Speichern")}</button>
        <button type="button" class="btn btn-ghost btn-sm" disabled={!ready}
          onClick={() => save()} data-testid="template-reset">{t("Standard")}</button>
      </div>
    </details>
  );
}
