import { useTabOpened } from "~/components/app-shell/tab-link";
import { useReopenTab } from "~/features/reader/hooks/use-reopen-tab";
import { useShortcut } from "~/hooks/use-shortcut";

export function ReopenTabContainer() {
  const reopen = useReopenTab();
  const tabOpened = useTabOpened();
  useShortcut("reopen-tab", () => {
    if (reopen()) tabOpened();
  });
  return null;
}
