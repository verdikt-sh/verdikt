import { spawnSync } from "node:child_process";

import { MACOS_CATALOG } from "@repo/core/modules/open-in/domain/open-in/open-in.catalog";
import { OpenInLaunchDomainService } from "@repo/core/modules/open-in/domain/services/open-in-launch/open-in-launch.domain-service";
import {
  type Driver,
  type Observation,
  type Oracle,
  oracleSuite,
} from "@repo/core/test-utils/oracle";
import { exhaustiveSuite } from "@repo/core/test-utils/oracle-exhaustive-suite";
import * as fc from "fast-check";

interface PathPiece {
  kind: "path";
}

interface TextPiece {
  kind: "text";
  text: string;
}

interface Substitution {
  kind: "substitution";
  form: "$(" | "`";
  escapesQuotes: boolean;
  word: Piece[];
  comment: string;
}

type Piece =
  | PathPiece
  | TextPiece
  | { kind: "escaped"; char: string }
  | { kind: "single"; pieces: (PathPiece | TextPiece)[] }
  | { kind: "double"; pieces: (PathPiece | TextPiece | Substitution)[] };

interface History {
  path: string;
  words: Piece[][];
  subshell: boolean;
}

const PLACEHOLDER = "{path}";
const SHELL = "/bin/sh";
const PRINT_WORDS = String.raw`printf '%s\0' `;

const path: fc.Arbitrary<string> = fc
  .array(
    fc.constantFrom(
      "a",
      "é",
      " ",
      "  ",
      "'",
      '"',
      "$HOME",
      "$(echo x)",
      "`echo x`",
      "\\",
      "*",
      ";",
      "&",
      ")",
      "{path}",
      "$&",
    ),
    { minLength: 1, maxLength: 6 },
  )
  .map((parts) => `/w/${parts.join("")}`);

const pathPiece = fc.constant<PathPiece>({ kind: "path" });

function textOf(...texts: string[]): fc.Arbitrary<TextPiece> {
  return fc.record({
    kind: fc.constant("text" as const),
    text: fc.constantFrom(...texts),
  });
}

const plain = textOf("a", "--folder=", "b/c");
const spaced = textOf("a", " b ", "_c", ":h", "[1]", "(c)", ")", "#");
const escaped = fc.record({
  kind: fc.constant("escaped" as const),
  char: fc.constantFrom('"', "'", "`", " ", "(", "$"),
});
const single = fc.record({
  kind: fc.constant("single" as const),
  pieces: fc.array(fc.oneof(pathPiece, spaced), { maxLength: 3 }),
});
const flatDouble = fc.record({
  kind: fc.constant("double" as const),
  pieces: fc.array(fc.oneof(pathPiece, spaced), { maxLength: 3 }),
});
const comment = fc.oneof(
  { weight: 3, arbitrary: fc.constant("") },
  { weight: 1, arbitrary: fc.constantFrom(" # its )\n", " # a#b {path}\n") },
);

function substitutionOf(word: fc.Arbitrary<Piece>): fc.Arbitrary<Substitution> {
  return fc.record({
    kind: fc.constant("substitution" as const),
    form: fc.constantFrom("$(" as const, "`" as const),
    escapesQuotes: fc.boolean(),
    word: fc.array(word, { minLength: 1, maxLength: 3 }),
    comment,
  });
}

const flatWord = fc.oneof(pathPiece, plain, escaped, single, flatDouble);
const nestedDouble = fc.record({
  kind: fc.constant("double" as const),
  pieces: fc.array(fc.oneof(pathPiece, spaced, substitutionOf(flatWord)), {
    minLength: 1,
    maxLength: 2,
  }),
});
const substitution = substitutionOf(
  fc.oneof(
    { weight: 3, arbitrary: flatWord },
    { weight: 1, arbitrary: nestedDouble },
  ),
);
const double = fc.record({
  kind: fc.constant("double" as const),
  pieces: fc.array(fc.oneof(pathPiece, spaced, substitution), {
    maxLength: 3,
  }),
});

