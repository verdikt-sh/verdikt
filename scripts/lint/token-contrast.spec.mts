import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, test } from "node:test";

import {
  HOVER_PAIRS,
  NON_TEXT,
  SYNTAX_INKS,
  TEXT,
} from "./token-contrast-pairs.mts";
import {
  brandHues,
  contrast,
  contrastOf,
  modesOf,
  nameOf,
  pairsOf,
  rgbaOf,
  STYLESHEET,
  themesOf,
  tokenContrast,
} from "./token-contrast.mts";

const LIGHT = `
  --background: oklch(1 0 0);
  --foreground: oklch(0.145 0 0);
  --card: oklch(1 0 0);
  --card-foreground: oklch(0.145 0 0);
  --muted: oklch(0.97 0 0);
  --muted-foreground: oklch(0.5 0 0);
  --ring: oklch(0.6 0 0);
  --radius: 0.625rem;
`;
const DARK = `
  --background: oklch(0.145 0 0);
  --foreground: oklch(0.985 0 0);
  --card: oklch(0.205 0 0);
  --card-foreground: oklch(0.985 0 0);
  --muted: oklch(0.269 0 0);
  --muted-foreground: oklch(0.708 0 0);
  --ring: oklch(0.556 0 0);
`;

const sheet = (light: string, dark = DARK, darkSelector = ".dark") =>
  `@custom-variant dark (&:is(.dark *));\n:root {${light}}\n${darkSelector} {${dark}}\n@theme inline {\n  --color-card: var(--card);\n}\n`;

const messagesOf = (css: string) =>
  tokenContrast(css, "index.css").violations.map(({ message }) => message);

const ratioOf = (
  css: string,
  mode: string,
  foreground: string,
  background: string,
) =>
  tokenContrast(css, "index.css").measurements.find(
    (measurement) =>
      measurement.mode === mode &&
      measurement.foreground === foreground &&
      measurement.background === background,
  )?.ratio ?? Number.NaN;

const rgba = (value: string) => {
  const colour = rgbaOf(value);
  assert.ok(colour);
  return colour;
};

const code = (light: boolean) =>
  light
    ? "  --code: oklch(0.975 0 0);\n  --code-foreground: oklch(0.24 0 0);\n"
    : "  --code: oklch(0.17 0 0);\n  --code-foreground: oklch(0.92 0 0);\n";

const diff = (removed: string, ink: string) =>
  `  --diff-removed: ${removed};\n  --diff-removed-foreground: ${ink};\n`;

const withBrand = (info: string) =>
  sheet(
    `${LIGHT}  --brand: oklch(0.5 0.095 228);\n  --info: ${info};\n  --success: oklch(0.5 0.13 154);\n`,
  );

const destructive = (ink: string) =>
  sheet(
    `${LIGHT}  --destructive: oklch(0.55 0.21 26);\n  --destructive-ink: ${ink};\n`,
    `${DARK}  --destructive: oklch(0.68 0.19 24);\n  --destructive-ink: oklch(0.74 0.16 24);\n`,
  );

describe("token-contrast colour maths", () => {
  test("white on black is 21:1", () => {
    assert.equal(
      contrast(rgba("oklch(1 0 0)"), rgba("oklch(0 0 0)")).toFixed(2),
      "21.00",
    );
  });

  test("#737373 is 4.74:1 on white", () => {
    assert.equal(contrast(rgba("#737373"), rgba("#fff")).toFixed(2), "4.74");
  });

  test("an out-of-gamut oklch is clipped into sRGB", () => {
    const clipped = rgba("oklch(0.7 0.4 150)");
    for (const channel of [clipped.r, clipped.g, clipped.b]) {
      assert.ok(channel >= 0 && channel <= 1);
    }
  });

  test("a translucent foreground is composited over its background", () => {
    const white = rgba("oklch(1 0 0)");
    const half = contrast(rgba("oklch(0 0 0 / 50%)"), white);
    assert.ok(half > 1 && half < 21);
    assert.equal(
      half.toFixed(4),
      contrast(rgba("rgb(127.5 127.5 127.5)"), white).toFixed(4),
    );
  });
});

