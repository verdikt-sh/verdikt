import type { ITheme } from "@xterm/xterm";

import {
  TERMINAL_SURFACES,
  type TerminalSurface,
} from "~/features/terminal/lib/terminal-surface";
import { type ColourReader, readColour, toHex } from "~/lib/token-colour";

export type FindColours = {
  match: string;
  current: string;
};

type TokenSource = { getPropertyValue(name: string): string };

type XtermThemeOptions = {
  read?: ColourReader;
  surface?: TerminalSurface;
};

const ANSI_TOKENS: readonly (readonly [keyof ITheme, string])[] = [
  ["black", "--ansi-black"],
  ["red", "--ansi-red"],
  ["green", "--ansi-green"],
  ["yellow", "--ansi-yellow"],
  ["blue", "--ansi-blue"],
  ["magenta", "--ansi-magenta"],
  ["cyan", "--ansi-cyan"],
  ["white", "--ansi-white"],
  ["brightBlack", "--ansi-bright-black"],
  ["brightRed", "--ansi-bright-red"],
  ["brightGreen", "--ansi-bright-green"],
  ["brightYellow", "--ansi-bright-yellow"],
  ["brightBlue", "--ansi-bright-blue"],
  ["brightMagenta", "--ansi-bright-magenta"],
  ["brightCyan", "--ansi-bright-cyan"],
  ["brightWhite", "--ansi-bright-white"],
];

function themeTokens(
  surface: TerminalSurface,
): readonly (readonly [keyof ITheme, string])[] {
  const ground = TERMINAL_SURFACES[surface].token;
  return [
    ["background", ground],
    ["foreground", "--code-foreground"],
    ["cursor", "--code-foreground"],
    ["cursorAccent", ground],
    ["selectionBackground", "--ring"],
    ...ANSI_TOKENS,
  ];
}

export function xtermTheme(
  tokens: TokenSource = getComputedStyle(document.documentElement),
  { read = readColour, surface = "code" }: XtermThemeOptions = {},
): ITheme {
  const theme: ITheme = {};
  for (const [slot, token] of themeTokens(surface)) {
    const value = tokens.getPropertyValue(token).trim();
    const rgba = value === "" ? undefined : read(value);
    if (rgba !== undefined) {
      Reflect.set(theme, slot, toHex(rgba));
    }
  }
  return theme;
}

export function findColours(
  tokens: TokenSource = getComputedStyle(document.documentElement),
  read: ColourReader = readColour,
): FindColours | undefined {
  const value = tokens.getPropertyValue("--brand").trim();
  const rgba = value === "" ? undefined : read(value);
  if (rgba === undefined) return undefined;
  const brand = toHex([rgba[0], rgba[1], rgba[2], 1]).slice(0, 7);
  return { match: brand, current: brand };
}
