import { useSyncExternalStore } from "react";

import { themeOfPage, watchPageTheme } from "~/lib/page-theme";

function lightTheme(): string {
  return "light";
}

export function usePageTheme(): string {
  return useSyncExternalStore(watchPageTheme, themeOfPage, lightTheme);
}
