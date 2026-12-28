import { linkTokenOf, REDACTED, redactText } from "@repo/logging/redact";

export type HiddenKind =
  | "secret"
  | "home"
  | "user"
  | "device"
  | "repo"
  | "remote"
  | "branch"
  | "title"
  | "member"
  | "organisation"
  | "email"
  | "path";

export interface KnownValue {
  readonly kind: HiddenKind;
  readonly value: string;
}

export interface HiddenValue {
  readonly kind: HiddenKind;
  readonly value: string | null;
}

export type TextKind = "words" | "generated";

export interface ScrubOptions {
  readonly text?: TextKind;
  readonly kept?: ReadonlySet<string>;
}

export interface Scrubbed {
  readonly text: string;
  readonly hidden: readonly HiddenValue[];
}

const LABELS: Record<HiddenKind, string> = {
  secret: REDACTED,
  home: "~",
  user: "[user]",
  device: "[device]",
  repo: "[repo]",
  remote: "[remote]",
  branch: "[branch]",
  title: "[title]",
  member: "[member]",
  organisation: "[organisation]",
  email: "[email]",
  path: "[path]",
};

const BRACKETED_LABELS = Object.values(LABELS).filter((label) =>
  label.startsWith("["),
);

const MIN_LENGTH = 3;

const IGNORED: ReadonlySet<string> = new Set([
  "main",
  "master",
  "develop",
  "dev",
  "trunk",
  "verdikt",
  "claude",
  "claude code",
  "codex",
  "grok",
  "github",
  "git",
]);

const VERSION_WORD = String.raw`\w+(?:-\w+)*`;

const FULL_VERSION = String.raw`\d+(?:\.\d+){2}(?:-${VERSION_WORD}(?:\.\d\w*(?:-\w+)*)*)?(?:\+${VERSION_WORD}(?:\.\d\w*(?:-\w+)*)*)?`;

const VERSION_OR_TAG = String.raw`(?:${FULL_VERSION}|\d+(?:\.\d+)?|\d+x|latest|next|beta|canary)(?![-+.]*[\p{L}\p{N}_])`;

const DOMAIN_LABEL = String.raw`[\p{L}\p{N}-]{1,63}`;

const WORD_OR_ADDRESS = new RegExp(
  String.raw`(?<user>[\p{L}\p{N}._%+-][\p{L}\p{N}.+_%'-]*)(?<host>@(?!${VERSION_OR_TAG})(?:${DOMAIN_LABEL}\.)*${DOMAIN_LABEL}(?::(?!\d)[\w./~-]+)?)?`,
  "giu",
);

const ENCODED_ADDRESS = new RegExp(
  String.raw`(?:(?<![\p{L}\p{N}._+%-])|(?<=%(?!2B)[\dA-F]{2}))(?<user>(?:[\p{L}\p{N}._+-]|%2B)+)%40(?!${VERSION_OR_TAG})(?:${DOMAIN_LABEL}\.)+\p{L}{2,63}(?![\p{L}\p{N}_])`,
  "giu",
);

const GIT_USER = "git";

const INVITATION_TOKEN = linkTokenOf("invite");

const HOME = String.raw`(?:~[\w.-]*|\$HOME|\$\{HOME\})`;

const SEPARATOR = String.raw`\\?\/`;

const PATH_START = String.raw`(?:${HOME}(?=${SEPARATOR})|(?=${SEPARATOR}[^\s\/\\][^\/\r\n]*\/))`;

const WRITTEN_PATH_START = String.raw`(?:${HOME}(?=${SEPARATOR})|(?=${SEPARATOR}[^\s\/\\](?:\\[^\/\r\n]|[^\s\/\\])*\\?\/))`;

const NO_PATH_BEFORE = String.raw`(?:(?<![\p{L}\p{N}_.$~\]\/\\%-])|(?<=file:\/\/[\w.-]{0,63})|(?<=:\/\/file)|(?<=\/@fs))`;

const HOME_PATH_START = `~(?=${SEPARATOR})`;

const DASHED_HOME_PATH = String.raw`~-(?=\p{L})[\p{L}\p{N}_.\[\]-]+`;

const QUOTED_PATH = String.raw`(?<=(['"\x60])(?:[\w.-]{1,32}[:=](?:\/\/)?)?)${PATH_START}${SEPARATOR}(?:(?!\1)[^\r\n])*(?=\1)`;

const WRITTEN_PATH = String.raw`(?:${NO_PATH_BEFORE}${WRITTEN_PATH_START}|${HOME_PATH_START})${SEPARATOR}(?:\\[^\r\n]|'(?=[\p{L}\p{N}])|[^\s'"\x60<>|\\])+`;

