import { CommandMeanings } from "@repo/host/command/command-meanings";
import {
  type CommandRefusal,
  mistyped,
} from "@repo/host/command/command-refusal";
import {
  type CommandEntry,
  type CommandTree,
  nearestOf,
} from "@repo/host/command/command-tree";
import {
  ownObjectOf,
  placeholdersOf,
  usageOf,
} from "@repo/host/command/command-usage";

export type GivenWord = string | null | readonly string[];

export type GivenOption = string | boolean | null | readonly string[];

export interface SharedGiven {
  readonly json: boolean;
  readonly task: string | null;
  readonly session: string | null;
  readonly run: string | null;
  readonly organization: string | null;
  readonly watch: boolean;
  readonly wait: boolean;
  readonly timeoutMs: number | null;
  readonly dryRun: boolean;
  readonly yes: boolean;
}

export interface CommandLine {
  readonly entry: CommandEntry;
  readonly words: Readonly<Record<string, GivenWord>>;
  readonly options: Readonly<Record<string, GivenOption>>;
  readonly shared: SharedGiven;
  readonly ownObject: string | null;
  readonly given: number;
}

interface SplitOption {
  readonly name: string;
  readonly value: string;
  readonly usesNext: boolean;
}

interface Split {
  readonly words: string[];
  readonly options: Map<string, string[]>;
}

const LETTER_OPTION = /^-[a-z]$/iu;
const UNLISTED: ReadonlySet<string> = new Set(["help", "yes"]);
const FLAG = "";
const PIPED = "\u0000piped";
const TEXTS: ReadonlySet<string> = new Set([
  "prompt",
  "request",
  "text",
  "value",
]);
const LONGEST_WAIT_MS = 2 ** 31 - 1;
const VALUED_SHARED: ReadonlySet<string> = new Set([
  "task",
  "session",
  "run",
  "organization",
  "timeout",
]);
const DURATION = /^(\d+)(ms|s|m|h)?$/u;
const UNIT_MS: ReadonlyMap<string, number> = new Map([
  ["ms", 1],
  ["s", 1000],
  ["m", 60_000],
  ["h", 3_600_000],
]);

export function durationOf(text: string): number | null {
  const [, count, unit = "s"] = DURATION.exec(text) ?? [];
  return count === undefined
    ? null
    : Number(count) * (UNIT_MS.get(unit) ?? 1000);
}

function helpOf(entry: CommandEntry): string {
  return `verdikt help ${entry.name}`;
}

function exampleOf({ card }: CommandEntry): string {
  return card.examples?.[0] ?? card.example;
}

type Assigned = Pick<CommandLine, "words" | "ownObject">;

export function missingWord(
  entry: CommandEntry,
  given: number,
): CommandRefusal {
  const required = placeholdersOf(entry.card.command).filter(
    ({ optional }) => !optional,
  );
  return mistyped(
    `"${entry.name}" needs <${required[given]?.name ?? ""}>. Usage: verdikt ${usageOf(entry.card)}`,
    helpOf(entry),
  );
}

export class CommandLineReader {
  private readonly meanings: CommandMeanings;

  public constructor(private readonly tree: CommandTree) {
    this.meanings = new CommandMeanings(tree);
  }

  public read(
    argv: readonly string[],
    stdin: string | null = null,
  ): CommandLine {
    const { entry, rest } = this.entryOf(argv);
    const split = this.split(entry, rest);
    const shared = this.sharedOf(entry, split.options);
    return {
      entry,
      shared,
      options: this.ownOptions(entry, split.options),
      given: split.words.length,
      ...this.withPiped(entry, {
        assigned: this.assigned(entry, split.words),
        stdin,
      }),
    };
  }

  private withPiped(
    entry: CommandEntry,
    { assigned, stdin }: { assigned: Assigned; stdin: string | null },
  ): Assigned {
    const words = Object.entries(assigned.words).map(
      ([name, word]): [string, GivenWord] => {
        const isPiped = Array.isArray(word)
          ? word.includes(PIPED)
          : word === PIPED;
        if (!isPiped) {
          return [name, word];
        }
        if (!TEXTS.has(name)) {
          throw mistyped(
            `"-" stands for the standard input, and <${name}> does not take it.`,
            helpOf(entry),
          );
        }
        const text = stdin?.replace(/\r?\n$/u, "") ?? "";
        if (text === "") {
          throw mistyped(
            `"-" stands for the standard input, and nothing came on it.`,
            helpOf(entry),
          );
        }
        return [name, text];
      },
    );
    return { ...assigned, words: Object.fromEntries(words) };
  }

