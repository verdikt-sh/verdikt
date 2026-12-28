import { Injectable } from "@nestjs/common";
import { ReleaseVersionVO } from "@repo/core/libs/value-objects/release-version.vo";
import type {
  BreakingChanges,
  ReleaseHistory,
} from "@repo/core/modules/release/domain/breaking-changes/breaking-changes.types";

const MAX_LINES = 5_000;
const MAX_LINE_LENGTH = 2_000;
const MAX_CHANGES = 20;
const MAX_CHANGE_LENGTH = 500;

const HEADING = /^#{1,6} /;
const BREAKING_HEADING = /^#{1,6} .*\bBREAKING CHANGES?\s*$/i;
const BULLET = /^ {0,3}[*-] +/;
const REFERENCES = /,? *(?:closes |fixes )?\(?\[[^\][]*\]\([^()]*\)\)?/g;
const COMMIT_OR_ISSUE = /\[(?:#\d+|[0-9a-f]{7,40})\]\(/;
const LINK = /\[([^\][]*)\]\([^()]*\)/g;
const MARKS = /\*\*|`/g;
const UNPRINTED = /\p{C}+/gu;
const BLANKS = /\s+/g;

export interface BreakingChangesBetween {
  from: string;
  to: string;
  history: ReleaseHistory;
}

function plainText(text: string): string {
  const plain = text
    .replace(REFERENCES, (reference) =>
      COMMIT_OR_ISSUE.test(reference) ? "" : reference,
    )
    .replace(LINK, "$1")
    .replace(MARKS, "")
    .replace(UNPRINTED, " ")
    .replace(BLANKS, " ")
    .trim();
  return plain.length > MAX_CHANGE_LENGTH
    ? `${plain.slice(0, MAX_CHANGE_LENGTH - 1)}…`
    : plain;
}

interface BreakingTexts {
  texts: string[];
  isWhole: boolean;
}

function breakingTextsIn(notes: string): BreakingTexts {
  const texts: string[] = [];
  let isInside = false;
  let isOpen = false;
  const lines = notes.split(/\r?\n/, MAX_LINES + 1);
  for (const whole of lines.slice(0, MAX_LINES)) {
    const line = whole.slice(0, MAX_LINE_LENGTH);
    if (HEADING.test(line)) {
      isInside = BREAKING_HEADING.test(line);
      isOpen = false;
    } else if (isInside && line.trim() === "") {
      isOpen = false;
    } else if (isInside) {
      const text = line.replace(BULLET, "");
      if (isOpen && !BULLET.test(line)) {
        texts.push(`${texts.pop() ?? ""} ${text}`);
      } else {
        texts.push(text);
      }
      isOpen = true;
    }
  }
  const changes = texts.map(plainText).filter((text) => text !== "");
  return {
    texts: changes.slice(0, MAX_CHANGES),
    isWhole: lines.length <= MAX_LINES && changes.length <= MAX_CHANGES,
  };
}

@Injectable()
export class BreakingChangesDomainService {
  public between({
    from,
    to,
    history,
  }: BreakingChangesBetween): BreakingChanges {
    const start = ReleaseVersionVO.parse(from);
    const end = ReleaseVersionVO.parse(to);
    if (start === null || end === null) {
      return { changes: [], isComplete: false };
    }
    const crossed: { version: ReleaseVersionVO; read: BreakingTexts }[] = [];
    let reachesStart = history.isWhole;
    for (const release of history.releases) {
      const version = ReleaseVersionVO.parse(release.version);
      if (version === null) {
        continue;
      }
      if (!version.isAbove(start)) {
        reachesStart = true;
      } else if (!version.isAbove(end)) {
        crossed.push({
          version,
          read:
            release.notes === null
              ? { texts: [], isWhole: false }
              : breakingTextsIn(release.notes),
        });
      }
    }
    return {
      changes: crossed
        .toSorted((left, right) =>
          left.version.isAbove(right.version) ? -1 : 1,
        )
        .flatMap(({ version, read }) =>
          read.texts.map((text) => ({
            version: version.toString(),
            text,
          })),
        ),
      isComplete: reachesStart && crossed.every(({ read }) => read.isWhole),
    };
  }
}
