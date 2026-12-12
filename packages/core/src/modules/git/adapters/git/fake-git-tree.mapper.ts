import {
  insideOf,
  linkedPathOf,
} from "@repo/core/modules/git/adapters/git/git-tree.mapper";
import type {
  GitTreeFile,
  GitTreeFilesInput,
} from "@repo/core/modules/git/adapters/git/git.port";

export type FakeTreeEntry = string | { link: string };

export type FakeTree = Readonly<Record<string, FakeTreeEntry>>;

export interface FakeCommitInput {
  root: string;
  commit: string;
  tree: FakeTree;
}

const MAX_LINKS = 4;

export function filesIn(
  tree: FakeTree,
  { folder, keep, maxBytes }: GitTreeFilesInput,
): GitTreeFile[] {
  const found: GitTreeFile[] = [];
  const visits = [{ at: folder, shownAs: "", links: 0 }];
  for (let visit = visits.shift(); visit; visit = visits.shift()) {
    for (const [path, entry] of Object.entries(tree)) {
      const inside = insideOf(visit.at, path);
      if (inside === null) {
        continue;
      }
      const shown =
        visit.shownAs === ""
          ? inside
          : [visit.shownAs, inside].filter((part) => part !== "").join("/");
      if (typeof entry === "string") {
        if (keep(shown)) {
          found.push({
            path: shown,
            text: Buffer.from(entry).subarray(0, maxBytes).toString("utf8"),
          });
        }
        continue;
      }
      const target = linkedPathOf(path, entry.link);
      if (target !== null && visit.links < MAX_LINKS) {
        visits.push({ at: target, shownAs: shown, links: visit.links + 1 });
      }
    }
  }
  return found;
}
