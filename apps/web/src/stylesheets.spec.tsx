import { globSync, readFileSync } from "node:fs";
import { join } from "node:path";

import { expect, it } from "vitest";

const SOURCES = join(process.cwd(), "src");
const sheets = Object.fromEntries(
  globSync("**/*.css", { cwd: SOURCES }).map((path) => [
    `./${path}`,
    readFileSync(join(SOURCES, path), "utf8"),
  ]),
);

const COMMENT = /\/\*[\s\S]*?\*\//gu;
const PRELUDE = /[^{};]+(?=\{)/gu;
const DOCUMENT_ANCHOR = /^(?:html|body|:root)(?![\w-])/u;
const COMBINATOR = /[\s>+~]/u;

function withoutParentheses(selector: string): string {
  let depth = 0;
  let kept = "";
  for (const char of selector) {
    if (char === "(") {
      depth += 1;
    } else if (char === ")") {
      depth -= 1;
    } else if (depth === 0) {
      kept += char;
    }
  }
  return kept;
}

function selectorsOf(prelude: string): string[] {
  const selectors: string[] = [];
  let depth = 0;
  let current = "";
  for (const char of prelude) {
    if (char === "(") {
      depth += 1;
    } else if (char === ")") {
      depth -= 1;
    }
    if (char === "," && depth === 0) {
      selectors.push(current.trim());
      current = "";
    } else {
      current += char;
    }
  }
  return [...selectors, current.trim()];
}

function restylesTheDocument(prelude: string): boolean {
  if (prelude.startsWith("@scope")) {
    return prelude.includes(":has(");
  }
  if (prelude.startsWith("@")) {
    return false;
  }
  return selectorsOf(prelude).some(
    (selector) =>
      DOCUMENT_ANCHOR.test(selector) &&
      selector.includes(":has(") &&
      COMBINATOR.test(withoutParentheses(selector)),
  );
}

function documentWideHasRules(css: string): string[] {
  return (css.replace(COMMENT, "").match(PRELUDE) ?? [])
    .map((prelude) => prelude.trim().replace(/\s+/gu, " "))
    .filter(restylesTheDocument);
}

it("a :has() on the document that styles its descendants, and a scope rooted on one, are told apart from a :has() that styles its own element", () => {
  expect(
    documentWideHasRules(`
      /* body:has(.old) * { color: red } */
      body:has([data-drag]) { --drag: on; }
      body:has([data-drag]),
      body:has([data-drag]) * { cursor: grabbing; }
      html:has(dialog[open]) > body { overflow: hidden; }
      .card:has(> img) .title { margin: 0; }
      @scope (:has(> [data-slot="menu"])) to (:scope > *) { .flex { display: flex; } }
      @scope (body) to (:scope > :not([data-slot="menu"])) { .flex { display: flex; } }
    `),
  ).toEqual([
    "body:has([data-drag]), body:has([data-drag]) *",
    "html:has(dialog[open]) > body",
    '@scope (:has(> [data-slot="menu"])) to (:scope > *)',
  ]);
});

it("no stylesheet makes every change of the page restyle the whole document through a :has() on it", () => {
  expect(Object.keys(sheets)).toContain("./index.css");
  expect(Object.keys(sheets)).toContain(
    "./features/command-menu/components/command-menu.css",
  );
  expect(
    Object.entries(sheets).flatMap(([path, css]) =>
      documentWideHasRules(css).map((rule) => `${path}: ${rule}`),
    ),
  ).toEqual([]);
});

it("no stylesheet restyles the lines of a diff, which carry their change as an attribute", () => {
  const row = document.createElement("div");
  row.dataset.change = "removed";
  const attribute = /\[data-change(?:[~|^$*]?=[^\]]*)?\]/u;
  expect(
    Object.entries(sheets).flatMap(([path, css]) =>
      (css.replace(COMMENT, "").match(PRELUDE) ?? [])
        .flatMap((prelude) => selectorsOf(prelude))
        .filter((selector) => attribute.test(selector) && row.matches(selector))
        .map((selector) => `${path}: ${selector}`),
    ),
  ).toEqual([]);
});

it.each([
  "--row-top",
  "--row-height",
  "--list-height",
  "--column-width",
  "--columns-width",
  "--columns-before",
])(
  "moving a virtual list through %s does not restyle what the list holds",
  (property) => {
    const css = (sheets["./index.css"] ?? "").replace(/\s+/gu, " ");

    expect(css).toContain(
      `@property ${property} { syntax: "*"; inherits: false; }`,
    );
  },
);

const css = Object.values(sheets).join("\n").replace(COMMENT, "");
const [, stoppedClasses = "", stoppedTokens = ""] =
  /:root\[data-window-unfocused\]\s*:is\(([^{}]*)\)\s*\{([^{}]*--animate[^{}]*)\}/u.exec(
    css,
  ) ?? [];

it("every endless animation is a token that an unfocused window turns off", () => {
  const endless = css.match(/[^;{}]*\binfinite\b[^;{}]*/gu) ?? [];
  const tokens = endless.map(
    (declaration) => /^\s*(--animate-[\w-]+):/u.exec(declaration)?.[1],
  );

  expect(tokens).toContain("--animate-glyph-wave");
  for (const token of [...tokens, "--animate-spin", "--animate-pulse"]) {
    expect(stoppedTokens).toContain(`${String(token)}: none;`);
  }
});

it("an unfocused window stops every endless animation a component asks for", () => {
  const stopped = stoppedClasses
    .replaceAll("\\", "")
    .split(",")
    .map((selector) => selector.trim().slice(1));
  const sources = globSync("**/*.{ts,tsx}", { cwd: SOURCES })
    .filter((path) => !path.includes(".spec."))
    .map((path) => readFileSync(join(SOURCES, path), "utf8"));
  const endless = new Set(
    sources.flatMap(
      (source) =>
        source.match(
          /(?<![\w-])(?:[\w-]+:)*(?:glyph-wave|animate-(?:spin|pulse|ping|bounce))(?![\w-])!?/gu,
        ) ?? [],
    ),
  );

  expect([...endless].toSorted()).toEqual(stopped.toSorted());
  expect(
    sources.filter((source) =>
      /\binfinite\b|\biterations:|\banimate-\[/u.test(source),
    ),
  ).toEqual([]);
});