  private entryOf(argv: readonly string[]): {
    entry: CommandEntry;
    rest: readonly string[];
  } {
    const [noun = "", verb = ""] = argv;
    const two = this.tree.named(`${noun} ${verb}`);
    if (two !== null) {
      return { entry: two, rest: argv.slice(2) };
    }
    const one = this.tree.named(noun);
    if (one !== null) {
      return { entry: one, rest: argv.slice(1) };
    }
    throw this.unknown(noun, verb.startsWith("-") ? "" : verb);
  }

  private unknown(noun: string, verb: string): CommandRefusal {
    const isNoun = this.tree.nouns.includes(noun);
    if (isNoun && verb === "") {
      return mistyped(`Say what to do with "${noun}".`, `verdikt help ${noun}`);
    }
    const said = isNoun
      ? `"${noun}" has no "${verb}".`
      : `There is no command "${[noun, verb].join(" ").trim()}".`;
    const meant = this.meanings.meant(noun, verb);
    if (meant === null) {
      return mistyped(said, isNoun ? `verdikt help ${noun}` : "verdikt help");
    }
    if ("noun" in meant && meant.noun === noun) {
      return mistyped(
        `${said} It has: ${this.verbsOf(noun).join(", ")}.`,
        `verdikt help ${noun}`,
      );
    }
    return "noun" in meant
      ? mistyped(
          `${said} Did you mean "${meant.noun}"?`,
          `verdikt help ${meant.noun}`,
        )
      : mistyped(
          `${said} ${meant.isSure ? "That is" : "Did you mean"} "${meant.entry.name}"${meant.isSure ? `: ${exampleOf(meant.entry)}` : "?"}`,
          `verdikt help ${meant.entry.name}`,
        );
  }

  private verbsOf(noun: string): string[] {
    return this.tree.verbsOf(noun).flatMap(({ verb }) => verb ?? []);
  }

  private split(entry: CommandEntry, rest: readonly string[]): Split {
    const words: string[] = [];
    const options = new Map<string, string[]>();
    for (let at = 0; at < rest.length; at += 1) {
      const word = rest[at] ?? "";
      if (word === "--") {
        words.push(...rest.slice(at + 1));
        break;
      }
      if (LETTER_OPTION.test(word)) {
        throw this.unknownOption(entry, word);
      }
      if (!word.startsWith("--")) {
        words.push(word === "-" ? PIPED : word);
        if (entry.card.passes === true) {
          words.push(...rest.slice(at + 1));
          break;
        }
        continue;
      }
      const { name, value, usesNext } = this.optionIn(entry, {
        word,
        next: rest[at + 1] ?? null,
      });
      at += usesNext ? 1 : 0;
      const given = options.get(name) ?? [];
      if (given.length > 0 && entry.card.options?.[name]?.many !== true) {
        throw mistyped(`--${name} was given twice.`, helpOf(entry));
      }
      options.set(name, [...given, value]);
    }
    return { words, options };
  }

  private optionIn(
    entry: CommandEntry,
    { word, next }: { word: string; next: string | null },
  ): SplitOption {
    const known = this.tree.optionNamesOf(entry);
    const equals = word.indexOf("=");
    const name = word.slice(2, equals === -1 ? undefined : equals);
    if (!known.includes(name)) {
      throw this.unknownOption(entry, `--${name}`);
    }
    const inline = equals === -1 ? null : word.slice(equals + 1);
    if (!this.takesValue(entry, name)) {
      if (inline !== null) {
        throw mistyped(`--${name} takes no value.`, helpOf(entry));
      }
      return { name, value: FLAG, usesNext: false };
    }
    const value = inline ?? next;
    if (value === null || (inline === null && value === "--")) {
      throw mistyped(`--${name} needs a value.`, helpOf(entry));
    }
    return { name, value, usesNext: inline === null };
  }

