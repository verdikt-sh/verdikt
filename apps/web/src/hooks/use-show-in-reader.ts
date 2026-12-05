import { useNavigate } from "@tanstack/react-router";

import { useTabOpened } from "~/components/app-shell/tab-link";
import type { PanelTab } from "~/lib/panel-search";
import { withTab } from "~/lib/task-panels";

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
