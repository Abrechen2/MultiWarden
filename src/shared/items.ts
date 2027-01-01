import { CipherType, ItemView, UriMatch } from "./types";

/** Skeleton of a new login item (used by the save-login prompt and for new passkeys). */
export function newLoginItem(
  accountKey: string,
  p: { name: string; username?: string; password?: string; uri?: string; folderId?: string | null },
): ItemView {
  return {
    id: "",
    accountKey,
    organizationId: null,
    folderId: p.folderId ?? null,
    collectionIds: [],
    type: CipherType.Login,
    name: p.name,
    notes: "",
    favorite: false,
    reprompt: 0,
    edit: true,
    viewPassword: true,
    login: {
      username: p.username ?? "",
      password: p.password ?? "",
      totp: "",
      uris: p.uri ? [{ uri: p.uri, match: null }] : [],
      passkeys: 0,
    },
    fields: [],
    passwordHistory: [],
    attachments: [],
  };
}

/** "Ausfüllen und speichern": a copy of the login with the page's origin as an additional website (once). */
export function withSiteUri(item: ItemView, pageUrl: string, match: UriMatch | null = null): ItemView {
  const origin = new URL(pageUrl).origin;
  const uris = item.login?.uris ?? [];
  if (!item.login || uris.some((u) => u.uri.replace(/\/+$/, "") === origin)) return item;
  return { ...item, login: { ...item.login, uris: [...uris, { uri: origin, match }] } };
}

/** Parts of an item that only it may hold and that must never be lost by accident (2FA backup codes in notes …). */
export type ValuablePart = "notes" | "totp" | "attachments" | "passkeys";

export function valuableParts(item: ItemView): ValuablePart[] {
  const out: ValuablePart[] = [];
  if ((item.notes ?? "").trim()) out.push("notes");
  if ((item.login?.totp ?? "").trim()) out.push("totp");
  if (item.attachments?.length) out.push("attachments");
  if ((item.login?.passkeys ?? 0) > 0 || (item.login?.fido2?.length ?? 0) > 0) out.push("passkeys");
  return out;
}

/** Whether an item may be copied into the personal vault of `targetKey`: another account always, the own account only for organization items. */
export function canCopyInto(item: Pick<ItemView, "accountKey" | "organizationId">, targetKey: string): boolean {
  return targetKey !== item.accountKey || !!item.organizationId;
}
