import { useNavigate } from "@tanstack/react-router";

import { useTabOpened } from "~/components/app-shell/tab-link";
import { type PanelTab, withTab } from "~/lib/panel-search";

export function useShowInReader(): (tab: PanelTab) => void {
  const navigate = useNavigate();
  const opened = useTabOpened();
  return (tab) => {
    void navigate({
      to: ".",
      search: (previous) => withTab(previous, tab),
      replace: true,
      resetScroll: false,
    });
    opened();
  };
}