describe("token-contrast pairs", () => {
  test("every X with an X-foreground is a text pair, plus the cross and hover pairs", () => {
    const pairs = pairsOf([
      "background",
      "foreground",
      "card",
      "card-foreground",
      "success",
      "success-foreground",
      "warning-foreground",
      "muted",
      "muted-foreground",
      "ring",
    ]).map(
      ({ foreground, background, target }) =>
        `${foreground}/${background}/${target}`,
    );
    assert.deepEqual(pairs.toSorted(), [
      `background/background/15/${TEXT}`,
      `card-foreground/card/${TEXT}`,
      `foreground/background/${TEXT}`,
      `foreground/foreground/10/${NON_TEXT}`,
      `foreground/muted/${TEXT}`,
      `foreground/muted/50/${TEXT}`,
      `muted-foreground/background/${TEXT}`,
      `muted-foreground/card/${TEXT}`,
      `muted-foreground/muted/${TEXT}`,
      `muted-foreground/muted/50/${TEXT}`,
      `ring/background/${NON_TEXT}`,
      `success-foreground/success/${TEXT}`,
      `success/background/${TEXT}`,
      `success/card/${TEXT}`,
    ]);
  });
});

describe("token-contrast", () => {
  test("accepts tokens that reach their targets in both modes", () => {
    assert.deepEqual(messagesOf(sheet(LIGHT)), []);
    const { measurements } = tokenContrast(sheet(LIGHT));
    assert.deepEqual(
      [...new Set(measurements.map(({ mode }) => mode))],
      ["light", "dark"],
    );
  });

  test("rejects muted-foreground on muted under 4.5:1 and gives a value that passes", () => {
    const css = sheet(
      LIGHT.replace(
        "--muted-foreground: oklch(0.5 0 0)",
        "--muted-foreground: oklch(0.556 0 0)",
      ),
    );
    const { violations } = tokenContrast(css, "index.css");
    assert.equal(violations.length, 1);
    const [violation] = violations;
    assert.ok(violation);
    assert.match(
      violation.message,
      /^light \(:root\): muted-foreground on muted is 4\.33:1, WCAG AA needs 4\.5:1 for text\. Set --muted-foreground to (oklch\([^)]+\)) in :root/,
    );
    assert.equal(violation.line, 8);
    const suggested = /Set --muted-foreground to (oklch\([^)]+\))/.exec(
      violation.message,
    )?.[1];
    assert.ok(suggested);
    const fixed = sheet(
      LIGHT.replace(
        "--muted-foreground: oklch(0.5 0 0)",
        `--muted-foreground: ${suggested}`,
      ),
    );
    assert.deepEqual(messagesOf(fixed), []);
  });

  test("checks the inks on the code surface, and on a diff background laid over code", () => {
    const pairs = pairsOf([
      "code",
      "code-foreground",
      "muted-foreground",
      "diff-added",
      "diff-added-foreground",
    ]).map((pair) => `${pair.foreground}/${nameOf(pair)}`);
    assert.deepEqual(pairs.toSorted(), [
      "code-foreground/code",
      "code-foreground/diff-added over code",
      "diff-added-foreground/code",
      "diff-added-foreground/diff-added",
      "diff-added-foreground/diff-added over code",
      "muted-foreground/code",
      "muted-foreground/diff-added over code",
    ]);
  });

  test("checks the reader inks on the backgrounds the reader puts text on", () => {
    const pairs = pairsOf([
      "code",
      "code-foreground",
      "diff-added-line",
      "diff-added-foreground",
      "change-head",
      "foreground",
      "reference-hover",
      "brand",
    ]).map((pair) => `${pair.foreground}/${nameOf(pair)}`);
    for (const pair of [
      "code-foreground/diff-added-line over code",
      "diff-added-foreground/diff-added-line over code",
      "foreground/change-head",
      "brand/reference-hover",
    ]) {
      assert.ok(pairs.includes(pair), pair);
    }
  });

  test("checks each syntax ink on the page, the card and code", () => {
    const pairs = pairsOf(["background", "card", "code", ...SYNTAX_INKS]).map(
      (pair) => `${pair.foreground}/${nameOf(pair)}/${pair.target}`,
    );
    for (const ink of SYNTAX_INKS) {
      for (const surface of ["background", "card", "code"]) {
        assert.ok(pairs.includes(`${ink}/${surface}/${TEXT}`), ink);
      }
    }
  });

  test("checks each syntax ink on the backgrounds code is drawn over in the reader", () => {
    const pairs = pairsOf([
      "background",
      "code",
      "diff-added",
      "diff-added-foreground",
      "diff-added-line",
      "diff-removed-line",
      "diff-hunk-line",
      "lines-highlight",
      "comment-highlight",
      "comment-highlight-active",
      ...SYNTAX_INKS,
    ]).map((pair) => `${pair.foreground}/${nameOf(pair)}/${pair.target}`);
    for (const ink of SYNTAX_INKS) {
      for (const surface of [
        "diff-added-line over code",
        "diff-removed-line over code",
        "lines-highlight",
        "comment-highlight",
        "comment-highlight over code",
        "comment-highlight-active",
        "comment-highlight-active over code",
      ]) {
        assert.ok(
          pairs.includes(`${ink}/${surface}/${TEXT}`),
          `${ink} ${surface}`,
        );
      }
    }
    assert.ok(
      pairs.includes(`syntax-comment/diff-hunk-line over code/${TEXT}`),
    );
    assert.ok(
      !pairs.includes(`syntax-string/diff-hunk-line over code/${TEXT}`),
    );
    assert.ok(
      pairs.includes(
        `diff-added-foreground/diff-added over background/${TEXT}`,
      ),
    );
  });

  test("passes the syntax inks of the app's stylesheet, in light and dark", () => {
    const css = readFileSync(new URL(`../../${STYLESHEET}`, import.meta.url), {
      encoding: "utf8",
    });
    const { measurements, violations } = tokenContrast(css, STYLESHEET);
    const inks = new Set<string>(SYNTAX_INKS);
    const syntax = measurements.filter(({ foreground }) =>
      inks.has(foreground),
    );
    assert.equal(syntax.length, (SYNTAX_INKS.length * 10 + 1) * 2);
    assert.deepEqual(
      violations.filter(({ message }) => message.includes("syntax-")),
      [],
    );
  });

  test("rejects the light Disconnect hover the e2e saw at 3.89:1, destructive-ink as destructive on destructive/20", () => {
    const hover = messagesOf(destructive("var(--destructive)")).filter(
      (message) => message.includes("on destructive/20"),
    );
    assert.equal(hover.length, 1);
    assert.match(
      hover[0] ?? "",
      /^light \(:root\): destructive-ink on destructive\/20 is 3\.8\d:1, WCAG AA needs 4\.5:1 for text\. Set --destructive-ink to oklch\(/,
    );
    assert.deepEqual(
      messagesOf(destructive("oklch(0.5 0.2 26)")).filter((message) =>
        message.includes("on destructive/"),
      ),
      [],
    );
  });

  test("measures a hover pair only in the mode its class applies to", () => {
    const hovers = tokenContrast(destructive("oklch(0.5 0.2 26)"))
      .measurements.filter(({ foreground }) => foreground === "destructive-ink")
      .map((measurement) => `${measurement.mode}: ${nameOf(measurement)}`);
    assert.deepEqual(hovers.toSorted(), [
      "dark: destructive/30",
      "light: destructive/20",
    ]);
  });

  test("passes every hover pair of the app's stylesheet", () => {
    const css = readFileSync(new URL(`../../${STYLESHEET}`, import.meta.url), {
      encoding: "utf8",
    });
    const { measurements, violations } = tokenContrast(css, STYLESHEET);
    const tinted = measurements.filter(({ background }) =>
      background.includes("/"),
    );
    assert.equal(
      tinted.length,
      HOVER_PAIRS.filter(([, background]) => background.includes("/")).reduce(
        (count, [, , , mode]) => count + (mode === null ? 2 : 1),
        0,
      ),
    );
    assert.deepEqual(violations, []);
  });

  test("rejects an ink that passes on the page but is too pale on code", () => {
    const messages = messagesOf(
      sheet(
        `${LIGHT}  --code: oklch(0.93 0 0);\n  --code-foreground: oklch(0.24 0 0);\n`,
        `${DARK}  --code: oklch(0.17 0 0);\n  --code-foreground: oklch(0.92 0 0);\n`,
      ).replace(
        "--muted-foreground: oklch(0.5 0 0)",
        "--muted-foreground: oklch(0.53 0 0)",
      ),
    );
    assert.equal(messages.length, 1);
    assert.match(
      messages[0] ?? "",
      /^light \(:root\): muted-foreground on code is 4\.29:1, WCAG AA needs 4\.5:1 for text\./,
    );
  });

  test("rejects an ink that passes on code but not on a diff background laid over it", () => {
    const passing = sheet(
      `${LIGHT}${code(true)}${diff("oklch(0.72 0.17 22 / 22%)", "oklch(0.45 0.18 24)")}`,
      `${DARK}${code(false)}${diff("oklch(0.68 0.19 22 / 22%)", "oklch(0.82 0.12 20)")}`,
    );
    const failing = passing.replace(
      "--diff-removed: oklch(0.72 0.17 22 / 22%)",
      "--diff-removed: oklch(0.6 0.2 22 / 60%)",
    );

    assert.deepEqual(messagesOf(passing), []);
    assert.ok(
      messagesOf(failing).some((message) =>
        message.startsWith(
          "light (:root): muted-foreground on diff-removed over code is ",
        ),
      ),
    );
    assert.ok(
      ratioOf(failing, "light", "muted-foreground", "diff-removed") <
        ratioOf(passing, "light", "muted-foreground", "diff-removed"),
    );
  });

  test("rejects a ring under 3:1 as non-text", () => {
    const messages = messagesOf(
      sheet(
        LIGHT.replace("--ring: oklch(0.6 0 0)", "--ring: oklch(0.708 0 0)"),
      ),
    );
    assert.equal(messages.length, 1);
    assert.match(
      messages[0] ?? "",
      /^light \(:root\): ring on background is 2\.59:1, WCAG AA needs 3:1 for non-text/,
    );
  });

  test("checks a new X / X-foreground token without a list to update", () => {
    const messages = messagesOf(
      sheet(
        `${LIGHT}  --highlight: oklch(0.72 0.19 150);\n  --highlight-foreground: oklch(0.985 0 0);\n`,
      ),
    );
    assert.equal(messages.length, 2);
    assert.match(
      messages[0] ?? "",
      /^light \(:root\): highlight-foreground on highlight is 2\.\d+:1, WCAG AA needs 4\.5:1 for text\. Set --highlight-foreground to oklch\(0\.\d+ 0 0\) in :root/,
    );
    assert.match(
      messages[1] ?? "",
      /^dark \(\.dark\): highlight-foreground on highlight/,
    );
  });

  test("dark inherits what it does not override and reports under its own selector", () => {
    const css = sheet(
      LIGHT,
      DARK.replace("  --muted-foreground: oklch(0.708 0 0);\n", ""),
    );
    const { violations } = tokenContrast(css, "index.css");
    assert.deepEqual(
      violations.map(({ line }) => line),
      [8, 8, 8, 8],
    );
    for (const { message } of violations) {
      assert.match(
        message,
        /^dark \(\.dark\): muted-foreground on (muted|muted\/50|background|card) is [\d.]+:1, WCAG AA needs 4\.5:1 for text\. Set --muted-foreground to oklch\([^)]+\) in \.dark/,
      );
    }
  });

  test("reads the dark mode from a prefers-color-scheme media query", () => {
    const css = `:root {${LIGHT}}\n@media (prefers-color-scheme: dark) {\n  :root {${DARK.replace("oklch(0.985 0 0);\n  --card:", "oklch(0.3 0 0);\n  --card:")}}\n}\n`;
    const messages = messagesOf(css);
    for (const message of messages) {
      assert.match(
        message,
        /^dark \(@media \(prefers-color-scheme: dark\) :root\): /,
      );
    }
    assert.ok(
      messages.some((message) =>
        message.includes(": foreground on background is "),
      ),
    );
  });

  test("composites a translucent foreground token over its background", () => {
    const opaque = ratioOf(sheet(LIGHT), "light", "foreground", "background");
    const translucent = ratioOf(
      sheet(
        LIGHT.replace(
          "--foreground: oklch(0.145 0 0)",
          "--foreground: oklch(0.145 0 0 / 40%)",
        ),
      ),
      "light",
      "foreground",
      "background",
    );
    assert.ok(translucent < opaque);
    assert.ok(translucent < TEXT);
  });

  test("checks only light when the sheet has no dark block", () => {
    const { measurements } = tokenContrast(`:root {${LIGHT}}`);
    assert.deepEqual(
      [...new Set(measurements.map(({ mode }) => mode))],
      ["light"],
    );
  });

  test("rejects a paired token it cannot read as a colour", () => {
    const messages = messagesOf(
      sheet(LIGHT.replace("--card: oklch(1 0 0)", "--card: var(--missing)")),
    );
    assert.equal(messages.length, 2);
    assert.match(
      messages[0] ?? "",
      /^light \(:root\): --card is not a colour this lint can read, so card-foreground on card cannot be checked/,
    );
  });

  test("resolves a var() to another token", () => {
    const css = sheet(
      LIGHT.replace("--card: oklch(1 0 0)", "--card: var(--background)"),
    );
    assert.deepEqual(messagesOf(css), []);
  });
});