function everyPiece(
  pieces: readonly (Piece | Substitution)[],
): (Piece | Substitution)[] {
  return pieces.flatMap((piece) => {
    if (piece.kind === "substitution")
      return [piece, ...everyPiece(piece.word)];
    return "pieces" in piece ? [piece, ...everyPiece(piece.pieces)] : [piece];
  });
}

function isReadByBash3({ words }: History): boolean {
  const pieces = words.flatMap(everyPiece);
  return (
    pieces.every(({ kind }) => kind !== "escaped") ||
    pieces.every(
      (piece) => piece.kind !== "substitution" || piece.comment === "",
    )
  );
}

const histories: fc.Arbitrary<History> = fc
  .record({
    path,
    words: fc.array(
      fc.array(fc.oneof(pathPiece, plain, escaped, single, double), {
        minLength: 1,
        maxLength: 4,
      }),
      { minLength: 1, maxLength: 3 },
    ),
    subshell: fc.boolean(),
  })
  .filter(isReadByBash3);

function substitutionText({
  form,
  escapesQuotes,
  word,
  comment: after,
}: Substitution): string {
  const inside = `printf %s ${written(word)}${after}`;
  if (form === "$(") return `$(${inside})`;
  const escapes = escapesQuotes ? /[\\`"]/gu : /[\\`]/gu;
  return `\`${inside.replaceAll(escapes, String.raw`\$&`)}\``;
}

function written(pieces: readonly (Piece | Substitution)[]): string {
  return pieces
    .map((piece) => {
      switch (piece.kind) {
        case "path":
          return PLACEHOLDER;
        case "text":
          return piece.text;
        case "escaped":
          return `\\${piece.char}`;
        case "single":
          return `'${written(piece.pieces)}'`;
        case "double":
          return `"${written(piece.pieces)}"`;
        case "substitution":
          break;
      }
      return substitutionText(piece);
    })
    .join("");
}

function read(
  pieces: readonly (Piece | Substitution)[],
  opened: string,
): string {
  return pieces
    .map((piece) => {
      switch (piece.kind) {
        case "path":
          return opened;
        case "text":
          return piece.text;
        case "escaped":
          return piece.char;
        case "single":
        case "double":
          return read(piece.pieces, opened);
        case "substitution":
          break;
      }
      return read(piece.word, opened);
    })
    .join("");
}

function commandOf({ words, subshell }: History): string {
  const printed = `${PRINT_WORDS}${words.map(written).join(" ")}`;
  return subshell ? `(${printed})` : printed;
}

function holdsPath(pieces: readonly { kind: string }[]): boolean {
  return pieces.some(({ kind }) => kind === "path");
}

function statesOfPiece(piece: Piece): string[] {
  if (piece.kind === "path") return ["outside quotes"];
  if (piece.kind === "single") {
    return holdsPath(piece.pieces) ? ["inside single quotes"] : [];
  }
  if (piece.kind !== "double") return [];
  const substitutions = piece.pieces.filter(
    (inner) => inner.kind === "substitution",
  );
  const words = substitutions.map(({ word }) => word);
  return [
    ...(holdsPath(piece.pieces) ? ["inside double quotes"] : []),
    ...(words.some(holdsPath) ? ["bare in a quoted substitution"] : []),
    ...(words
      .flat()
      .some((inner) => inner.kind === "double" && holdsPath(inner.pieces))
      ? ["quoted in a quoted substitution"]
      : []),
    ...(substitutions.some(
      ({ form, escapesQuotes, word }) =>
        form === "`" &&
        escapesQuotes &&
        word.some(
          (inner) => inner.kind === "double" && holdsPath(inner.pieces),
        ),
    )
      ? ["in escaped quotes in backticks"]
      : []),
    ...(words
      .flat()
      .some(
        (inner) =>
          inner.kind === "double" &&
          inner.pieces.some(
            (deep) => deep.kind === "substitution" && holdsPath(deep.word),
          ),
      )
      ? ["in a substitution of a substitution"]
      : []),
    ...(substitutions.some(({ comment: after }) => after !== "")
      ? ["after a comment"]
      : []),
  ];
}

