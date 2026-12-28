import { type ColumnWay, tableMarks } from "@repo/host/command/command-layout";
import {
  type CommandEntry,
  type CommandTree,
  nearestOf,
} from "@repo/host/command/command-tree";
import { usageOf } from "@repo/host/command/command-usage";
import type { CommandErrorInput } from "@repo/host/command/command-voice";
import { COMMAND_NOUNS, type WordedCard } from "@repo/sdk/commands";

export interface HelpPage {
  readonly text: string;
  readonly commands: readonly CommandEntry[];
  readonly found: boolean;
}

export function unknownIn({ text }: HelpPage): CommandErrorInput {
  return {
    code: "COMMAND.MISTYPED",
    message: text.split("\n")[0] ?? "",
    help: "verdikt help",
  };
}

interface ScoredEntry {
  readonly entry: CommandEntry;
  readonly score: number;
}

interface KnownWords {
  readonly named: readonly string[];
  readonly also: readonly string[];
  readonly told: readonly string[];
  readonly isWhole: boolean;
}

interface WordHit {
  readonly word: string;
  readonly score: number;
  readonly isObject: boolean;
  readonly isAbout: boolean;
}

const FOUND_AT_MOST = 5;
const NAME_SCORE = 4;
const ALSO_SCORE = 3;
const HELP_SCORE = 1;
const WHOLE_SCORE = 6;
const EXACT_SCORE = 2;
const MAKES = "new";
const ORIGIN = "from";
const SAID_SCORE = 40;
const OBJECT_WEIGHT = 2;
const STEM = 4;
const INDENT = "  ";
const HIDDEN_NOUNS: ReadonlySet<string> = new Set(["help", "completion"]);
const SAME_WORDS: ReadonlyMap<string, string> = new Map([
  ["find", "search"],
  ["grep", "search"],
  ["look", "search"],
  ["create", "new"],
  ["make", "new"],
  ["start", "new"],
  ["launch", "new"],
  ["restart", "rerun"],
  ["retry", "rerun"],
  ["redo", "rerun"],
  ["org", "organization"],
  ["organisation", "organization"],
]);
const ALSO_MEANS: ReadonlyMap<string, string> = new Map([
  ["add", "new"],
  ["new", "add"],
]);
const ACTIONS: ReadonlySet<string> = new Set([
  "change",
  "delete",
  "get",
  "list",
  "new",
  "open",
  "publish",
  "read",
  "remove",
  "rerun",
  "set",
  "show",
  "stop",
  "write",
]);
const SMALL_WORDS: ReadonlySet<string> = new Set([
  "a",
  "an",
  "and",
  "be",
  "by",
  "can",
  "do",
  "does",
  "for",
  "from",
  "how",
  "i",
  "in",
  "is",
  "it",
  "its",
  "me",
  "my",
  "of",
  "on",
  "or",
  "somebody",
  "someone",
  "that",
  "the",
  "there",
  "this",
  "to",
  "until",
  "what",
  "when",
  "which",
  "who",
  "with",
]);

const SHARED_HELP: ReadonlyMap<string, readonly [string, string]> = new Map([
  [
    "task",
    [
      "--task <task>",
      "The task, your own or the one of this folder when left out",
    ],
  ],
  ["session", ["--session <session>", "The session, your own when left out"]],
  ["run", ["--run <run>", "The run, the latest of the task when left out"]],
  [
    "organization",
    ["--organization <name>", "The organization, the one shown when left out"],
  ],
  ["watch", ["--watch", "Keep printing as it changes"]],
  ["wait", ["--wait", "Wait for the end, up to --timeout <90s, 30m>"]],
  ["yes", ["--yes", "Say yes to what was shown, without the y/N question"]],
  ["dry-run", ["--dry-run", "Say what would happen, do nothing"]],
]);

const YES_ROW = [
  "--yes",
  "Do it without the y/N question, for a script. An agent is asked all the same",
] as const;

const COMMON_ROWS: ReadonlySet<string> = new Set([
  ...[...SHARED_HELP]
    .filter(([name]) => name !== "wait" && name !== "watch")
    .map(([, [usage]]) => usage),
  YES_ROW[0],
]);

const FIRST_PAGE_END = [
  "Next: verdikt help <word>, such as verdikt help comment",
  'Or say what you want: verdikt help "answer a comment"',
  "In a session, a command is about your own task unless you name another one.",
  "Deleting and approving put a question to the user first. --json gives data.",
];

const PIPED_TEXT = /<(?:prompt|request|text|value)>/u;
const PIPED_HELP =
  'A text can come from the standard input: write "-" in its place.';

