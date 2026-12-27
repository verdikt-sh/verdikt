import { useSyncExternalStore } from "react";

type HistoryReach = { back: boolean; forward: boolean };

function isNavigation(value: unknown): value is Navigation {
  return value instanceof EventTarget && "canGoForward" in value;
}

function browserNavigation(): Navigation | null {
  const navigation: unknown = Reflect.get(window, "navigation");
  return isNavigation(navigation) ? navigation : null;
}

function onEntryChange(listener: () => void): () => void {
  const navigation = browserNavigation();
  navigation?.addEventListener("currententrychange", listener);
  return () => {
    navigation?.removeEventListener("currententrychange", listener);
  };
}

function canGoBack(): boolean {
  return browserNavigation()?.canGoBack ?? true;
}

function canGoForward(): boolean {
  return browserNavigation()?.canGoForward ?? true;
}

export function useHistoryReach(): HistoryReach {
  return {
    back: useSyncExternalStore(onEntryChange, canGoBack),
    forward: useSyncExternalStore(onEntryChange, canGoForward),
  };
}
