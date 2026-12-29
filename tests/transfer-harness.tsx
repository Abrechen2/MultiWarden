import { render } from "preact";
import { AppCtx } from "../src/popup/app-state";
import { ToastHost } from "../src/popup/components";
import { call } from "../src/popup/rpc";
import { ExportView, ImportView } from "../src/popup/views/Transfer";

const account = { key: "a", status: "unlocked" };
const app = {
  accounts: [account],
  accountMap: new Map([[account.key, account]]),
  vault: { items: (window as any).items },
  reloadVault: () => call("getVault"),
  back: () => (document.body.dataset.back = "true"),
};
render(
  <AppCtx.Provider value={app as any}>
    <ToastHost>{app.vault.items ? <ExportView /> : <ImportView />}</ToastHost>
  </AppCtx.Provider>,
  document.body,
);
