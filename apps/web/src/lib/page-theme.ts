import type { Preferences } from "@repo/sdk";
import { type QueryClient, QueryObserver } from "@tanstack/react-query";

import { preferencesQuery } from "~/lib/host-queries";

export function themeOfPage(): string {
  const { classList, dataset } = document.documentElement;
  return classList.contains("dark")
    ? (dataset.darkTheme ?? "dark")
    : (dataset.lightTheme ?? "light");
}

export function watchPageTheme(listener: () => void): () => void {
  const observer = new MutationObserver(listener);
  observer.observe(document.documentElement, {
    attributes: true,
    attributeFilter: ["class", "data-light-theme", "data-dark-theme"],
  });
  return () => {
    observer.disconnect();
  };
}

function chosenThemes({ lightTheme, darkTheme }: Preferences) {
  return { lightTheme, darkTheme };
}

export function followChosenThemes(queryClient: QueryClient): () => void {
  const chosen = new QueryObserver(queryClient, {
    ...preferencesQuery(),
    enabled: false,
    select: chosenThemes,
  });
  return chosen.subscribe(({ data }) => {
    if (data !== undefined) {
      Object.assign(document.documentElement.dataset, data);
    }
  });
}
