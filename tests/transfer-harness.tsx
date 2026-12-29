import { render } from "preact";
import { AppCtx } from "../src/popup/app-state";
import { ToastHost } from "../src/popup/components";
import { ExportView } from "../src/popup/views/Transfer";

const account = { key: "a", status: "unlocked" };
const app = {
  accounts: [account],
  accountMap: new Map([[account.key, account]]),
  vault: { items: (window as any).items },
};
render(
  <AppCtx.Provider value={app as any}>
    <ToastHost>
      <ExportView />
    </ToastHost>
  </AppCtx.Provider>,
  document.body,
);
