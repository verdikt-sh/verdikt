import {
  type CommandCard,
  commandNameOf,
  everyPlacedCard,
  wordedCardsOf,
  type WordedCard,
} from "@repo/sdk/commands";

export interface CommandEntry {
  readonly name: string;
  readonly noun: string;
  readonly verb: string | null;
  readonly card: WordedCard;
  readonly table: string;
  readonly key: string;
}

interface NearestWord {
  readonly word: string;
  readonly distance: number;
}

const COMMAND_WORDS = 2;
const FARTHEST = 2;
const LETTERS_PER_TYPO = 3;

const SHARED_OPTION_NAMES = [
  "json",
  "help",
  "task",
  "session",
  "run",
  "organization",
  "watch",
  "wait",
  "timeout",
  "dry-run",
  "yes",
] as const;

function entriesOf(): CommandEntry[] {
  return everyPlacedCard().flatMap(({ table, key, card }) =>
    wordedCardsOf(card).map((worded) => {
      const name = commandNameOf(worded.command);
      const [noun = name, ...verb] = name.split(" ");
      return {
        name,
        noun,
        verb: verb.length === 0 ? null : verb.join(" "),
        card: worded,
        table,
        key,
      };
    }),
  );
}

export function distanceBetween(left: string, right: string): number {
  let before: number[] = [];
  let row = Array.from({ length: right.length + 1 }, (_, index) => index);
  for (const [at, letter] of [...left].entries()) {
    const next = [at + 1];
    for (const [index, other] of [...right].entries()) {
      const isSwapped =
        at > 0 &&
        index > 0 &&
        letter === right[index - 1] &&
        left[at - 1] === other;
      next.push(
        Math.min(
          (row[index + 1] ?? 0) + 1,
          (next[index] ?? 0) + 1,
          (row[index] ?? 0) + (letter === other ? 0 : 1),
          isSwapped ? (before[index - 1] ?? 0) + 1 : Infinity,
        ),
      );
    }
    before = row;
    row = next;
  }
  return row.at(-1) ?? 0;
}

export function nearestOf(
  word: string,
  among: Iterable<string>,
): string | null {
  let best: NearestWord | null = null;
  for (const candidate of among) {
    const distance =
      word !== "" && candidate.startsWith(word)
        ? 1
        : distanceBetween(word, candidate);
    const typos = Math.max(1, Math.floor(word.length / LETTERS_PER_TYPO));
    if (
      distance <= Math.min(FARTHEST, typos) &&
      (best === null || distance < best.distance)
    ) {
      best = { word: candidate, distance };
    }
  }
  return best?.word ?? null;
}

export class CommandTree {
  private readonly byName: ReadonlyMap<string, CommandEntry>;
  private readonly cards = new Map<string, CommandCard>();

  public readonly entries: readonly CommandEntry[] = entriesOf();
  public readonly nouns: readonly string[];

  public constructor() {
    this.byName = new Map(this.entries.map((entry) => [entry.name, entry]));
    this.nouns = [...new Set(this.entries.map(({ noun }) => noun))];
    for (const { table, key, card } of everyPlacedCard()) {
      this.cards.set(`${table}.${key}`, card);
    }
  }

  public named(name: string): CommandEntry | null {
    return this.byName.get(name) ?? null;
  }

  public cardAt(path: string): CommandCard | null {
    return this.cards.get(path) ?? null;
  }

  public passesWords([noun = "", verb = ""]: readonly string[]): boolean {
    return this.named(`${noun} ${verb}`)?.card.passes === true;
  }

  public ownWords(argv: readonly string[]): readonly string[] {
    const [noun = "", verb = ""] = argv;
    const card = this.named(`${noun} ${verb}`)?.card;
    if (card?.passes !== true) {
      return argv;
    }
    let at = COMMAND_WORDS;
    while (argv[at]?.startsWith("-") === true && argv[at] !== "--") {
      const option = argv[at]?.slice(2) ?? "";
      at += card.options?.[option]?.value === undefined ? 1 : 2;
    }
    return argv.slice(0, at + 1);
  }

  public verbsOf(noun: string): CommandEntry[] {
    return this.entries.filter((entry) => entry.noun === noun);
  }

  public optionNamesOf({ card }: CommandEntry): string[] {
    const own = Object.keys(card.options ?? {});
    const taken: readonly string[] = card.takes ?? [];
    const waits =
      taken.includes("wait") ||
      card.effect === "ask" ||
      card.asksWhen !== undefined;
    return [
      ...own,
      ...SHARED_OPTION_NAMES.filter(
        (name) =>
          name === "json" ||
          name === "help" ||
          name === "yes" ||
          taken.includes(name) ||
          (name === "timeout" && waits),
      ),
    ];
  }
}

export const COMMAND_TREE = new CommandTree();
