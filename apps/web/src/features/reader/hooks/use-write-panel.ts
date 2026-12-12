import { useNavigate } from "@tanstack/react-router";

import type { PanelSearch } from "~/lib/panel-search";

export function useWritePanel(): (
  move: (search: PanelSearch) => PanelSearch,
) => void {
  const navigate = useNavigate();
  return (move) => {
    void navigate({
      to: ".",
      search: (previous) => ({ ...previous, ...move(previous) }),
      replace: true,
      resetScroll: false,
    });
  };
}
