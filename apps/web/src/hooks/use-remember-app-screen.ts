import { useMatches } from "@tanstack/react-router";
import { useEffect } from "react";

import { rememberAppScreen } from "~/lib/app-screen";

export function useRememberAppScreen(): void {
  const screen = useMatches({
    structuralSharing: false,
    select: (matches) => {
      const shown = matches.at(-1);
      return shown === undefined
        ? null
        : { to: shown.pathname, search: shown.search };
    },
  });

  useEffect(() => {
    if (screen !== null) {
      rememberAppScreen(screen);
    }
  }, [screen]);
}
