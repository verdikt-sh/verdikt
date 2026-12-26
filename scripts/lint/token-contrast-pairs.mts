export const PAGE = "background";
export const TEXT = 4.5;
export const NON_TEXT = 3;
export const STATUSES = ["destructive", "success", "warning", "info"] as const;
export const SYNTAX_INKS = [
  "syntax-comment",
  "syntax-string",
  "syntax-number",
  "syntax-keyword",
  "syntax-function",
  "syntax-type",
  "syntax-property",
  "syntax-tag",
] as const;
const INKS = [
  "muted-foreground",
  "brand",
  ...STATUSES,
  "diff-added-foreground",
  "diff-removed-foreground",
  "prose-foreground",
  "prose-muted",
  "callout-important",
  ...SYNTAX_INKS,
] as const;
const SURFACES = ["background", "card", "code"] as const;
const VARIANT_COLOURS = [
  "variant-1",
  "variant-2",
  "variant-3",
  "variant-4",
  "variant-5",
  "variant-6",
] as const;
const CODE = "code";
const ROW_SURFACES = [
  { background: "sidebar-accent", on: "sidebar" },
  { background: "accent", on: null },
] as const;
const DIFFS = ["diff-added", "diff-removed"] as const;
const READER_SURFACES: readonly {
  background: string;
  on: string | null;
  inks: readonly string[];
}[] = [
  {
    background: "diff-added-line",
    on: CODE,
    inks: ["code-foreground", "diff-added-foreground", ...SYNTAX_INKS],
  },
  {
    background: "diff-removed-line",
    on: CODE,
    inks: ["code-foreground", "diff-removed-foreground", ...SYNTAX_INKS],
  },
  {
    background: "diff-hunk-line",
    on: CODE,
    inks: ["muted-foreground", "syntax-comment"],
  },
  {
    background: "change-head",
    on: null,
    inks: ["foreground", "muted-foreground"],
  },
  { background: "reference-hover", on: null, inks: ["brand"] },
  {
    background: "lines-highlight",
    on: null,
    inks: ["prose-foreground", ...SYNTAX_INKS],
  },
  {
    background: "comment-highlight",
    on: null,
    inks: ["prose-foreground", ...SYNTAX_INKS],
  },
  {
    background: "comment-highlight",
    on: CODE,
    inks: ["code-foreground", ...SYNTAX_INKS],
  },
  {
    background: "comment-highlight-active",
    on: null,
    inks: ["prose-foreground", "foreground", ...SYNTAX_INKS],
  },
  {
    background: "comment-highlight-active",
    on: CODE,
    inks: ["code-foreground", ...SYNTAX_INKS],
  },
  ...DIFFS.map((background) => ({
    background,
    on: PAGE,
    inks: [`${background}-foreground`],
  })),
];
type HoverPair = readonly [
  foreground: string,
  background: string,
  on: string | null,
  mode: ModeName | null,
  target: number,
];
export const HOVER_PAIRS: readonly HoverPair[] = [
  ["primary-foreground", "primary/90", null, null, TEXT],
  ["secondary-foreground", "secondary/80", null, null, TEXT],
  ["secondary-foreground", "foreground/5", "secondary", null, TEXT],
  ["foreground", "muted", null, null, TEXT],
  ["foreground", "muted/50", null, "dark", TEXT],
  ["foreground", "input/50", null, "dark", TEXT],
  ["muted-foreground", "muted/50", null, "dark", TEXT],
  ["destructive-ink", "destructive/20", null, "light", TEXT],
  ["destructive-ink", "destructive/30", null, "dark", TEXT],
  ["destructive-ink", "destructive/10", "popover", "light", TEXT],
  ["destructive-ink", "destructive/20", "popover", "dark", TEXT],
  ["foreground", "accent", null, null, TEXT],
  ["foreground", "accent/60", null, null, TEXT],
  ["foreground", "sidebar-accent", "sidebar", null, TEXT],
  ["sidebar-foreground", "sidebar-accent", "sidebar", null, TEXT],
  ["sidebar-foreground", "sidebar-accent/60", "sidebar", null, TEXT],
  ["foreground", "foreground/10", null, null, NON_TEXT],
  ["background", "background/15", "foreground", null, TEXT],
];
export const CROSS_PAIRS: readonly Pair[] = [
  ...INKS.flatMap((foreground) =>
    SURFACES.map((background) => ({
      foreground,
      background,
      on: null,
      target: TEXT,
    })),
  ),
  {
    foreground: "muted-foreground",
    background: "muted",
    on: null,
    target: TEXT,
  },
  ...ROW_SURFACES.map(({ background, on }) => ({
    foreground: "muted-foreground",
    background,
    on,
    target: TEXT,
  })),
  { foreground: "ring", background: "background", on: null, target: NON_TEXT },
  ...VARIANT_COLOURS.flatMap((foreground) =>
    ["background", "card", "popover"].map((background) => ({
      foreground,
      background,
      on: null,
      target: NON_TEXT,
    })),
  ),
  ...DIFFS.flatMap((background) =>
    ["code-foreground", "muted-foreground", `${background}-foreground`].map(
      (foreground) => ({ foreground, background, on: CODE, target: TEXT }),
    ),
  ),
  ...READER_SURFACES.flatMap(({ background, on, inks }) =>
    inks.map((foreground) => ({ foreground, background, on, target: TEXT })),
  ),
];

export type Pair = {
  foreground: string;
  background: string;
  on: string | null;
  target: number;
};
export type ModeName = "light" | "dark";
