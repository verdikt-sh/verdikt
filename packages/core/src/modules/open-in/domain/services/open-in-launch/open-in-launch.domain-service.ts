import { dirname } from "node:path";

import { Inject, Injectable } from "@nestjs/common";
import {
  DEFAULT_APP,
  OPEN_IN_CATALOG,
} from "@repo/core/modules/open-in/domain/open-in/open-in.catalog";
import {
  OpenInAppMissingException,
  OpenInCommandFailedException,
} from "@repo/core/modules/open-in/domain/open-in/open-in.exceptions";
import type {
  LaunchOutcome,
  LaunchPlan,
  LaunchTarget,
  OpenInCatalog,
} from "@repo/core/modules/open-in/domain/open-in/open-in.types";

const PLACEHOLDER = "{path}";
const PATH_VARIABLE = "VERDIKT_OPEN_PATH";
const EXTENDS_THE_VARIABLE = /^[\w[:]/u;
const COMMAND_NOT_FOUND = 127;

type Quoting = "none" | "double" | "single";

interface ShellContext {
  quoting: Quoting;
  closing: { text: string; startsWord: boolean } | null;
  outer: ShellContext | null;
}

interface ShellChar {
  char: string;
  written: string;
}

interface ShellSource {
  chars: readonly ShellChar[];
  plain: string;
  escaped: (text: string) => string;
}

interface ShellPlace {
  index: number;
  context: ShellContext;
  startsWord: boolean;
}

interface ShellStep {
  length: number;
  text: string | null;
  context: ShellContext;
  startsWord: boolean;
}

type ShellReader = (source: ShellSource, place: ShellPlace) => ShellStep | null;

const QUOTING_OPENED_BY: Readonly<Record<string, Quoting>> = {
  '"': "double",
  "'": "single",
};

const PATH_READ: Readonly<Record<Quoting, string>> = {
  none: `"$${PATH_VARIABLE}"`,
  double: `$${PATH_VARIABLE}`,
  single: `'"$${PATH_VARIABLE}"'`,
};

const WORD_BREAK = /^[\s;&|<>()]/u;
const ESCAPED_IN_BACKTICKS = /[\\`]/gu;
const ESCAPED_IN_QUOTED_BACKTICKS = /[\\`"]/gu;

const readPath: ShellReader = ({ plain, escaped }, { index, context }) => {
  if (!plain.startsWith(PLACEHOLDER, index)) {
    return null;
  }
  const isExtended =
    context.quoting === "double" &&
    EXTENDS_THE_VARIABLE.test(plain.charAt(index + PLACEHOLDER.length));
  return {
    length: PLACEHOLDER.length,
    text: escaped(
      isExtended ? `"${PATH_READ.none}"` : PATH_READ[context.quoting],
    ),
    context,
    startsWord: false,
  };
};

const readEscape: ShellReader = ({ plain }, { index, context }) =>
  plain.charAt(index) === "\\" && context.quoting !== "single"
    ? { length: 2, text: null, context, startsWord: false }
    : null;

const readComment: ShellReader = (
  { plain },
  { index, context, startsWord },
) => {
  if (
    plain.charAt(index) !== "#" ||
    context.quoting !== "none" ||
    !startsWord
  ) {
    return null;
  }
  const end = plain.indexOf("\n", index);
  return {
    length: (end === -1 ? plain.length : end) - index,
    text: null,
    context,
    startsWord: true,
  };
};

function endOfBackticks(plain: string, start: number): number {
  let index = start;
  while (index < plain.length && plain.charAt(index) !== "`") {
    index += plain.charAt(index) === "\\" ? 2 : 1;
  }
  return Math.min(index, plain.length);
}

function withoutEscapes(
  chars: readonly ShellChar[],
  isQuoted: boolean,
): ShellChar[] {
  const unescaped: ShellChar[] = [];
  let escape: ShellChar | null = null;
  for (const next of chars) {
    const isRead =
      escape !== null &&
      ("\\$`".includes(next.char) || (isQuoted && next.char === '"'));
    if (escape !== null) {
      unescaped.push(
        ...(isRead
          ? [{ char: next.char, written: escape.written + next.written }]
          : [escape, next]),
      );
      escape = null;
    } else if (next.char === "\\") {
      escape = next;
    } else {
      unescaped.push(next);
    }
  }
  return escape === null ? unescaped : [...unescaped, escape];
}

function writtenOf(chars: readonly ShellChar[]): string {
  return chars.map(({ written }) => written).join("");
}

const readBackticks: ShellReader = (
  { chars, plain, escaped },
  { index, context },
) => {
  if (plain.charAt(index) !== "`" || context.quoting === "single") {
    return null;
  }
  const end = endOfBackticks(plain, index + 1);
  const isQuoted = context.quoting === "double";
  const read = readShell(
    withoutEscapes(chars.slice(index + 1, end), isQuoted),
    (text) =>
      escaped(
        text.replaceAll(
          isQuoted ? ESCAPED_IN_QUOTED_BACKTICKS : ESCAPED_IN_BACKTICKS,
          String.raw`\$&`,
        ),
      ),
  );
  return {
    length: end + 1 - index,
    text:
      writtenOf(chars.slice(index, index + 1)) +
      read +
      writtenOf(chars.slice(end, end + 1)),
    context,
    startsWord: false,
  };
};

const readClosing: ShellReader = ({ plain }, { index, context }) =>
  context.quoting === "none" &&
  context.closing?.text === plain.charAt(index) &&
  context.outer !== null
    ? {
        length: 1,
        text: null,
        context: context.outer,
        startsWord: context.closing.startsWord,
      }
    : null;

const readOpening: ShellReader = ({ plain }, { index, context }) => {
  const isSubstitution =
    context.quoting !== "single" && plain.startsWith("$(", index);
  const isSubshell = context.quoting === "none" && plain.charAt(index) === "(";
  return isSubstitution || isSubshell
    ? {
        length: isSubstitution ? 2 : 1,
        text: null,
        context: {
          quoting: "none",
          closing: { text: ")", startsWord: isSubshell },
          outer: context,
        },
        startsWord: true,
      }
    : null;
};

function nextQuoting(quoting: Quoting, char: string): Quoting {
  if (quoting === "none") {
    return QUOTING_OPENED_BY[char] ?? "none";
  }
  return QUOTING_OPENED_BY[char] === quoting ? "none" : quoting;
}

function readChar(
  { plain }: ShellSource,
  { index, context }: ShellPlace,
): ShellStep {
  const char = plain.charAt(index);
  return {
    length: 1,
    text: null,
    context: { ...context, quoting: nextQuoting(context.quoting, char) },
    startsWord: context.quoting === "none" && WORD_BREAK.test(char),
  };
}

const SHELL_READERS: readonly ShellReader[] = [
  readPath,
  readEscape,
  readComment,
  readBackticks,
  readClosing,
  readOpening,
];

function readShell(
  chars: readonly ShellChar[],
  escaped: (text: string) => string,
): string {
  const source: ShellSource = {
    chars,
    plain: chars.map(({ char }) => char).join(""),
    escaped,
  };
  let place: ShellPlace = {
    index: 0,
    context: { quoting: "none", closing: null, outer: null },
    startsWord: true,
  };
  let text = "";
  while (place.index < chars.length) {
    let step: ShellStep | null = null;
    for (const reader of SHELL_READERS) {
      step ??= reader(source, place);
    }
    step ??= readChar(source, place);
    const end = place.index + step.length;
    text += step.text ?? writtenOf(chars.slice(place.index, end));
    place = {
      index: end,
      context: step.context,
      startsWord: step.startsWord,
    };
  }
  return text;
}

@Injectable()
export class OpenInLaunchDomainService {
  public constructor(
    @Inject(OPEN_IN_CATALOG) private readonly catalog: OpenInCatalog,
  ) {}

  public plan({
    target,
    path,
    worktree,
  }: {
    target: LaunchTarget;
    path: string;
    worktree: string;
  }): LaunchPlan {
    if (target.kind === "command") {
      return this.shellPlan({
        target,
        command: target.command,
        path,
        worktree,
      });
    }
    if (target.command !== null) {
      return {
        itemId: target.id,
        program: "app",
        args: target.command
          .split(" ")
          .map((part) => part.replaceAll(PLACEHOLDER, () => path)),
        cwd: worktree,
        env: {},
      };
    }
    return {
      itemId: target.id,
      program: "open",
      args:
        target.kind === "finder" || target.bundleId === null
          ? [path]
          : ["-b", target.bundleId, path],
      cwd: "/",
      env: {},
    };
  }

  private shellPlan({
    target,
    command,
    path,
    worktree,
  }: {
    target: LaunchTarget;
    command: string;
    path: string;
    worktree: string;
  }): LaunchPlan {
    return {
      itemId: target.id,
      program: "shell",
      args: [
        readShell(
          command.split("").map((char) => ({ char, written: char })),
          (text) => text,
        ),
      ],
      cwd: worktree,
      env: { [PATH_VARIABLE]: path },
    };
  }

  public defaultAppPlan(path: string): LaunchPlan {
    return {
      itemId: DEFAULT_APP.id,
      program: "open",
      args: [path],
      cwd: "/",
      env: {},
    };
  }

  public revealPlan(path: string): LaunchPlan {
    return {
      itemId: this.catalog.fileManager.id,
      program: "open",
      args: this.catalog.reveal === "select" ? ["-R", path] : [dirname(path)],
      cwd: "/",
      env: {},
    };
  }

  public shown(target: LaunchTarget, shownPath: string): string {
    return target.kind === "command"
      ? target.command.replaceAll(PLACEHOLDER, () => shownPath)
      : shownPath;
  }

  public settle(target: LaunchTarget, outcome: LaunchOutcome): void {
    if (
      outcome.state === "running" ||
      (outcome.state === "exited" && outcome.code === 0)
    ) {
      return;
    }
    if (
      outcome.state === "missing" ||
      target.kind !== "command" ||
      outcome.code === COMMAND_NOT_FOUND
    ) {
      throw new OpenInAppMissingException(
        `${target.name} could not be opened`,
        { metadata: { itemId: target.id, outcome } },
      );
    }
    throw new OpenInCommandFailedException(`${target.name} exited in error`, {
      metadata: { itemId: target.id, code: outcome.code },
    });
  }
}
