import { isDeepStrictEqual } from "node:util";

import {
  type Frontmatter,
  frontmatterOf,
} from "@repo/core/libs/frontmatter/frontmatter";
import {
  type Driver,
  type Law,
  type Observation,
  type Oracle,
  oracleSuite,
} from "@repo/core/test-utils/oracle";
import { exhaustiveSuite } from "@repo/core/test-utils/oracle-exhaustive-suite";
import * as fc from "fast-check";
import { isMap, isScalar, parseDocument, type Scalar } from "yaml";

type Family = "plain" | "quoted" | "block" | "left-out";

interface Entry {
  key: string;
  family: Family;
  kind: string;
  lines: string[];
}

type History =
  | {
      shape: "frontmatter";
      opening: string;
      closing: string;
      entries: Entry[];
      ending: "body" | "closing line";
      body: string[];
    }
  | { shape: "no opening line"; first: string; rest: string[] }
  | { shape: "never closed"; entries: Entry[]; ending: "" | "\n" }
  | { shape: "not settled"; text: string };

const LAWS: Law[] = [
  {
    id: "needs-an-opening-and-a-closing-line",
    statement:
      "a text whose first line is not --- or with no later --- line has no field, and its whole text is its body; blanks after --- and a byte order mark before the opening one change nothing",
    authority:
      'frontmatter.spec.ts "finds no fields in a file that does not open with ---" and "finds no fields when the frontmatter never closes"; frontmatter.spec.ts "opens after a byte order mark, and with blanks after ---"; YAML 1.2.2 §5.2 (a byte order mark may start a document) and §6.7 (document markers)',
  },
  {
    id: "body-is-what-follows-the-closing-line",
    statement:
      "the body is the text after the first --- line that follows the opening one",
    authority:
      'frontmatter.spec.ts "reads plain values and gives the body after the closing line"; ADR-0047: "falls back to [...] the body\'s first line"',
  },
  {
    id: "reads-plain-scalars-as-yaml-does",
    statement:
      "a plain value, on one line, folded over indented lines or started on the line below its key, reads as the string YAML 1.2 reads, without its comment, blanks being spaces and tabs only",
    authority:
      'YAML 1.2.2 §7.3.3 (plain style) and §6.5 (line folding); frontmatter.spec.ts "reads plain values", "drops a comment after a plain value", "folds a plain value that goes on over indented lines", "reads a value that starts on the line below its key", "keeps a no-break space, which is no blank to YAML"',
  },
  {
    id: "reads-quoted-scalars-as-yaml-does",
    statement:
      "a single-quoted or double-quoted value, on one line or folded over indented lines, reads as the string YAML 1.2 reads, with its escapes",
    authority:
      'YAML 1.2.2 §7.3.1, §7.3.2 and §5.7 (escaped characters); frontmatter.spec.ts "reads single-quoted and double-quoted values, with their escapes", "folds a quoted value that goes on over indented lines"',
  },
  {
    id: "reads-block-scalars-as-yaml-does",
    statement:
      "a literal or folded block reads as the string YAML 1.2 reads, its final line breaks set by its chomping indicator, a line of blanks that holds a tab being text and a comment less indented than its text being dropped",
    authority:
      'YAML 1.2.2 §8.1.1 (block scalar headers), §8.1.2 (literal), §8.1.3 (folded); frontmatter.spec.ts "reads a literal block", "reads a folded block", "strips or keeps the final line breaks", "keeps the line breaks around a more indented line of a folded block", "keeps the empty lines a block starts with, and those of a kept block with no content", "keeps a line of blanks that holds a tab in a block, as text", "drops the comments under a block that are less indented than its text"',
  },
  {
    id: "leaves-out-what-it-cannot-read",
    statement:
      "a field with no value, a list, a mapping, a flow collection, an anchor, an alias, a tag, an escape YAML does not have, an escaped line break, a block with an indentation indicator, a text after a block's sign, a block indented with tabs or a quote never closed is left out, the other fields kept, and no field the frontmatter does not have is read",
    authority:
      'ADR-0047: "a field it cannot read falls back to the folder\'s name or the body\'s first line"; frontmatter.spec.ts "leaves out a field it cannot read, and keeps the others", "leaves out a field with no value", "leaves out a double-quoted value with an escape YAML does not have", "leaves out an anchor, an alias or a tagged value", "leaves out a block whose header or indentation it does not read"',
  },
  {
    id: "line-endings-do-not-change-the-reading",
    statement:
      "the same text with Windows line endings reads the same fields, and the same body lines",
    authority: 'frontmatter.spec.ts "reads Windows line endings"',
  },
];