const ENCODED_PATH = String.raw`(?<![\w%])(?:~|(?=%2F[^%]+%2F))(?:%2F(?:[\w.~+@\[\]-]|%(?!2F)[\dA-F]{2})+)+`;

const WORDS_PATH = new RegExp(
  `${QUOTED_PATH}|${WRITTEN_PATH}|${ENCODED_PATH}|${DASHED_HOME_PATH}`,
  "giu",
);

const BRACKETED_PATH = String.raw`(?<=\()${PATH_START}[^)\r\n]*|(?<=\{)${PATH_START}[^}\r\n]*|(?<=\[)${PATH_START}[^\]\r\n]*`;

const REST_OF_LINE_PATH = String.raw`(?:${NO_PATH_BEFORE}${PATH_START}|${HOME_PATH_START})[^\r\n]*`;

const FILE_EXTENSION =
  "(?:[cm]?[jt]sx?|json[c5l]?|md|txt|csv|html?|css|ya?ml|toml|xml|svg|png|jpe?g|gif|webp|pdf|docx?|xlsx?|pptx?|zip|gz|log|db|sqlite|sql|sh|zsh|py|rb|go|rs|java|kt|swift|php|cs|cpp|env|lock|pem|key)";

const NO_NAME_BEFORE = String.raw`(?:(?<![\p{L}\p{N}_.@\/-])|(?<=\/@))`;

const FILE_NAME = String.raw`${NO_NAME_BEFORE}(?:[\p{L}\p{N}_.@-]+\/)*[\p{L}\p{N}_.@-]+\.${FILE_EXTENSION}(?![\p{L}\p{N}_])`;

const RELATIVE_PATH = String.raw`${NO_NAME_BEFORE}[\p{L}\p{N}_.@-]+(?:\/[\p{L}\p{N}_.@-]+){2,}`;

const GENERATED_PATH = new RegExp(
  `${QUOTED_PATH}|${BRACKETED_PATH}|${REST_OF_LINE_PATH}|${ENCODED_PATH}|${DASHED_HOME_PATH}|${FILE_NAME}|${RELATIVE_PATH}`,
  "giu",
);

const PATH_OF: Record<TextKind, RegExp> = {
  words: WORDS_PATH,
  generated: GENERATED_PATH,
};

const ENDING = /(?<![).,;:!?\]}])[).,;:!?\]}]+$/u;

const DOMAIN = /^(?:\.[a-z\d-]+)+/iu;