describe("token-contrast of the themes", () => {
  const base = modesOf(sheet(LIGHT));
  const theme = (selector: string, tokens: string) =>
    themesOf(`${selector} {${tokens}}\n`, { base, file: "themes.css" });

  test("measures a theme over the tokens of its mode, which it only changes in part", () => {
    const [nord] = theme(
      '.dark[data-dark-theme="nord"]',
      "\n  --background: oklch(0.32 0.02 264);\n",
    );

    assert.equal(nord?.name, "dark");
    assert.equal(nord?.tokens.get("background")?.value, "oklch(0.32 0.02 264)");
    assert.equal(nord?.tokens.get("card")?.value, "oklch(0.205 0 0)");
  });

  test("rejects an unreadable ink of a theme, in its file and under its selector", () => {
    const themes = theme(
      '[data-light-theme="paper"]:not(.dark)',
      "\n  --muted-foreground: oklch(0.8 0 0);\n",
    );
    const [violation] = contrastOf(themes).violations;

    assert.equal(violation?.file, "themes.css");
    assert.equal(violation?.line, 2);
    assert.match(
      violation?.message ?? "",
      /^light \(\[data-light-theme="paper"\]:not\(\.dark\)\): muted-foreground/,
    );
    assert.equal(violation?.fix?.token, "muted-foreground");
  });

  test("reads a block shared by both modes in both", () => {
    const [light, dark] = modesOf(
      `:root {${LIGHT}}\n:root,\n.dark {\n  --primary: var(--ring);\n}\n.dark {${DARK}}\n`,
    );

    assert.equal(light?.tokens.get("primary")?.value, "var(--ring)");
    assert.equal(dark?.tokens.get("primary")?.value, "var(--ring)");
  });
});

describe("brand-hues", () => {
  test("accepts a brand hue far from every status hue", () => {
    assert.deepEqual(brandHues(withBrand("oklch(0.5 0.19 264)")), []);
  });

  test("rejects a status hue within 30 degrees of the brand", () => {
    const violations = brandHues(withBrand("oklch(0.5 0.1 240)"), "index.css");
    assert.equal(violations.length, 2);
    assert.match(
      violations[0]?.message ?? "",
      /^light \(:root\): --brand \(hue 228\) is 12° from --info \(hue 240\)/,
    );
  });

  test("ignores a grey brand, which has no hue", () => {
    assert.deepEqual(
      brandHues(
        sheet(
          `${LIGHT}  --brand: oklch(0.2 0 0);\n  --info: oklch(0.5 0.1 240);\n`,
        ),
      ),
      [],
    );
  });
});