function columns(rows: readonly (readonly string[])[]): string {
  const ways = (rows[0] ?? []).map((): ColumnWay => "folded");
  return tableMarks(
    rows.map(([first = "", ...rest]) => [`${INDENT}${first}`, ...rest]),
    ways,
  );
}

export function effectWords(card: WordedCard): string {
  if (card.effect === "read") {
    return "reads";
  }
  if (card.effect === "ask") {
    return "asks the user";
  }
  return card.asksWhen === undefined ? "acts" : "acts, may ask the user";
}

export function optionRowsOf(card: WordedCard): (readonly [string, string])[] {
  return [
    ...Object.entries(card.options ?? {}).map(
      ([name, { value, help }]) =>
        [`--${name}${value === undefined ? "" : ` <${value}>`}`, help] as const,
    ),
    ...(card.takes ?? []).flatMap((name) => {
      const row = SHARED_HELP.get(name);
      return row === undefined ? [] : [row];
    }),
    ...(card.asks === "cannot-undo" ? [YES_ROW] : []),
  ];
}

function lettersIn(text: string): string[] {
  return text
    .toLowerCase()
    .split(/[^a-z0-9]+/u)
    .filter((word) => word !== "");
}

function saidIn(text: string): string[] {
  return lettersIn(text).filter((word) => !SMALL_WORDS.has(word));
}

function sayingOf(text: string): string {
  return lettersIn(text)
    .filter((word) => word === ORIGIN || !SMALL_WORDS.has(word))
    .join(" ");
}

function wordsIn(text: string): string[] {
  return saidIn(text).map((word) => SAME_WORDS.get(word) ?? word);
}

function areAllIn(words: readonly string[], asked: readonly string[]): boolean {
  return (
    words.length > 0 &&
    words.every((word) => asked.some((one) => isSameWord(one, word)))
  );
}

function isSameWord(left: string, right: string): boolean {
  return (
    left === right ||
    (Math.min(left.length, right.length) >= STEM &&
      (left.startsWith(right) || right.startsWith(left)))
  );
}

function isIn(known: readonly string[], word: string): boolean {
  return known.some((one) => isSameWord(one, word));
}

function isElsewhere(hits: readonly WordHit[]): boolean {
  const objects = hits.filter(({ isObject }) => isObject);
  return (
    (objects.length > 0 && !objects.some(({ isAbout }) => isAbout)) ||
    hits.some(({ word, score }) => word === MAKES && score === 0)
  );
}

export class CommandHelp {
  public constructor(private readonly tree: CommandTree) {}

  public wordsAsked(given: readonly string[]): readonly string[] | null {
    const argv = this.tree.ownWords(given);
    const end = argv.indexOf("--");
    const said = end === -1 ? argv : argv.slice(0, end);
    if (said[0] === "help") {
      return said.slice(1).filter((word) => !word.startsWith("-"));
    }
    if (said.length === 0) {
      return [];
    }
    return said.includes("--help") || said.includes("-h")
      ? said.filter((word) => !word.startsWith("-")).slice(0, 2)
      : null;
  }

  public pageOf(words: readonly string[]): HelpPage {
    if (words.length === 0) {
      return this.firstPage();
    }
    const name = words.join(" ");
    const entry =
      this.tree.named(name) ??
      (words.length > 2 ? this.tree.named(words.slice(0, 2).join(" ")) : null);
    const verbs = this.tree.verbsOf(name);
    if (entry !== null && (verbs.length <= 1 || words.length > 1)) {
      return this.commandPage(entry);
    }
    return verbs.length > 0 ? this.nounPage(name, verbs) : this.search(name);
  }

  public firstPage(): HelpPage {
    return {
      found: true,
      commands: this.tree.entries,
      text: [
        "verdikt: everything the app does, as commands.",
        "",
        columns(
          COMMAND_NOUNS.map(({ nouns, does }) => [nouns.join(", "), does]),
        ),
        "",
        ...FIRST_PAGE_END,
      ].join("\n"),
    };
  }

  public nounPage(noun: string, verbs: readonly CommandEntry[]): HelpPage {
    const next = COMMAND_NOUNS.find(({ nouns }) => nouns.includes(noun))?.next;
    return {
      found: true,
      commands: verbs,
      text: [
        `verdikt ${noun}`,
        "",
        columns(
          verbs.map((one) => [
            usageOf(one.card),
            one.card.help,
            effectWords(one.card),
          ]),
        ),
        "",
        ...(next === undefined ? [] : [next]),
        `Next: verdikt help ${verbs[0]?.name ?? noun}`,
      ].join("\n"),
    };
  }