const ESCAPE_BEFORE =
  /(?:%[\da-f]{2}|\\[nrtbf]|\\u[\da-f]{4}|\p{Cc}\[[\d;]*[a-z])$/iu;

const LONGEST_ESCAPE = 16;

const WORD_CHARACTER = /[\p{L}\p{N}]/u;

type CandidatesByStart = ReadonlyMap<
  string,
  ReadonlyMap<number, ReadonlyMap<string, HiddenKind>>
>;

type HiddenList = {
  add(kind: HiddenKind, value: string | null): void;
  all(): readonly HiddenValue[];
};

export function scrub(
  text: string,
  known: readonly KnownValue[],
  { text: kind = "words", kept = new Set() }: ScrubOptions = {},
): Scrubbed {
  const hidden = newHiddenList();
  const composed = text.normalize("NFC");
  const redacted = redactText(composed.replaceAll(INVITATION_TOKEN, REDACTED));
  if (count(redacted, REDACTED) > count(composed, REDACTED)) {
    hidden.add("secret", null);
  }
  const scrubbed = hideKnownValues(redacted, { known, hidden })
    .replaceAll(WORD_OR_ADDRESS, (match, user: string, host?: string) => {
      if (host === undefined) {
        return match;
      }
      const ofGit = user === GIT_USER || match.includes("/");
      const address = ofGit ? match : (match.split(":", 1)[0] ?? match);
      hidden.add(ofGit ? "remote" : "email", address);
      return `${LABELS[ofGit ? "remote" : "email"]}${match.slice(address.length)}`;
    })
    .replaceAll(ENCODED_ADDRESS, (match, user: string) => {
      const label = user === GIT_USER ? "remote" : "email";
      hidden.add(label, match);
      return LABELS[label];
    })
    .replaceAll(PATH_OF[kind], (match) => {
      const path = kind === "words" ? pathOf(match) : match;
      if (kept.has(path)) {
        return match;
      }
      hidden.add("path", path);
      return `${LABELS.path}${match.slice(path.length)}`;
    });
  return { text: scrubbed, hidden: hidden.all() };
}

function pathOf(match: string): string {
  const ending = ENDING.exec(match)?.[0] ?? "";
  const path = match.slice(0, match.length - ending.length);
  const closes =
    (ending.startsWith("]") && count(path, "[") > count(path, "]")) ||
    (ending.startsWith(")") && count(path, "(") > count(path, ")"));
  return closes ? match.slice(0, path.length + 1) : path;
}

function newHiddenList(): HiddenList {
  const list = new Map<string, HiddenValue>();
  return {
    add: (kind, value) => {
      list.set(`${kind}:${value ?? ""}`, { kind, value });
    },
    all: () => [...list.values()],
  };
}

function count(text: string, part: string): number {
  return text.split(part).length - 1;
}

function hideKnownValues(
  text: string,
  { known, hidden }: { known: readonly KnownValue[]; hidden: HiddenList },
): string {
  const candidates = candidatesByStart(known);
  let scrubbed = "";
  let index = 0;
  while (index < text.length) {
    const label = labelAt(text, index);
    const found =
      label === null ? candidateAt(text, { index, candidates }) : null;
    if (found !== null) {
      const { kind, match } = found;
      hidden.add(kind, kind === "secret" ? null : match);
      scrubbed += LABELS[kind];
      index += match.length;
    } else {
      const kept = label ?? text.charAt(index);
      scrubbed += kept;
      index += kept.length;
    }
  }
  return scrubbed;
}

function candidatesByStart(known: readonly KnownValue[]): CandidatesByStart {
  const byStart = new Map<string, Map<number, Map<string, HiddenKind>>>();
  const longestFirst = known
    .map(({ kind, value }) => ({
      kind,
      value: value.toWellFormed().normalize("NFC").trim(),
    }))
    .filter(isWorthHiding)
    .flatMap(formsOf)
    .toSorted((one, other) => other.value.length - one.value.length);
  for (const { kind, value } of longestFirst) {
    const lowered = value.toLowerCase();
    const start = lowered.slice(0, MIN_LENGTH);
    const byLength =
      byStart.get(start) ?? new Map<number, Map<string, HiddenKind>>();
    const sameLength =
      byLength.get(value.length) ?? new Map<string, HiddenKind>();
    if (!sameLength.has(lowered)) {
      sameLength.set(lowered, kind);
    }
    byLength.set(value.length, sameLength);
    byStart.set(start, byLength);
  }
  return byStart;
}

function formsOf({ kind, value }: KnownValue): KnownValue[] {
  const escaped = JSON.stringify(value).slice(1, -1);
  const forms = [
    value,
    escaped,
    escaped.replaceAll("/", String.raw`\/`),
    [...escaped].map(unicodeEscapeOf).join(""),
    encodeURIComponent(value),
    encodeURI(value),
    encodeURIComponent(value).replaceAll("%20", "+"),
    value.replaceAll(/[^a-z\d]/giu, "-"),
  ];
  return [...new Set(forms)]
    .filter((form) => form === value || /(?:[\p{L}\p{N}].*){3}/u.test(form))
    .map((form) => ({ kind, value: form }));
}

function unicodeEscapeOf(character: string): string {
  return /[ -~]/u.test(character)
    ? character
    : character
        .split("")
        .map((unit) => `\\u${unit.charCodeAt(0).toString(16).padStart(4, "0")}`)
        .join("");
}

function matchAt(
  text: string,
  { index, length, kind }: { index: number; length: number; kind: HiddenKind },
): string {
  const end = index + length;
  const domain =
    kind === "device"
      ? (DOMAIN.exec(text.slice(end))?.[0].replace(/(?<!-)-+$/u, "") ?? "")
      : "";
  return text.slice(index, end) + domain;
}

function isWorthHiding({ value }: KnownValue): boolean {
  return value.length >= MIN_LENGTH && !IGNORED.has(value.toLowerCase());
}

function labelAt(text: string, index: number): string | null {
  if (text.charAt(index) !== "[") {
    return null;
  }
  return (
    BRACKETED_LABELS.find((label) => text.startsWith(label, index)) ?? null
  );
}

function candidateAt(
  text: string,
  { index, candidates }: { index: number; candidates: CandidatesByStart },
): { kind: HiddenKind; match: string } | null {
  const start = text.slice(index, index + MIN_LENGTH).toLowerCase();
  const byLength = candidates.get(start);
  if (byLength === undefined || cutsAWord(text, index)) {
    return null;
  }
  for (const [length, sameLength] of byLength) {
    const end = index + length;
    const kind = sameLength.get(text.slice(index, end).toLowerCase());
    if (kind !== undefined && !cutsAWord(text, end)) {
      return { kind, match: matchAt(text, { index, length, kind }) };
    }
  }
  return null;
}

function cutsAWord(text: string, index: number): boolean {
  return (
    WORD_CHARACTER.test(text.charAt(index - 1)) &&
    WORD_CHARACTER.test(text.charAt(index)) &&
    !ESCAPE_BEFORE.test(text.slice(Math.max(0, index - LONGEST_ESCAPE), index))
  );
}
