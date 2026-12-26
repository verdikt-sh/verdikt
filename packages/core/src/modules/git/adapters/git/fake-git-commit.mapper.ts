import { posix } from "node:path";

import type {
  GitBetweenInput,
  GitChange,
  GitCommitTreeInput,
  GitConflictFile,
  GitMerge,
  GitMergeInput,
  GitTakePathsInput,
} from "@repo/core/modules/git/adapters/git/git.port";

type FakeFiles = Map<string, string>;

const IGNORE_FILE = ".gitignore";
const BINARY_BYTE = "\0";

const PARENT = /^(.+)\^1?$/u;

function linesIn(text: string | undefined): string[] {
  return text === undefined || text === ""
    ? []
    : text.replace(/\n$/u, "").split("\n");
}

function lineCounts(
  before: string | undefined,
  after: string | undefined,
): { added: number; removed: number } {
  const old = linesIn(before);
  const now = linesIn(after);
  const left = [...old];
  let kept = 0;
  for (const line of now) {
    const at = left.indexOf(line);
    if (at !== -1) {
      left.splice(at, 1);
      kept += 1;
    }
  }
  return { added: now.length - kept, removed: old.length - kept };
}

function matches(pattern: string, path: string): boolean {
  if (pattern === "*") {
    return true;
  }
  const name = posix.basename(path);
  if (pattern.startsWith("*.")) {
    return name.endsWith(pattern.slice(1));
  }
  return path === pattern || name === pattern;
}

function changeOf(
  path: string,
  { before, after }: { before: string | undefined; after: string | undefined },
): GitChange {
  const { added, removed } = lineCounts(before, after);
  if (before === undefined) {
    return { path, change: "added", added, removed };
  }
  return {
    path,
    change: after === undefined ? "deleted" : "modified",
    added,
    removed,
  };
}

function conflictOf(
  path: string,
  { mine, theirs }: { mine: string | undefined; theirs: string | undefined },
): GitConflictFile {
  const sides = [mine, theirs].filter((text) => text !== undefined);
  const textual = sides.some((text) => text.includes(BINARY_BYTE))
    ? "binary"
    : "content";
  return {
    path,
    name: path,
    kind: sides.length < 2 ? "deleted" : textual,
    ours: mine !== undefined,
    theirs: theirs !== undefined,
  };
}

export class FakeGitCommits {
  private readonly worktrees = new Map<string, FakeFiles>();

  private readonly trees = new Map<string, ReadonlyMap<string, string>>();

  private readonly refs = new Map<string, Map<string, string>>();

  private readonly parents = new Map<string, string>();

  private count = 0;

  public filesOf(path: string): FakeFiles {
    const found = this.worktrees.get(path) ?? new Map<string, string>();
    this.worktrees.set(path, found);
    return found;
  }

  public treeOf(commit: string): ReadonlyMap<string, string> | null {
    return this.trees.get(commit) ?? null;
  }

  public checkedOut(path: string, commit: string): boolean {
    const tree = this.treeOf(commit);
    for (const [file, text] of tree ?? []) {
      this.filesOf(path).set(file, text);
    }
    return tree !== null;
  }

  public restore(
    path: string,
    { commit, paths }: { commit: string; paths: readonly string[] },
  ): void {
    const tree = this.treeOf(commit);
    for (const file of paths) {
      const text = tree?.get(file);
      if (text !== undefined) {
        this.filesOf(path).set(file, text);
      }
    }
  }

  public changed(
    path: string,
    { commit, paths }: { commit: string; paths: readonly string[] },
  ): Set<string> {
    const tree = this.treeOf(commit);
    const files = this.worktrees.get(path);
    return new Set(
      tree === null || files === undefined
        ? paths
        : paths.filter((file) => files.get(file) !== tree.get(file)),
    );
  }

  public known(commit: string, tree: ReadonlyMap<string, string>): void {
    if (!this.trees.has(commit)) {
      this.trees.set(commit, tree);
    }
  }

  public snapshot(path: string, parent: string | null): string {
    const files = this.filesOf(path);
    const kept = [...files].filter(([file]) => !this.ignored(files, file));
    const commit = this.stored(
      new Map(kept.toSorted(([a], [b]) => a.localeCompare(b))),
    );
    if (parent !== null) {
      this.parents.set(commit, parent);
    }
    return commit;
  }

  public commitOf(repository: string, revision: string): string | null {
    const asked = PARENT.exec(revision);
    if (asked !== null) {
      const child = this.commitOf(repository, asked[1] ?? "");
      return child === null ? null : (this.parents.get(child) ?? null);
    }
    const ref = this.refs.get(repository)?.get(revision);
    return ref ?? (this.trees.has(revision) ? revision : null);
  }

