import {
  type Keymap,
  keymapOf,
  type ShortcutChanges,
} from "@repo/sdk/electron-bridge";
import { createContext, use } from "react";

import { hostPlatform } from "~/lib/host";

type KeymapProviderProps = {
  changes: ShortcutChanges;
  platform?: string | null;
  children: React.ReactNode;
};

const NO_CHANGES: ShortcutChanges = {};

const KeymapContext = createContext<Keymap | null>(null);

export function KeymapProvider({
  changes,
  platform = hostPlatform,
  children,
}: KeymapProviderProps) {
  return (
    <KeymapContext value={keymapOf(platform ?? "", changes)}>
      {children}
    </KeymapContext>
  );
}

export function useKeymap(platform: string | null = hostPlatform): Keymap {
  const current = use(KeymapContext);
  return current?.platform === platform
    ? current
    : keymapOf(platform ?? "", NO_CHANGES);
}
