import { existsSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { pathToFileURL } from "node:url";

import { converter, formatHex, interpolate, parse } from "culori";

import {
  contrastOf,
  type Mode,
  modesOf,
  STYLESHEET,
  THEMES_STYLESHEET,
  themesOf,
} from "../lint/token-contrast.mts";
import { DARK_SEEDS } from "./dark-seeds.mts";
import { LIGHT_SEEDS } from "./light-seeds.mts";
import type { AnsiHue, Hue, ThemeSeedInput } from "./theme-seed.mts";

const SDK_THEMES = "packages/sdk/src/themes.gen.ts";
const CORE_THEME_IDS = "packages/core/src/libs/themes/theme-ids.gen.ts";
const ADJUSTMENTS = 25;

const HUE_TOKENS: readonly (readonly [string, Hue])[] = [
  ["destructive", "red"],
  ["destructive-ink", "red"],
  ["success", "green"],
  ["warning", "yellow"],
  ["info", "blue"],
  ["diff-added-foreground", "green"],
  ["diff-removed-foreground", "red"],
  ["syntax-string", "green"],
  ["syntax-number", "orange"],
  ["syntax-keyword", "purple"],
  ["syntax-function", "blue"],
  ["syntax-type", "cyan"],
  ["syntax-property", "cyan"],
  ["syntax-tag", "red"],
];

const ANSI_NAMES: readonly (readonly [string, AnsiHue])[] = [
  ["red", "red"],
  ["green", "green"],
  ["yellow", "yellow"],
  ["blue", "blue"],
  ["magenta", "purple"],
  ["cyan", "cyan"],
];

const FOREGROUND_TOKENS = [
  "foreground",
  "card-foreground",
  "popover-foreground",
  "secondary-foreground",
  "accent-foreground",
  "code-foreground",
  "sidebar-foreground",
  "sidebar-accent-foreground",
];

const MIXES = {
  dark: {
    popover: 0.075,
    secondary: 0.14,
    muted: 0.15,
    "muted-foreground": 0.66,
    accent: 0.165,
    "prose-foreground": 0.94,
    "prose-muted": 0.7,
    "change-head": 0.05,
    "syntax-comment": 0.62,
    "ansi-black": 0.16,
    "ansi-bright-black": 0.55,
    "ansi-white": 0.88,
    "ansi-bright-white": 1,
  },
  light: {
    secondary: 0.055,
    muted: 0.055,
    "muted-foreground": 0.62,
    accent: 0.075,
    "prose-foreground": 0.94,
    "prose-muted": 0.7,
    "change-head": 0.02,
    "syntax-comment": 0.62,
    "ansi-black": 0.92,
    "ansi-bright-black": 0.6,
    "ansi-white": 0.3,
    "ansi-bright-white": 0.15,
  },
} as const;

const SHARES = {
  dark: {
    hunk: 0.11,
    code: 0.03,
    sidebar: 0.022,
    sidebarAccent: 0.125,
    border: "11%",
    input: "18%",
    ring: "75%",
    sidebarBorder: "9%",
  },
  light: {
    hunk: 0.05,
    code: 0.025,
    sidebar: 0.03,
    sidebarAccent: 0.09,
    border: "13%",
    input: "20%",
    ring: null,
    sidebarBorder: "11%",
  },
} as const;

type Theme = {
  id: string;
  label: string;
  mode: "light" | "dark";
  tokens: ReadonlyMap<string, string>;
};

const toOklch = converter("oklch");

const rounded = (value: number | undefined, digits = 3) =>
  Number((value ?? 0).toFixed(digits));

function hexOf(colour: string): string {
  const hex = formatHex(parse(colour));
  if (hex === undefined) throw new Error(`"${colour}" is not a colour`);
  return hex;
}

function written(colour: string, alpha: string | null = null): string {
  const { l, c, h } = toOklch(hexOf(colour)) ?? { l: 0, c: 0, h: 0 };
  const base = `${rounded(l)} ${rounded(c)} ${rounded(h, 1)}`;
  return `oklch(${base}${alpha === null ? "" : ` / ${alpha}`})`;
}

const mix = (from: string, to: string, share: number) =>
  hexOf(formatHex(interpolate([from, to], "oklab")(share)));

function surfacesOf(seed: ThemeSeedInput): Record<string, string> {
  const { background, foreground, brand, mode } = seed;
  const shares = SHARES[mode];
  const sidebar = seed.sidebar ?? mix(background, foreground, shares.sidebar);
  const card =
    seed.card ??
    (mode === "dark"
      ? mix(background, foreground, 0.045)
      : mix(background, "#ffffff", 0.55));
  const code =
    seed.code ??
    (mode === "dark" && seed.sidebar !== undefined
      ? seed.sidebar
      : mix(background, foreground, shares.code));
  const onBrand =
    seed.brandForeground ??
    (mode === "dark" ? mix(background, "#000000", 0.35) : "#ffffff");
  return {
    background: written(background),
    card: written(card),
    popover: written(card),
    code: written(code),
    sidebar: written(sidebar),
    "sidebar-accent": written(mix(sidebar, foreground, shares.sidebarAccent)),
    brand: written(brand),
    "brand-foreground": written(onBrand),
    "callout-important": written(brand),
    "reference-hover": written(mix(background, brand, 0.13)),
    "lines-highlight": written(brand, "8%"),
    "diff-hunk-line": written(mix(background, foreground, shares.hunk), "70%"),
    border: written(foreground, shares.border),
    input: written(foreground, shares.input),
    ring: written(brand, shares.ring),
    "sidebar-border": written(foreground, shares.sidebarBorder),
  };
}

function inksOf({ hues = {}, syntax = {}, ansi, mode }: ThemeSeedInput) {
  const inks = new Map<string, string>();
  for (const [token, hue] of HUE_TOKENS) {
    const colour = hues[hue];
    if (colour !== undefined) inks.set(token, written(colour));
  }
  for (const [ink, colour] of Object.entries(syntax))
    inks.set(`syntax-${ink}`, written(colour));
  const bright = mode === "dark" ? "#ffffff" : "#000000";
  for (const [name, hue] of ANSI_NAMES) {
    inks.set(`ansi-${name}`, written(ansi[hue]));
    inks.set(`ansi-bright-${name}`, written(mix(ansi[hue], bright, 0.14)));
  }
  return inks;
}

function drawnFrom(seed: ThemeSeedInput): Map<string, string> {
  const { background, foreground, mode } = seed;
  const mixes = Object.entries({ ...MIXES[mode], ...seed.mixes });
  return new Map([
    ...Object.entries(surfacesOf(seed)),
    ...FOREGROUND_TOKENS.map((token) => [token, written(foreground)] as const),
    ...mixes.map(
      ([token, share]) =>
        [token, written(mix(background, foreground, share))] as const,
    ),
    ...inksOf(seed),
    ...Object.entries(seed.tokens ?? {}),
  ]);
}

function blockOf({ id, mode, tokens }: Theme): string {
  const selector =
    mode === "dark"
      ? `.dark[data-dark-theme="${id}"]`
      : `[data-light-theme="${id}"]:not(.dark)`;
  const lines = [...tokens].map(([token, value]) => `  --${token}: ${value};`);
  return `${selector} {\n${lines.join("\n")}\n}\n`;
}

function readableTokens(
  seed: ThemeSeedInput,
  base: Mode[],
): ReadonlyMap<string, string> {
  const tokens = drawnFrom(seed);
  for (let round = 0; round < ADJUSTMENTS; round += 1) {
    const css = blockOf({ ...seed, tokens });
    const { violations } = contrastOf(themesOf(css, { base }));
    if (violations.length === 0) return tokens;
    for (const { fix, message } of violations) {
      if (fix === null) throw new Error(`${seed.id}: ${message}`);
      tokens.set(fix.token, fix.value);
    }
  }
  throw new Error(
    `${seed.id}: its inks do not settle on a readable lightness, move its background or its surfaces`,
  );
}

function builtInTheme(base: Mode[], mode: "light" | "dark"): Theme {
  const found = base.find(({ name }) => name === mode);
  if (found === undefined) throw new Error(`${STYLESHEET} has no ${mode} mode`);
  const tokens = new Map(
    [...found.tokens].map(([token, { value }]) => [token, value]),
  );
  const label = mode === "light" ? "Light" : "Dark";
  return { id: mode, label, mode, tokens };
}

function entryOf({ id, label, mode, tokens }: Theme): string {
  return `  {
    id: "${id}",
    label: "${label}",
    mode: "${mode}",
    background: "${hexOf(tokens.get("background") ?? "")}",
  },
`;
}

function idsOf(name: string, themes: Theme[]): string {
  const ids = themes.map(({ id }) => `  "${id}",\n`).join("");
  return `export const ${name} = [\n${ids}] as const;\n`;
}

export function generateThemes(
  stylesheet: string,
): ReadonlyMap<string, string> {
  const base = modesOf(stylesheet);
  const seeded = [...LIGHT_SEEDS, ...DARK_SEEDS].map((seed): Theme => ({
    id: seed.id,
    label: seed.label,
    mode: seed.mode,
    tokens: readableTokens(seed, base),
  }));
  const of = (mode: "light" | "dark") => [
    builtInTheme(base, mode),
    ...seeded.filter((theme) => theme.mode === mode),
  ];
  const light = of("light");
  const dark = of("dark");
  const ids = `${idsOf("LIGHT_THEMES", light)}\n${idsOf("DARK_THEMES", dark)}`;
  const themes = [...light, ...dark].map(entryOf).join("");
  return new Map([
    [THEMES_STYLESHEET, seeded.map(blockOf).join("\n")],
    [SDK_THEMES, `${ids}\nexport const THEMES = [\n${themes}] as const;\n`],
    [CORE_THEME_IDS, ids],
  ]);
}

function main(): void {
  const files = generateThemes(readFileSync(STYLESHEET, "utf8"));
  for (const [file, text] of files) {
    writeFileSync(file, text);
    console.log(`themes: ${file} written`);
  }
}

const entry = process.argv[1];
if (
  entry !== undefined &&
  existsSync(entry) &&
  import.meta.url === pathToFileURL(realpathSync(entry)).href
)
  main();