const LIMITS = [
  "Keys are unique and match [a-z0-9_][a-z0-9_.-]*, plus names of Object.prototype members; values hold no control character, no U+2028, U+2029, U+0085.",
  "The value YAML reads is computed by the yaml package (failsafe schema) on the field's own lines, as the reference implementation of YAML 1.2; the reader itself never calls it.",
  "A quoted scalar whose last quote is an escaped one (''' or \"\\\", then a line in the first column) is never closed: YAML 1.2.2 [120] and [109] end the scalar on a quote of its own, which [117] and [107] do not give, while the yaml package only looks at its last character and takes it for closed.",
  "Not asserted, YAML rejects them and the reader is lenient: a plain value holding a colon and a blank (frontmatter.spec.ts pins it), a comment inside a multi-line plain value, a block whose later line is less indented than its first, a duplicate key, whose last readable value wins.",
  "Not asserted, YAML reads them and the reader leaves them out: a key quoted or outside [A-Za-z0-9_][\\w.-]*, U+2028 in a value, a block whose sign is on the line below its key, an escaped tab, and a value that starts after a comment in the first column.",
].join(" ");

const FENCE = "---";

const PLAIN_CHARS = [
  "a",
  "b",
  "z",
  "Q",
  "0",
  "7",
  "é",
  "ß",
  "中",
  "🎉",
  "-",
  "_",
  ".",
  ",",
  "/",
  "(",
  ")",
  "'",
  '"',
  "\\",
  "\u00a0",
  "\u3000",
  "\uFEFF",
  "!",
  "?",
  "&",
  "*",
  "%",
  "@",
  "`",
  "|",
  ">",
  "[",
  "]",
  "{",
  "}",
  ":",
  "#",
  "=",
  "+",
  "~",
  "$",
  "---",
] as const;

const QUOTED_CHARS = [...PLAIN_CHARS, " ", "  ", "\t", "''", "\\n"] as const;

const DOUBLE_ONLY = ["\n", "\r", "\0"] as const;

const PROTOTYPE_KEYS = [
  "__proto__",
  "constructor",
  "toString",
  "hasOwnProperty",
  "valueOf",
  "isPrototypeOf",
] as const;

const SKILL_KEYS = [
  "name",
  "description",
  "user-invocable",
  "allowed-tools",
  "model",
] as const;

const SEPARATORS = ["", "# a comment", "#", "# ---"] as const;

const keys = fc.oneof(
  fc.constantFrom(...SKILL_KEYS),
  fc.constantFrom(...PROTOTYPE_KEYS),
  fc.stringMatching(/^[a-z0-9_][a-z0-9_.-]{0,8}$/u),
);

const colons = fc.tuple(
  fc.constantFrom(":", " :", "\t:"),
  fc.constantFrom(" ", "  ", "\t"),
);

const separators = fc.array(fc.constantFrom(...SEPARATORS), { maxLength: 2 });

const comments = fc.constantFrom(
  "",
  "  ",
  " # a comment",
  "\t# c:d",
  " # C:\\",
  ' # say "x" \\',
);

function joinedOf(chars: readonly string[], maxLength: number) {
  return fc
    .array(fc.constantFrom(...chars), { minLength: 1, maxLength })
    .map((parts) => parts.join(""));
}

const words = fc
  .array(joinedOf(PLAIN_CHARS, 5), { minLength: 1, maxLength: 4 })
  .map((parts) => parts.join(" "));

const YAML_INDICATORS = new Set("-?:,[]{}#&*!|>'\"%@`");

function startsAPlainScalar(value: string): boolean {
  const first = value[0] ?? "";
  if (!YAML_INDICATORS.has(first)) return first !== "";
  return "-?:".includes(first) && /^.[^\s,[\]{}]/u.test(value);
}

function yamlValueOf(lines: readonly string[]): string | null {
  const document = parseDocument(`${lines.join("\n")}\n`, {
    schema: "failsafe",
    uniqueKeys: true,
  });
  const { contents } = document;
  if (document.errors.length > 0 || !isMap(contents)) return null;
  const [item, ...more] = contents.items;
  if (item === undefined || more.length > 0) return null;
  return isScalar(item.value) && typeof item.value.value === "string"
    ? item.value.value
    : null;
}

