import { parseUrl } from "./uri";
import type { ItemView } from "./types";

// Keys use stable IDs so renaming a folder keeps its defaults.
export const folderKey = (account: string) => "folderLengths:" + account;

export function validLength(n: unknown): n is number {
  return typeof n === "number" && Number.isInteger(n) && n >= 5 && n <= 128;
}

export async function folderLengths(account: string): Promise<Record<string, number>> {
  const key = folderKey(account);
  return (await chrome.storage.local.get(key))[key] ?? {};
}

export async function setFolderLength(account: string, id: string, length?: number) {
  const lengths = await folderLengths(account);
  if (length === undefined) delete lengths[id];
  else if (validLength(length)) lengths[id] = length;
  else throw new RangeError("5–128");
  if (Object.keys(lengths).length) await chrome.storage.local.set({ [folderKey(account)]: lengths });
  else await chrome.storage.local.remove(folderKey(account));
}

export const templateKey = (account: string) => "folderTemplates:" + account;
export const defaultTemplate = "{Ordner} · {Dienst} · {Benutzer}";
export const tokens = ["{Ordner}", "{Kunde}", "{Dienst}", "{Host}", "{Port}", "{Benutzer}"];

export function validTemplate(value: string) {
  const rest = value.replace(/\{(?:Ordner|Kunde|Dienst|Host|Port|Benutzer)\}/g, "");
  return value.length <= 160 && rest !== value && !/[{}\r\n]/.test(rest);
}

export async function folderTemplates(account: string): Promise<Record<string, string>> {
  const key = templateKey(account);
  return (await chrome.storage.local.get(key))[key] ?? {};
}

export async function setFolderTemplate(account: string, id: string, value?: string) {
  const templates = await folderTemplates(account);
  if (value === undefined) delete templates[id];
  else if (validTemplate(value)) templates[id] = value.trim();
  else throw new RangeError("Invalid template");
  if (Object.keys(templates).length) await chrome.storage.local.set({ [templateKey(account)]: templates });
  else await chrome.storage.local.remove(templateKey(account));
}

export function renderName(template: string, folder: string, url: URL | undefined, user: string) {
  if (!validTemplate(template)) return "";
  const fields: Record<string, string> = {
    "{Ordner}": folder.trim(),
    "{Kunde}": folder.split("/").map(s => s.trim()).filter(Boolean).pop() ?? "",
    "{Dienst}": url?.host.replace(/^www\./, "") ?? "",
    "{Host}": url?.hostname ?? "",
    "{Port}": url?.port ?? "",
    "{Benutzer}": user.trim(),
  };
  // Only process separators in the template. Substituted values are never parsed as templates.
  let name = "", pos = 0, filled = false;
  for (const match of template.matchAll(/\{[^{}]+\}/g)) {
    const between = template.slice(pos, match.index);
    const value = fields[match[0]];
    if (value) {
      if (filled || pos === 0 || /[\p{L}\p{N}]/u.test(between)) name += between;
      name += value;
      filled = true;
    } else if (/[\p{L}\p{N}]/u.test(between)) name += between;
    pos = match.index! + match[0].length;
  }
  return filled ? (name + template.slice(pos)).trim() : "";
}

export function suggestedName(item: ItemView, folder = "", template = defaultTemplate): string {
  const url = item.login?.uris.map(u => parseUrl(u.uri)).find(u => u && /^https?:$/.test(u.protocol) && u.host);
  if (!url && template === defaultTemplate) return "";
  return renderName(template, item.organizationId ? "" : folder, url ?? undefined, item.login?.username ?? "");
}
