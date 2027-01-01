import { Injectable } from "@nestjs/common";
import { isProtectedName } from "@repo/core/libs/fs/protected-names";
import { patternRefusalOf } from "@repo/sdk/rule-pattern";

const AT_THE_ROOT = /^\.[/\\]/u;

const ANY_DEPTH = "**";

const NOT_PLAIN = /[^\u0020-\u007E]|\?/gu;

const ONLY_STARS = /^\*+$/u;

export type PathMatcher = (path: string) => boolean;

interface Globbed<Part> {
  pattern: readonly Part[];
  text: readonly Part[];
  isStar: (part: Part) => boolean;
  isSame: (part: Part, other: Part) => boolean;
}

function globs<Part>({
  pattern,
  text,
  isStar,
  isSame,
}: Globbed<Part>): boolean {
  let at = 0;
  let star = -1;
  let from = 0;
  let index = 0;
  while (index < text.length) {
    const wanted = pattern[at];
    const here = text[index];
    if (wanted !== undefined && isStar(wanted)) {
      star = at;
      from = index;
      at += 1;
    } else if (
      wanted !== undefined &&
      here !== undefined &&
      isSame(wanted, here)
    ) {
      at += 1;
      index += 1;
    } else if (star === -1) {
      return false;
    } else {
      at = star + 1;
      from += 1;
      index = from;
    }
  }
  return pattern.slice(at).every(isStar);
}

function isNamed(pattern: string, name: string): boolean {
  return globs({
    pattern: [...pattern],
    text: [...name],
    isStar: (part) => part === "*",
    isSame: (part, other) => part === "?" || part === other,
  });
}

function segmentsOf(path: string): string[] {
  return path
    .normalize("NFC")
    .split("/")
    .filter((part) => part !== "" && part !== ".");
}

@Injectable()
export class RulePatternDomainService {
  public lookedFor(pattern: string): string {
    const names = pattern
      .trim()
      .split("/")
      .filter((name) => name !== "" && name !== "." && name !== ANY_DEPTH)
      .map((name) => name.replaceAll(NOT_PLAIN, "*"));
    const from = names.findLastIndex((name) => !ONLY_STARS.test(name));
    return names.slice(Math.max(0, from)).join("/");
  }

  public matcherOf(pattern: string): PathMatcher {
    if (patternRefusalOf(pattern) !== null) {
      return () => false;
    }
    const wanted = segmentsOf(pattern.trim());
    const [name] = wanted;
    const isAnchored = AT_THE_ROOT.test(pattern.trim());
    const isMatch =
      wanted.length === 1 && name !== undefined && !isAnchored
        ? (parts: string[]) => parts.some((part) => isNamed(name, part))
        : (parts: string[]) =>
            globs({
              pattern: [...wanted, ANY_DEPTH],
              text: parts,
              isStar: (part) => part === ANY_DEPTH,
              isSame: isNamed,
            });
    return (path) => {
      const parts = segmentsOf(path);
      return !parts.some((part) => isProtectedName(part)) && isMatch(parts);
    };
  }
}