function entryOf(
  { family, kind }: { family: Family; kind: string },
  build: fc.Arbitrary<{ first: string; next: string[] }>,
): fc.Arbitrary<Entry> {
  return fc
    .record({ key: keys, colon: colons, value: build, after: separators })
    .map(({ key, colon: [colon, space], value, after }) => ({
      key,
      family,
      kind,
      lines: [
        value.first === ""
          ? `${key}${colon}`
          : `${key}${colon}${space}${value.first}`,
        ...value.next,
        ...after,
      ],
    }));
}

function readable(entry: fc.Arbitrary<Entry>): fc.Arbitrary<Entry> {
  return entry.filter((built) => yamlValueOf(built.lines) !== null);
}

const indents = fc.integer({ min: 1, max: 4 }).map((size) => " ".repeat(size));

const plain = readable(
  entryOf(
    { family: "plain", kind: "plain" },
    fc
      .tuple(words.filter(startsAPlainScalar), comments)
      .map(([value, comment]) => ({ first: `${value}${comment}`, next: [] })),
  ),
);

const multiLinePlain = readable(
  entryOf(
    { family: "plain", kind: "multi-line plain" },
    fc
      .record({
        first: words.filter(startsAPlainScalar),
        next: fc.array(
          fc.oneof(
            fc.constant(""),
            fc
              .tuple(
                indents,
                words.filter((line) => !line.startsWith("#")),
              )
              .map(([indent, line]) => `${indent}${line}`),
          ),
          { minLength: 1, maxLength: 4 },
        ),
        comment: comments,
      })
      .filter(({ next }) => next.some((line) => line !== ""))
      .map(({ first, next, comment }) => ({
        first,
        next: next.map((line, index) =>
          index === next.length - 1 && line !== "" ? `${line}${comment}` : line,
        ),
      })),
  ),
);

const singleQuoted = readable(
  entryOf(
    { family: "quoted", kind: "single-quoted" },
    fc
      .tuple(
        fc
          .array(fc.constantFrom(...QUOTED_CHARS), { maxLength: 8 })
          .map((parts) => parts.join("")),
        comments,
      )
      .map(([value, comment]) => ({
        first: `'${value.replaceAll("'", "''")}'${comment}`,
        next: [],
      })),
  ),
);

const DOUBLE_ESCAPED: Readonly<Record<string, readonly string[]>> = {
  '"': ['\\"'],
  "\\": ["\\\\"],
  "\n": ["\\n"],
  "\r": ["\\r"],
  "\0": ["\\0"],
  "\t": ["\\t", "\t"],
  "/": ["\\/", "/"],
  " ": ["\\ ", " "],
};

const doubleQuoted = readable(
  entryOf(
    { family: "quoted", kind: "double-quoted" },
    fc
      .tuple(
        fc.array(
          fc.tuple(
            fc.constantFrom(...QUOTED_CHARS, ...DOUBLE_ONLY, "/", " "),
            fc.boolean(),
          ),
          { maxLength: 8 },
        ),
        comments,
      )
      .map(([chars, comment]) => ({
        first: `"${chars
          .map(([char, second]) => {
            const ways = DOUBLE_ESCAPED[char];
            if (ways === undefined) return char;
            return (second ? ways[1] : undefined) ?? ways[0] ?? char;
          })
          .join("")}"${comment}`,
        next: [],
      })),
  ),
);

const foldedText = fc.array(
  fc.oneof(
    { weight: 1, arbitrary: fc.constant("") },
    { weight: 3, arbitrary: joinedOf(QUOTED_CHARS, 5) },
  ),
  { minLength: 2, maxLength: 5 },
);