function statesOf({ words, subshell }: History): string[] {
  const states = words.flat().flatMap(statesOfPiece);
  return [
    ...(states.length === 0 ? ["no path"] : states),
    ...(subshell ? ["in a subshell"] : []),
  ];
}

function driverWith(planned: (command: string) => string): Driver<History> {
  return (history, observe) => {
    const ran = spawnSync(SHELL, ["-c", planned(commandOf(history))], {
      env: { VERDIKT_OPEN_PATH: history.path },
      encoding: "utf8",
    });
    observe("words", ran.stdout.split("\0").slice(0, -1));
    observe("exit", ran.status);
  };
}

const launch = new OpenInLaunchDomainService(MACOS_CATALOG);

function plannedText(command: string): string {
  const [text = ""] = launch.plan({
    target: { id: "c1", kind: "command", name: "mine", command },
    path: "/unused",
    worktree: "/unused",
  }).args;
  return text;
}

const ORACLE: Oracle<History> = {
  name: "the path of a custom command, as a real shell reads it",
  owns: [
    "packages/core/src/modules/open-in/domain/services/open-in-launch/open-in-launch.domain-service.ts",
  ],
  laws: [
    {
      id: "one-word-whatever-its-quoting",
      statement:
        "each {path} reaches the program as the exact path, in the one word it was written in, and nothing in the path runs",
      authority:
        'ADR-0062: "a read of the variable that stays one word whatever its quoting", "is never read as shell text"',
    },
  ],
  limits:
    "Reads through /bin/sh alone: fish, whose single quotes know escapes, is out of reach, as are here-documents, a quote in a comment of $(...) or an escaped one beside any comment, which bash 3.2, the /bin/sh of macOS, does not always parse, $'...' and case patterns inside a substitution.",
  checkpoints: {
    words: "one-word-whatever-its-quoting",
    exit: "one-word-whatever-its-quoting",
  },
  histories,
  constructed: {
    "the name of a folder with a space, for a tmux window": {
      path: "/w/My Project/a*b",
      words: [
        [
          {
            kind: "double",
            pieces: [
              {
                kind: "substitution",
                form: "$(",
                escapesQuotes: false,
                comment: "",
                word: [{ kind: "double", pieces: [{ kind: "path" }] }],
              },
            ],
          },
        ],
        [{ kind: "path" }],
      ],
      subshell: false,
    },
    "the name of a folder in backticks, with escaped quotes": {
      path: "/w/My Project/a  b",
      words: [
        [
          {
            kind: "double",
            pieces: [
              {
                kind: "substitution",
                form: "`",
                escapesQuotes: true,
                comment: " # its )\n",
                word: [{ kind: "double", pieces: [{ kind: "path" }] }],
              },
            ],
          },
        ],
        [{ kind: "path" }],
      ],
      subshell: false,
    },
  },
  model: (history): Observation[] => [
    {
      checkpoint: "words",
      value: history.words.map((word) => read(word, history.path)),
    },
    { checkpoint: "exit", value: 0 },
  ],
  driver: driverWith(plannedText),
  reach: {
    states: [
      "outside quotes",
      "inside single quotes",
      "inside double quotes",
      "bare in a quoted substitution",
      "quoted in a quoted substitution",
      "in escaped quotes in backticks",
      "in a substitution of a substitution",
      "after a comment",
      "in a subshell",
      "no path",
    ],
    classify: statesOf,
  },
  calibrations: [
    {
      name: "a path read without quotes",
      laws: ["one-word-whatever-its-quoting"],
      driver: driverWith((command) =>
        command.replaceAll(PLACEHOLDER, () => "$VERDIKT_OPEN_PATH"),
      ),
    },
  ],
};

oracleSuite(ORACLE, { runs: 80 });

type Joined = { opens: "a word" | null; piece: Piece };

const PATH_PIECE: PathPiece = { kind: "path" };