  private unknownOption(entry: CommandEntry, word: string): CommandRefusal {
    const said = `"${entry.name}" does not take ${word}.`;
    const name = word.replace(/^-+/u, "");
    const known = this.tree.optionNamesOf(entry);
    const near = nearestOf(name, known);
    if (near !== null) {
      return mistyped(`${said} Did you mean --${near}?`, helpOf(entry));
    }
    const sibling = this.tree
      .verbsOf(entry.noun)
      .find(
        (other) =>
          other.name.startsWith(`${entry.name}-`) &&
          (other.name.endsWith(`-${name}`) ||
            this.tree.optionNamesOf(other).includes(name)),
      );
    return sibling === undefined
      ? mistyped(
          `${said} It takes: ${known
            .filter((one) => !UNLISTED.has(one))
            .map((one) => `--${one}`)
            .join(", ")}.`,
          helpOf(entry),
        )
      : mistyped(`${said} "${sibling.name}" does.`, helpOf(sibling));
  }

  private takesValue({ card }: CommandEntry, name: string): boolean {
    const own = card.options?.[name] ?? null;
    return own === null ? VALUED_SHARED.has(name) : own.value !== undefined;
  }

  private sharedOf(
    entry: CommandEntry,
    options: ReadonlyMap<string, readonly string[]>,
  ): SharedGiven {
    const own = entry.card.options ?? {};
    const given = (name: string): string | null =>
      name in own ? null : (options.get(name)?.[0] ?? null);
    const flagged = (name: string): boolean => given(name) !== null;
    const timeout = given("timeout");
    const timeoutMs = timeout === null ? null : durationOf(timeout);
    if (timeout !== null && timeoutMs === null) {
      throw mistyped(
        "--timeout takes a duration, such as 90s or 30m.",
        helpOf(entry),
      );
    }
    if (timeoutMs !== null && timeoutMs > LONGEST_WAIT_MS) {
      throw mistyped("--timeout goes up to 596h.", helpOf(entry));
    }
    const isForWait =
      (entry.card.takes ?? []).some((name) => name === "wait") &&
      entry.card.effect !== "ask";
    if (timeout !== null && isForWait && !flagged("wait")) {
      throw mistyped("--timeout goes with --wait.", helpOf(entry));
    }
    return {
      json: flagged("json"),
      task: given("task"),
      session: given("session"),
      run: given("run"),
      organization: given("organization"),
      watch: flagged("watch"),
      wait: flagged("wait"),
      timeoutMs,
      dryRun: flagged("dry-run"),
      yes: flagged("yes"),
    };
  }

  private ownOptions(
    { card }: CommandEntry,
    options: ReadonlyMap<string, readonly string[]>,
  ): Record<string, GivenOption> {
    return Object.fromEntries(
      Object.entries(card.options ?? {}).map(
        ([name, option]): [string, GivenOption] => {
          const given = options.get(name) ?? [];
          if (option.many === true) {
            return [name, given];
          }
          return [
            name,
            option.value === undefined ? given.length > 0 : (given[0] ?? null),
          ];
        },
      ),
    );
  }

  private assigned(entry: CommandEntry, given: readonly string[]): Assigned {
    const places = placeholdersOf(entry.card.command);
    const required = places.filter(({ optional }) => !optional);
    const ownObject =
      given.length === required.length - 1 ? ownObjectOf(entry.card) : null;
    if (given.length < required.length && ownObject === null) {
      throw missingWord(entry, given.length);
    }
    const left = [...given];
    const words: Record<string, GivenWord> = {};
    let requiredLeft = required.length - (ownObject === null ? 0 : 1);
    for (const { name, many, optional } of places) {
      if (name === ownObject) {
        words[name] = many ? [] : "";
        continue;
      }
      requiredLeft -= optional ? 0 : 1;
      const spare = Math.max(0, left.length - Math.max(0, requiredLeft));
      if (many) {
        words[name] = left.splice(0, spare);
      } else {
        words[name] = spare > 0 ? (left.shift() ?? null) : null;
      }
    }
    if (left.length > 0 && entry.card.options?.stdin !== undefined) {
      throw mistyped(
        "The value is never typed on the line, where others could read it. Leave it out: Verdikt asks for it apart, or reads it from the standard input with --stdin.",
        helpOf(entry),
      );
    }
    if (left.length > 0) {
      throw mistyped(
        `"${left[0] ?? ""}" is one word too many. Put quotes around a text with spaces.`,
        helpOf(entry),
      );
    }
    return { words, ownObject };
  }
}