const QUOTES: Readonly<Record<string, (text: string) => string>> = {
  "'": (text) => text.replaceAll("'", "''"),
  '"': (text) => text.replaceAll(/["\\]/gu, String.raw`\$&`),
};

const multiLineQuoted = readable(
  entryOf(
    { family: "quoted", kind: "multi-line quoted" },
    fc
      .record({
        quote: fc.constantFrom("'", '"'),
        text: foldedText,
        indent: indents,
        comment: comments,
      })
      .map(({ quote, text, indent, comment }) => {
        const [first = "", ...next] =
          `${quote}${text.map((line) => QUOTES[quote]?.(line) ?? line).join("\n")}${quote}${comment}`.split(
            "\n",
          );
        return {
          first,
          next: next.map((line) => (line === "" ? "" : `${indent}${line}`)),
        };
      }),
  ),
);

function below(entry: fc.Arbitrary<Entry>): fc.Arbitrary<Entry> {
  return readable(
    fc
      .record({
        entry,
        indent: indents,
        between: fc.array(fc.constantFrom("", "  # a comment"), {
          maxLength: 2,
        }),
      })
      .map(({ entry: { key, family, lines }, indent, between }) => {
        const [first = "", ...next] = lines;
        const value = first.replace(/^[^:]*:[ \t]+/u, "");
        return {
          key,
          family,
          kind: `${family} below its key`,
          lines: [`${key}:`, ...between, `${indent}${value}`, ...next],
        };
      }),
  );
}

const BLOCK_CHARS = [...PLAIN_CHARS, " ", "\t", "''", "\\n"] as const;

const blockLines = fc
  .array(
    fc.oneof(
      {
        weight: 1,
        arbitrary: fc.record({
          extra: fc.integer({ min: -4, max: 2 }),
          text: fc.constant(""),
        }),
      },
      {
        weight: 3,
        arbitrary: fc.record({
          extra: fc.integer({ min: 0, max: 2 }),
          text: joinedOf(BLOCK_CHARS, 6).filter((line) => /\S/u.test(line)),
        }),
      },
    ),
    { maxLength: 5 },
  )
  .map((lines) => {
    const first = lines.findIndex((line) => line.text !== "");
    return lines.map((line, index) =>
      index === first
        ? { extra: 0, text: line.text.replace(/^ +/u, "") }
        : line,
    );
  });

function block(style: "|" | ">"): fc.Arbitrary<Entry> {
  return readable(
    entryOf(
      { family: "block", kind: style === "|" ? "literal" : "folded" },
      fc
        .record({
          chomping: fc.constantFrom("", "-", "+"),
          comment: fc.constantFrom("", " # a comment"),
          indent: fc.integer({ min: 1, max: 4 }),
          lines: blockLines,
          trailing: fc.array(fc.constant(""), { maxLength: 2 }),
        })
        .map(({ chomping, comment, indent, lines, trailing }) => ({
          first: `${style}${chomping}${comment}`,
          next: [
            ...lines.map(
              (line) =>
                `${" ".repeat(Math.max(0, indent + line.extra))}${line.text}`,
            ),
            ...trailing,
          ],
        })),
    ),
  );
}

const LEFT_OUT: Readonly<Record<string, readonly (readonly string[])[]>> = {
  "no value": [[""], ["# a comment"]],
  "block list": [
    ["", "  - Read", "  - Bash"],
    ["", "- Read"],
  ],
  "nested mapping": [
    ["", "  sub: value"],
    ["", "  sub:", "    deeper"],
    ["", "", "  # a comment", "  'sub': value"],
  ],
  "block sign it does not read": [
    ["|2", "    text"],
    [">1-", "  text"],
    ["|+3", "    text"],
    ["|text"],
    ["> text", "  more"],
  ],
  "block indented with tabs": [["|", "\ttext"]],
  "escaped line break": [['"one\\', '  two"']],
  "flow collection": [["[a, b]"], ["{ a: 1 }"], ["[]"]],
  anchor: [["&x one"]],
  alias: [["*x"]],
  tag: [["!!str two"], ["!local three"]],
  "unknown escape": [['"a\\qb"'], ['"\\u00e9"'], ['"\\x41"']],
  "quote never closed": [['"never closed'], ["'never closed"]],
};

const leftOut = fc.oneof(
  ...Object.entries(LEFT_OUT).map(([kind, shapes]) =>
    entryOf(
      { family: "left-out", kind },
      fc
        .constantFrom(...shapes)
        .map(([first = "", ...next]) => ({ first, next })),
    ),
  ),
);

const entries = fc.uniqueArray(
  fc.oneof(
    plain,
    multiLinePlain,
    singleQuoted,
    doubleQuoted,
    multiLineQuoted,
    below(plain),
    below(fc.oneof(singleQuoted, doubleQuoted, multiLineQuoted)),
    block("|"),
    block(">"),
    leftOut,
  ),
  { selector: (entry) => entry.key, maxLength: 6 },
);

const BODY_LINES = [
  "",
  "# Title",
  "Body.",
  FENCE,
  "name: not a field",
  "  indented",
  "é 中 🎉",
  "...",
  "\t",
] as const;

const bodies = fc.array(fc.constantFrom(...BODY_LINES), { maxLength: 4 });

const OPENINGS = [FENCE, `${FENCE}  `, `${FENCE}\t`, `\uFEFF${FENCE}`] as const;

const CLOSINGS = [FENCE, `${FENCE} `, `${FENCE}\t `] as const;

const histories: fc.Arbitrary<History> = fc.oneof(
  {
    weight: 6,
    arbitrary: fc.record({
      shape: fc.constant("frontmatter" as const),
      opening: fc.constantFrom(...OPENINGS),
      closing: fc.constantFrom(...CLOSINGS),
      entries,
      ending: fc.constantFrom("body" as const, "closing line" as const),
      body: bodies,
    }),
  },
  {
    weight: 1,
    arbitrary: fc.record({
      shape: fc.constant("no opening line" as const),
      first: fc.constantFrom("", "# Title", "----", " ---", "--", "Body."),
      rest: fc.oneof(
        bodies,
        entries.map((built) => [
          FENCE,
          ...built.flatMap((entry) => entry.lines),
          FENCE,
        ]),
      ),
    }),
  },
  {
    weight: 1,
    arbitrary: fc.record({
      shape: fc.constant("never closed" as const),
      entries,
      ending: fc.constantFrom("" as const, "\n" as const),
    }),
  },
);

function textOf(history: History, eol: string): string {
  if (history.shape === "not settled") {
    return [FENCE, ...history.text.split("\n"), FENCE, "Body."].join(eol);
  }
  if (history.shape === "no opening line") {
    return [history.first, ...history.rest].join(eol);
  }
  const lines = history.entries.flatMap((entry) => entry.lines);
  if (history.shape === "never closed") {
    return `${[FENCE, ...lines].join(eol)}${history.ending === "" ? "" : eol}`;
  }
  const closed = [history.opening, ...lines, history.closing].join(eol);
  return history.ending === "body"
    ? `${closed}${eol}${history.body.join(eol)}`
    : closed;
}

function bodyOf(history: History & { shape: "frontmatter" }): string {
  return history.ending === "body" ? history.body.join("\n") : "";
}

function sortedFields(
  fields: Iterable<readonly [string, string]>,
): [string, string][] {
  return [...fields]
    .map(([key, value]): [string, string] => [key, value])
    .toSorted(([a], [b]) => (a < b ? -1 : Number(a > b)));
}

function expectedValueOf(entry: Entry): string | null {
  return entry.family === "left-out" ? null : yamlValueOf(entry.lines);
}

function model(history: History): Observation[] {
  if (history.shape === "not settled") {
    return [{ checkpoint: "windows", value: true }];
  }
  if (history.shape !== "frontmatter") {
    return [
      {
        checkpoint: "no-frontmatter",
        value: { fields: [], body: textOf(history, "\n") },
      },
      {
        checkpoint: "windows",
        value: { fields: [], body: textOf(history, "\r\n").split("\n") },
      },
    ];
  }
  const expected = history.entries.map((entry) => ({
    entry,
    value: expectedValueOf(entry),
  }));
  const fields = sortedFields(
    expected.flatMap(({ entry, value }): [string, string][] =>
      value === null ? [] : [[entry.key, value]],
    ),
  );
  return [
    ...expected.map(({ entry, value }) => ({
      checkpoint: entry.family,
      value: { key: entry.key, value },
    })),
    { checkpoint: "field-count", value: fields.length },
    { checkpoint: "body", value: bodyOf(history) },
    {
      checkpoint: "windows",
      value: { fields, body: bodyOf(history).split("\n") },
    },
  ];
}

type Reader = (text: string) => Frontmatter;

function driverWith(read: Reader): Driver<History> {
  return (history, observe) => {
    const unix = read(textOf(history, "\n"));
    const windows = read(textOf(history, "\r\n"));
    if (history.shape === "not settled") {
      observe(
        "windows",
        isDeepStrictEqual(windows.fields, unix.fields) &&
          windows.body.split(/\r?\n/u).join("\n") === unix.body,
      );
      return;
    }
    if (history.shape !== "frontmatter") {
      observe("no-frontmatter", {
        fields: sortedFields(unix.fields),
        body: unix.body,
      });
      observe("windows", {
        fields: sortedFields(windows.fields),
        body: windows.body.split("\n"),
      });
      return;
    }
    for (const entry of history.entries) {
      observe(entry.family, {
        key: entry.key,
        value: unix.fields.get(entry.key) ?? null,
      });
    }
    observe("field-count", unix.fields.size);
    observe("body", unix.body);
    observe("windows", {
      fields: sortedFields(windows.fields),
      body: windows.body.split(/\r?\n/u),
    });
  };
}

function withFields(
  read: Reader,
  change: (fields: Map<string, string>, text: string) => void,
): Reader {
  return (text) => {
    const original = read(text);
    const fields = new Map(original.fields);
    change(fields, text);
    return { fields, body: original.body };
  };
}

const KEY_LINE = /^([A-Za-z0-9_][\w.-]*)[ \t]*:/u;

function valueStatesOf(entry: Entry): string[] {
  const value = expectedValueOf(entry) ?? "";
  const isBlock = entry.family === "block";
  const states: Readonly<Record<string, boolean>> = {
    "--- inside a value": value.includes(FENCE),
    "a more indented line in a folded block":
      entry.kind === "folded" && /\n[ \t]/u.test(value),
    "a kept block with no content": isBlock && /^\n+$/u.test(value),
    "a block that starts with empty lines": isBlock && /^\n+[^\n]/u.test(value),
    "a Unicode space at the edge of a value":
      /^[\u00a0\u3000\uFEFF]|[\u00a0\u3000\uFEFF]$/u.test(value),
    "a non-ASCII value": [...value].some(
      (char) => (char.codePointAt(0) ?? 0) > 0x7f,
    ),
    "an empty value read": value === "" && entry.family !== "left-out",
  };
  return Object.keys(states).filter((state) => states[state]);
}

function entryStatesOf(entry: Entry): string[] {
  const states = [entry.kind, ...valueStatesOf(entry)];
  const header = /:[ \t]+[|>]([+-]?)/u.exec(entry.lines[0] ?? "");
  if (entry.family === "block" && header !== null) {
    states.push(
      `${{ "": "clip", "-": "strip", "+": "keep" }[header[1] ?? ""] ?? ""} chomping`,
    );
  }
  if ((PROTOTYPE_KEYS as readonly string[]).includes(entry.key)) {
    states.push("a key named after an Object.prototype member");
  }
  if (entry.lines.slice(1).some((line) => line.startsWith("#"))) {
    states.push("a comment line between fields");
  }
  return states;
}

function classify(history: History): string[] {
  if (history.shape !== "frontmatter") {
    const states: string[] = [history.shape];
    if (history.shape === "no opening line" && history.rest.includes(FENCE)) {
      states.push("a --- line later in a text that does not open with one");
    }
    return states;
  }
  const states: string[] = [
    ...history.entries.flatMap(entryStatesOf),
    history.ending === "body" ? "a body" : "the text ends at the closing line",
  ];
  if (history.entries.length === 0) states.push("an empty frontmatter");
  if (history.opening.startsWith("\uFEFF")) states.push("a byte order mark");
  if (/[ \t]$/u.test(history.opening)) states.push("blanks after ---");
  if (history.body.includes(FENCE)) states.push("a --- line in the body");
  return states;
}

const STATES = [
  "plain",
  "multi-line plain",
  "single-quoted",
  "double-quoted",
  "multi-line quoted",
  "plain below its key",
  "quoted below its key",
  "literal",
  "folded",
  ...Object.keys(LEFT_OUT),
  "clip chomping",
  "strip chomping",
  "keep chomping",
  "a body",
  "the text ends at the closing line",
  "an empty frontmatter",
  "a byte order mark",
  "blanks after ---",
  "a more indented line in a folded block",
  "a kept block with no content",
  "a block that starts with empty lines",
  "a Unicode space at the edge of a value",
  "a key named after an Object.prototype member",
  "--- inside a value",
  "a non-ASCII value",
  "an empty value read",
  "a comment line between fields",
  "a --- line in the body",
  "no opening line",
  "never closed",
  "a --- line later in a text that does not open with one",
];

function field(
  shape: { key: string; family: Family; kind: string },
  lines: string[],
): Entry {
  return { ...shape, lines };
}

const ORACLE: Oracle<History> = {
  name: "frontmatter",
  owns: ["packages/core/src/libs/frontmatter/frontmatter.ts"],
  laws: LAWS,
  limits: LIMITS,
  checkpoints: {
    "no-frontmatter": "needs-an-opening-and-a-closing-line",
    body: "body-is-what-follows-the-closing-line",
    plain: "reads-plain-scalars-as-yaml-does",
    quoted: "reads-quoted-scalars-as-yaml-does",
    block: "reads-block-scalars-as-yaml-does",
    "left-out": "leaves-out-what-it-cannot-read",
    "field-count": "leaves-out-what-it-cannot-read",
    windows: "line-endings-do-not-change-the-reading",
  },
  histories,
  constructed: {
    "a skill's frontmatter": {
      shape: "frontmatter",
      opening: FENCE,
      closing: FENCE,
      entries: [
        field({ key: "name", family: "plain", kind: "plain" }, [
          "name: create-plan",
        ]),
        field({ key: "description", family: "block", kind: "folded" }, [
          "description: >-",
          "  Write a plan,",
          "  then --- check it",
          "",
        ]),
        field(
          { key: "allowed-tools", family: "left-out", kind: "block list" },
          ["allowed-tools:", "  - Read"],
        ),
        field(
          { key: "user-invocable", family: "quoted", kind: "single-quoted" },
          ["user-invocable: 'false' # hidden"],
        ),
      ],
      ending: "body",
      body: ["# Plan", "", "Body."],
    },
    "keys named after Object.prototype members": {
      shape: "frontmatter",
      opening: FENCE,
      closing: FENCE,
      entries: [
        field({ key: "__proto__", family: "plain", kind: "plain" }, [
          "__proto__: polluted",
        ]),
        field({ key: "constructor", family: "quoted", kind: "double-quoted" }, [
          'constructor: "\\"x\\"\\t\\\\"',
        ]),
        field({ key: "toString", family: "left-out", kind: "no value" }, [
          "toString:",
        ]),
      ],
      ending: "closing line",
      body: [],
    },
    "blocks with a line of blanks that holds a tab, or a comment under them": {
      shape: "frontmatter",
      opening: FENCE,
      closing: FENCE,
      entries: [
        field({ key: "tab", family: "block", kind: "literal" }, [
          "tab: |",
          "  \t",
        ]),
        field({ key: "tab-inside", family: "block", kind: "folded" }, [
          "tab-inside: >",
          "  one",
          "  \t",
          "  two",
        ]),
        field({ key: "comment", family: "block", kind: "literal" }, [
          "comment: |+",
          "  one",
          "",
          " # two",
          "   # three",
        ]),
        field({ key: "text", family: "block", kind: "literal" }, [
          "text: |",
          " # one",
          "  two",
        ]),
      ],
      ending: "closing line",
      body: [],
    },
    "every chomping of a literal block": {
      shape: "frontmatter",
      opening: FENCE,
      closing: FENCE,
      entries: [
        field({ key: "a", family: "block", kind: "literal" }, [
          "a: |-",
          "  kept",
          "",
          "",
        ]),
        field({ key: "b", family: "block", kind: "literal" }, [
          "b: |",
          "  kept",
          "",
          "",
        ]),
        field({ key: "c", family: "block", kind: "literal" }, [
          "c: |+ # keep",
          "  kept",
          "",
          "",
        ]),
        field({ key: "d", family: "block", kind: "literal" }, [
          "d: |",
          "  ---",
          "    x",
          "",
          "  y",
        ]),
      ],
      ending: "body",
      body: [FENCE, "after"],
    },
    "a text that only opens": {
      shape: "never closed",
      entries: [
        field({ key: "name", family: "plain", kind: "plain" }, ["name: x"]),
      ],
      ending: "",
    },
    "an empty text": { shape: "no opening line", first: "", rest: [] },
  },
  model,
  driver: driverWith(frontmatterOf),
  reach: { states: STATES, classify },
  calibrations: [
    {
      name: "a reader that takes a byte order mark for text",
      laws: ["body-is-what-follows-the-closing-line"],
      driver: driverWith((text) =>
        text.startsWith("\uFEFF")
          ? { fields: new Map(), body: text }
          : frontmatterOf(text),
      ),
    },
    {
      name: "a reader that keeps the closing line in the body",
      laws: ["body-is-what-follows-the-closing-line"],
      driver: driverWith((text) => {
        const read = frontmatterOf(text);
        return read.fields.size === 0 && read.body === text
          ? read
          : { fields: read.fields, body: `${FENCE}\n${read.body}` };
      }),
    },
    {
      name: "a reader that ignores the chomping indicator",
      laws: ["reads-block-scalars-as-yaml-does"],
      driver: driverWith((text) =>
        frontmatterOf(text.replaceAll(/^([^:\n]*:[ \t]*[|>])[+-]/gmu, "$1")),
      ),
    },
    {
      name: "a reader that keeps a field it cannot read as empty",
      laws: ["leaves-out-what-it-cannot-read"],
      driver: driverWith(
        withFields(frontmatterOf, (fields, text) => {
          const lines = text.split(/\r?\n/u);
          const closing = lines.findIndex(
            (line, index) => index > 0 && /^---[ \t]*$/u.test(line),
          );
          for (const line of lines.slice(1, closing === -1 ? 0 : closing)) {
            const key = KEY_LINE.exec(line)?.[1];
            if (key !== undefined && !fields.has(key)) fields.set(key, "");
          }
        }),
      ),
    },
    {
      name: "a reader that does not undo doubled single quotes",
      laws: ["reads-quoted-scalars-as-yaml-does"],
      driver: driverWith(
        withFields(frontmatterOf, (fields, text) => {
          for (const line of text.split(/\r?\n/u)) {
            const quoted = /^([A-Za-z0-9_][\w.-]*)[ \t]*:[ \t]+'/u.exec(line);
            const value = fields.get(quoted?.[1] ?? "");
            if (quoted?.[1] !== undefined && value !== undefined) {
              fields.set(quoted[1], value.replaceAll("'", "''"));
            }
          }
        }),
      ),
    },
    {
      name: "a reader that splits lines on \\n alone",
      laws: ["line-endings-do-not-change-the-reading"],
      driver: driverWith((text) =>
        frontmatterOf(text.replaceAll("\r\n", "\r\r\n")),
      ),
    },
  ],
};

oracleSuite(ORACLE);

const KEPT = field({ key: "after", family: "plain", kind: "plain" }, [
  "after: kept",
]);

const CHARACTERS: Readonly<Record<string, string>> = {
  "a letter": "n",
  "a space": " ",
  "a tab": "\t",
  "a single quote": "'",
  "a double quote": '"',
  "a backslash": "\\",
  "a colon": ":",
  "a hash": "#",
  "a dash": "-",
  "a pipe": "|",
  "a greater-than sign": ">",
  "a bracket": "[",
  "a line break": "\n",
  "an indented line": "\n  ",
};

const ESCAPED_LINE_BREAK = /(?:^|[^\\])(?:\\\\)*\\[ \t]*\n/u;
const ESCAPED_TAB = /(?:^|[^\\])(?:\\\\)*\\\t/u;
const CLOSED_QUOTES = /^(?:'(?:[^']|'')*'|"(?:[^"\\]|\\.)*")$/su;
const BLOCK_ON_THE_KEY_LINE = /^key:[ \t]*[|>]/u;

type Settled = Pick<Entry, "family"> | null;

function scalarFamily({ type, range }: Scalar, text: string): Settled {
  const [start, end] = range ?? [0, 0];
  if (type === "BLOCK_FOLDED" || type === "BLOCK_LITERAL") {
    return BLOCK_ON_THE_KEY_LINE.test(text) ? { family: "block" } : null;
  }
  if (start === end) return { family: "left-out" };
  if (text.slice(0, end).includes("\n#")) return null;
  if (type === "PLAIN") return { family: "plain" };
  const written = text.slice(start, end);
  if (!CLOSED_QUOTES.test(written)) return { family: "left-out" };
  if (type === "QUOTE_SINGLE") return { family: "quoted" };
  if (ESCAPED_TAB.test(written)) return null;
  return { family: ESCAPED_LINE_BREAK.test(written) ? "left-out" : "quoted" };
}

function settledBy(text: string): Settled {
  const { contents, errors } = parseDocument(`${text}\n`, {
    schema: "failsafe",
  });
  if (!isMap(contents) || contents.items.length !== 1) return null;
  if (errors.length > 0) {
    return errors.every(({ code }) => code === "BAD_DQ_ESCAPE")
      ? { family: "left-out" }
      : null;
  }
  const value = contents.items[0]?.value;
  return isScalar(value) ? scalarFamily(value, text) : { family: "left-out" };
}

interface ValueStart {
  opening: string;
  value: string;
  next: Entry[];
}

function valueHistory(value: string, { opening, next }: ValueStart): History {
  const text = `key: ${value}`;
  const settled = settledBy(text);
  if (settled === null) return { shape: "not settled", text };
  return {
    shape: "frontmatter",
    opening,
    closing: FENCE,
    entries: [
      field(
        { key: "key", family: settled.family, kind: settled.family },
        text.split("\n"),
      ),
      ...next,
    ],
    ending: "body",
    body: ["Body."],
  };
}

exhaustiveSuite<History, ValueStart, string>(ORACLE, {
  starts: {
    "after its key": { opening: FENCE, value: "", next: [KEPT] },
    "alone, after a byte order mark": {
      opening: `\uFEFF${FENCE}`,
      value: "",
      next: [],
    },
    "in single quotes": { opening: FENCE, value: "'", next: [KEPT] },
    "in double quotes": { opening: FENCE, value: '"', next: [KEPT] },
    "in a literal block": { opening: FENCE, value: "|\n  ", next: [KEPT] },
    "in a folded block": { opening: FENCE, value: ">\n  ", next: [KEPT] },
    "below its key": { opening: FENCE, value: "\n  ", next: [KEPT] },
  },
  actions: CHARACTERS,
  history: ({ start, actions }) =>
    valueHistory([start.value, ...actions].join(""), start),
  admissible: null,
  state: null,
});