  public setRef(
    repository: string,
    { ref, commit }: { ref: string; commit: string },
  ): void {
    const refs = this.refs.get(repository) ?? new Map<string, string>();
    refs.set(ref, commit);
    this.refs.set(repository, refs);
  }

  public deleteRefs(repository: string, prefix: string): void {
    const refs = this.refs.get(repository);
    const folder = prefix.endsWith("/") ? prefix : `${prefix}/`;
    for (const ref of refs?.keys() ?? []) {
      if (ref === prefix || ref.startsWith(folder)) {
        refs?.delete(ref);
      }
    }
  }

  public refsOf(repository: string): string[] {
    return [...(this.refs.get(repository)?.keys() ?? [])].toSorted();
  }

  public changesBetween({ from, to }: GitBetweenInput): GitChange[] | null {
    const before = this.treeOf(from);
    const after = this.treeOf(to);
    if (before === null || after === null) {
      return null;
    }
    const paths = new Set([...before.keys(), ...after.keys()]);
    return [...paths]
      .filter((path) => before.get(path) !== after.get(path))
      .toSorted()
      .map((path) =>
        changeOf(path, { before: before.get(path), after: after.get(path) }),
      );
  }

  public writeTree(path: string, { from, to }: GitBetweenInput): boolean {
    const changes = this.changesBetween({ git: "", root: path, from, to });
    const target = this.treeOf(to);
    if (changes === null || target === null) {
      return false;
    }
    const files = this.filesOf(path);
    for (const { path: file, change } of changes) {
      const text = target.get(file);
      if (change === "deleted" || text === undefined) {
        files.delete(file);
      } else {
        files.set(file, text);
      }
    }
    return true;
  }

  public merge({ base, ours, theirs }: GitMergeInput): GitMerge {
    const start = this.treeOf(base);
    const left = this.treeOf(ours);
    const right = this.treeOf(theirs);
    if (start === null || left === null || right === null) {
      return { kind: "failed" };
    }
    const merged = new Map(left);
    const files: GitConflictFile[] = [];
    const marked = new Map(left);
    for (const path of new Set([...left.keys(), ...right.keys()])) {
      const was = start.get(path);
      const mine = left.get(path);
      const theirsNow = right.get(path);
      if (theirsNow === was || theirsNow === mine) {
        continue;
      }
      if (mine !== was) {
        const file = conflictOf(path, { mine, theirs: theirsNow });
        files.push(file);
        marked.set(
          path,
          file.kind === "content"
            ? `<<<<<<< ours\n${mine ?? ""}=======\n${theirsNow ?? ""}>>>>>>> theirs\n`
            : (mine ?? theirsNow ?? ""),
        );
      } else if (theirsNow === undefined) {
        merged.delete(path);
      } else {
        merged.set(path, theirsNow);
      }
    }
    if (files.length > 0) {
      const sorted = files.toSorted((a, b) => a.path.localeCompare(b.path));
      return {
        kind: "conflict",
        paths: sorted.map(({ path }) => path),
        files: sorted,
        tree: this.stored(marked),
      };
    }
    return { kind: "merged", tree: this.stored(merged) };
  }

  public takePaths({
    tree,
    from,
    paths,
    renamed = new Map(),
  }: GitTakePathsInput): string | null {
    const files = this.treeOf(tree);
    const source = this.treeOf(from);
    if (files === null || source === null) {
      return null;
    }
    const taken = new Map(files);
    for (const path of paths) {
      const text = source.get(path);
      if (text === undefined) {
        taken.delete(path);
      } else {
        taken.set(path, text);
      }
    }
    for (const [path, to] of renamed) {
      const text = source.get(path);
      if (text !== undefined) {
        taken.set(to, text);
      }
    }
    return this.stored(taken);
  }

  public commitTree({
    tree,
    parent,
  }: Pick<GitCommitTreeInput, "tree" | "parent">): string | null {
    const files = this.treeOf(tree);
    if (files === null || !this.trees.has(parent)) {
      return null;
    }
    const commit = this.stored(files);
    this.parents.set(commit, parent);
    return commit;
  }

  private stored(tree: ReadonlyMap<string, string>): string {
    this.count += 1;
    const commit = this.count.toString(16).padStart(40, "c");
    this.trees.set(commit, tree);
    return commit;
  }

  private ignored(files: FakeFiles, path: string): boolean {
    return [...files].some(([file, text]) => {
      if (posix.basename(file) !== IGNORE_FILE) {
        return false;
      }
      const folder = posix.dirname(file);
      const inside = folder === "." ? path : path.slice(folder.length + 1);
      if (folder !== "." && !path.startsWith(`${folder}/`)) {
        return false;
      }
      return text
        .split("\n")
        .filter((line) => line.trim() !== "")
        .some((line) => matches(line.trim(), inside));
    });
  }
}
