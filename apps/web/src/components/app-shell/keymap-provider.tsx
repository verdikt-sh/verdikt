import {
  type Keymap,
  keymapOf,
  type ShortcutOverrides,
} from "@repo/sdk/electron-bridge";
import { createContext, use } from "react";

import { hostPlatform } from "~/lib/host";

type KeymapProviderProps = {
  overrides: ShortcutOverrides;
  platform?: string | null;
  children: React.ReactNode;
};

const NO_OVERRIDES: ShortcutOverrides = {};

const KeymapContext = createContext<Keymap | null>(null);

export function KeymapProvider({
  overrides,
  platform = hostPlatform,
  children,
}: KeymapProviderProps) {
  return (
    <KeymapContext value={keymapOf(platform ?? "", overrides)}>
      {children}
    </KeymapContext>
  );
}

export function useKeymap(platform: string | null = hostPlatform): Keymap {
  const current = use(KeymapContext);
  return current?.platform === platform
    ? current
    : keymapOf(platform ?? "", NO_OVERRIDES);
}