function quoted(...pieces: (PathPiece | Substitution | string)[]): Piece {
  return {
    kind: "double",
    pieces: pieces.map((piece) =>
      typeof piece === "string" ? { kind: "text", text: piece } : piece,
    ),
  };
}

function singleQuoted(...pieces: (PathPiece | string)[]): Piece {
  return {
    kind: "single",
    pieces: pieces.map((piece) =>
      typeof piece === "string" ? { kind: "text", text: piece } : piece,
    ),
  };
}

function substituted(
  word: Piece[],
  change: Partial<Substitution> = {},
): Substitution {
  return {
    kind: "substitution",
    form: "$(",
    escapesQuotes: false,
    word,
    comment: "",
    ...change,
  };
}

const PIECES: Readonly<Record<string, Piece>> = {
  "the path": PATH_PIECE,
  "a letter": { kind: "text", text: "a" },
  "an escaped double quote": { kind: "escaped", char: '"' },
  "an escaped single quote": { kind: "escaped", char: "'" },
  "an escaped backtick": { kind: "escaped", char: "`" },
  "an escaped dollar": { kind: "escaped", char: "$" },
  "the path in single quotes": singleQuoted(PATH_PIECE),
  "a parenthesis and the path in single quotes": singleQuoted(")", PATH_PIECE),
  "the path in double quotes": quoted(PATH_PIECE),
  "the path before a letter in double quotes": quoted(PATH_PIECE, "_c"),
  "the path before an index in double quotes": quoted(PATH_PIECE, "[1]"),
  "the path before a modifier in double quotes": quoted(PATH_PIECE, ":h"),
  "a hash and the path in double quotes": quoted("#", PATH_PIECE),
  "the path bare in $()": quoted(substituted([PATH_PIECE])),
  "the path quoted in $()": quoted(substituted([quoted(PATH_PIECE)])),
  "the path single-quoted in $()": quoted(
    substituted([singleQuoted(PATH_PIECE)]),
  ),
  "the path after $()": quoted(
    substituted([{ kind: "text", text: "a" }]),
    PATH_PIECE,
  ),
  "the path in $() with a comment": quoted(
    substituted([PATH_PIECE], { comment: " # its )\n" }),
  ),
  "the path bare in backticks": quoted(
    substituted([PATH_PIECE], { form: "`" }),
  ),
  "the path quoted in backticks": quoted(
    substituted([quoted(PATH_PIECE)], { form: "`" }),
  ),
  "the path quoted in backticks, its quotes escaped": quoted(
    substituted([quoted(PATH_PIECE)], { form: "`", escapesQuotes: true }),
  ),
  "the path in $() in backticks": quoted(
    substituted([quoted(substituted([quoted(PATH_PIECE)]))], { form: "`" }),
  ),
};

function joinedBy(words: Piece[][], { opens, piece }: Joined): Piece[][] {
  const last = words.at(-1) ?? [];
  return opens === null
    ? [...words.slice(0, -1), [...last, piece]]
    : [...words, [piece]];
}

const EVERY_CHARACTER_THE_SHELL_READS =
  "/w/a  $HOME$(echo x)`echo x`'\"\\*;&){path}$&";

exhaustiveSuite<History, History, Joined>(ORACLE, {
  starts: {
    "the path": {
      path: EVERY_CHARACTER_THE_SHELL_READS,
      words: [[PATH_PIECE]],
      subshell: false,
    },
    "a letter in a subshell": {
      path: EVERY_CHARACTER_THE_SHELL_READS,
      words: [[{ kind: "text", text: "a" }]],
      subshell: true,
    },
  },
  actions: Object.fromEntries(
    Object.entries(PIECES).flatMap(([name, piece]): [string, Joined][] => [
      [`${name}, joined`, { opens: null, piece }],
      [`${name}, in a word of its own`, { opens: "a word", piece }],
    ]),
  ),
  history: ({ start, actions }) => ({
    ...start,
    words: actions.reduce(joinedBy, start.words),
  }),
  admissible: ({ start, actions }) =>
    isReadByBash3({ ...start, words: actions.reduce(joinedBy, start.words) }),
  state: null,
});