  public commandPage(entry: CommandEntry): HelpPage {
    const { card } = entry;
    const options = [
      ...optionRowsOf(card),
      ["--json", "Print data instead of text"],
    ];
    return {
      found: true,
      commands: [entry],
      text: [
        `verdikt ${usageOf(card)}`,
        `${card.help}. It ${effectWords(card)}.`,
        "",
        columns(options),
        "",
        ...(PIPED_TEXT.test(card.command) ? [PIPED_HELP] : []),
        ...[...new Set([card.example, ...(card.examples ?? [])])].map(
          (example) => `Example: ${example}`,
        ),
        ...(card.undo === undefined ? [] : [`Undo: verdikt ${card.undo}`]),
      ].join("\n"),
    };
  }

  public search(text: string): HelpPage {
    const words = wordsIn(text);
    const found = this.tree.entries
      .map((entry) => ({ entry, score: this.scoreOf(entry, { words, text }) }))
      .filter(({ entry, score }) => score > 0 && !HIDDEN_NOUNS.has(entry.noun))
      .toSorted((left, right) => right.score - left.score);
    if (found.length === 0) {
      return this.nothingFound(text);
    }
    const best = this.bestOf(found);
    return {
      found: true,
      commands: best,
      text: [
        columns(best.map(({ card }) => [usageOf(card), card.help])),
        "",
        `Next: verdikt help ${best[0]?.name ?? ""}`,
      ].join("\n"),
    };
  }

  private bestOf(found: readonly ScoredEntry[]): CommandEntry[] {
    const top = found[0]?.score ?? 0;
    return found
      .filter(({ score }) => score * 2 >= top)
      .slice(0, FOUND_AT_MOST)
      .map(({ entry }) => entry);
  }

  private nothingFound(text: string): HelpPage {
    const near = nearestOf(text, this.tree.nouns);
    const first = this.firstPage();
    return {
      found: false,
      commands: first.commands,
      text: [
        `No command matches "${text}".${near === null ? "" : ` Did you mean "${near}"?`}`,
        "",
        first.text,
      ].join("\n"),
    };
  }

  private scoreOf(
    { name, verb, card }: CommandEntry,
    { words, text }: { words: readonly string[]; text: string },
  ): number {
    const named = wordsIn(name);
    const known = this.knownOf(card, { named, words });
    const hits = words.map((word) => this.hitOf(word, known));
    if (words.length > 1 && isElsewhere(hits)) {
      return 0;
    }
    const saysVerb = text
      .toLowerCase()
      .split(/\s+/u)
      .some((word) => word === verb);
    const isSaid =
      words.length > 1 &&
      (card.also ?? []).some((way) => sayingOf(way) === sayingOf(text));
    return (
      hits.reduce((sum, { score }) => sum + score, 0) *
        hits.filter(({ score }) => score > 0).length +
      (known.isWhole ? WHOLE_SCORE : 0) +
      (saysVerb ? EXACT_SCORE : 0) +
      (isSaid ? SAID_SCORE : 0)
    );
  }

  private knownOf(
    card: WordedCard,
    { named, words }: { named: readonly string[]; words: readonly string[] },
  ): KnownWords {
    const ways = (card.also ?? []).map(wordsIn);
    const whole = ways.filter((way) => way.length > 1 && areAllIn(way, words));
    const alone = ways.filter((way) => way.length === 1);
    const options = optionRowsOf(card).filter(
      ([usage]) => !COMMON_ROWS.has(usage),
    );
    return {
      named,
      also: ways.flat(),
      told: [
        ...[...alone, ...whole].flat(),
        ...wordsIn(card.help),
        ...wordsIn(options.flat().join(" ")),
      ],
      isWhole: areAllIn(named, words) || whole.length > 0,
    };
  }

  private hitOf(word: string, { named, also, told }: KnownWords): WordHit {
    const isNamed =
      isIn(named, word) || named.includes(ALSO_MEANS.get(word) ?? word);
    const isAlso = isIn(also, word);
    const isTold = isIn(told, word);
    const isObject = !ACTIONS.has(word);
    const [score = 0] = [
      ...(isNamed ? [NAME_SCORE] : []),
      ...(isAlso ? [ALSO_SCORE] : []),
      ...(isTold ? [HELP_SCORE] : []),
    ];
    return {
      word,
      isObject,
      score: isObject ? score * OBJECT_WEIGHT : score,
      isAbout: isNamed || isTold || (isAlso && this.tree.nouns.includes(word)),
    };
  }
}
