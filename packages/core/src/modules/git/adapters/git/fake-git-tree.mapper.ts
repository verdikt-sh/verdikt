import {
  insideOf,
  linkedPathOf,
} from "@repo/core/modules/git/adapters/git/git-tree.mapper";
import type {
  GitTreeBlob,
  GitTreeFile,
  GitTreeFileInput,
  GitTreeFilesInput,
  UncommittedFile,
} from "@repo/core/modules/git/adapters/git/git.port";

export const MODIFIED: UncommittedFile = {
  path: "file.txt",
  status: "modified",
  added: 1,
  removed: 1,
};

export function noFiles(): Promise<Set<string>> {
  return Promise.resolve(new Set());
}

export type FakeTreeEntry = string | { link: string };

export type FakeTree = Readonly<Record<string, FakeTreeEntry>>;

export interface FakeCommitInput {
  root: string;
  commit: string;
  tree: FakeTree;
}

const MAX_LINKS = 4;

export const FAKE_HEAD = "0123456789abcdef0123456789abcdef01234567";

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
          const bytes = Buffer.from(entry);
          found.push({
            path: shown,
            source: path,
            text: bytes.subarray(0, maxBytes).toString("utf8"),
            bytes: new Uint8Array(bytes),
            executable: false,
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

export function blobIn(
  tree: FakeTree,
  { path, maxBytes }: GitTreeFileInput,
): GitTreeBlob | null {
  const entry = tree[path];
  if (entry === undefined) {
    const folder = Object.keys(tree).some((at) => insideOf(path, at) !== null);
    return folder ? { mode: "other", bytes: null } : null;
  }
  if (typeof entry !== "string") {
    return { mode: "link", bytes: null };
  }
  const bytes = new TextEncoder().encode(entry);
  return { mode: "file", bytes: bytes.length > maxBytes ? null : bytes };
}

type FakeBases = ReadonlyMap<
  string,
  {
    base: Omit<FakeCommitInput, "root"> | null;
    fork: Omit<FakeCommitInput, "root"> | null;
    head: FakeTree | null;
    branchCommits: Readonly<Record<string, Omit<FakeCommitInput, "root">>>;
  }
>;

function treeAt(
  repositories: FakeBases,
  { root, commit }: { root: string; commit: string },
): FakeTree | null {
  const repository = repositories.get(root) ?? null;
  if (repository === null) {
    return null;
  }
  const { base, fork, head, branchCommits } = repository;
  if (commit === "HEAD") {
    return head ?? fork?.tree ?? base?.tree ?? {};
  }
  return (
    [
      base,
      fork,
      ...Object.values(branchCommits),
      { commit: FAKE_HEAD, tree: {} },
    ].find((known) => known?.commit === commit)?.tree ?? null
  );
}

export function filesAt(
  repositories: FakeBases,
  input: GitTreeFilesInput,
): GitTreeFile[] | null {
  const tree = treeAt(repositories, input);
  return tree === null ? null : filesIn(tree, input);
}

export function blobAt(
  repositories: FakeBases,
  input: GitTreeFileInput,
): GitTreeBlob | null {
  const tree = treeAt(repositories, input);
  return tree === null ? { mode: "unread", bytes: null } : blobIn(tree, input);
}
