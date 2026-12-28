import { type Diff, diffLines } from "./diff-lines.js";
import type { AnchorUnit } from "./quote-anchor.js";
import {
  codeOf,
  type Group,
  inlineTexts,
  languageOf,
  spanOf,
} from "./tokens.js";
import { diffUnit, unitsOf } from "./units.js";

export type ChangeCard = {
  path: string;
  head: Group;
  notes: readonly Group[];
  fence: Group;
  code: string;
  diff: Diff;
  units: readonly AnchorUnit[];
  next: number;
};

const NOTES = 2;

const LANGUAGE = "diff";

const PATH = /^(?:[\w.@-]+\/)*[\w.@-]+\.[A-Za-z0-9]+$/;

export function isPathHeading(text: string): boolean {
  return PATH.test(text);
}

export function changeAt(
  groups: readonly Group[],
  index: number,
): ChangeCard | null {
  const head = groups[index];
  if (head?.first.type !== "heading_open") return null;
  const path = inlineTexts(head.tokens).join("");
  if (!isPathHeading(path)) return null;
  const after = groups.slice(index + 1, index + NOTES + 2);
  const fenceAt = after.findIndex(
    (group) => group.first.type !== "paragraph_open",
  );
  const fence = fenceAt === -1 ? undefined : after[fenceAt];
  if (fence?.first.type !== "fence" || languageOf(fence.first) !== LANGUAGE) {
    return null;
  }
  const notes = after.slice(0, fenceAt);
  const code = codeOf(fence.first);
  const diff = diffLines(code);
  return {
    path,
    head,
    notes,
    fence,
    code,
    diff,
    units: [
      ...unitsOf(head.tokens),
      ...notes.flatMap((group) => unitsOf(group.tokens)),
      diffUnit({ diff: diff.lines, lines: spanOf(fence.first) }),
    ],
    next: index + fenceAt + 2,
  };
}
