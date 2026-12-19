import { join } from "node:path";

import {
  type FakeGitRepositoryInput,
  type FakeRepository,
  type FakeWorktree,
  fakeRepositoryOf,
  type RegisteredWorktree,
} from "@repo/core/modules/git/adapters/git/fake-git-repository.mapper";
import {
  type FakeCommitInput,
  blobAt,
  FAKE_HEAD,
  filesAt,
} from "@repo/core/modules/git/adapters/git/fake-git-tree.mapper";
import type {
  AddDetachedWorktreeInput,
  AddWorktreeInput,
  FindRepositoryInput,
  GitBaseRef,
  GitBranchInput,
  GitBranchPlace,
  GitFailure,
  GitLockInput,
  GitPort,
  GitRemoval,
  GitRemoveInput,
  GitRepository,
  GitRepositoryInput,
  GitTreeBlob,
  GitTreeFile,
  GitTreeFileInput,
  GitRestoreInput,
  GitTreeFilesInput,
  GitUncommitted,
  GitUncommittedInput,
  GitWorktreeEntry,
  GitWorktreePathInput,
  UncommittedFile,
} from "@repo/core/modules/git/adapters/git/git.port";

export type {
  FakeGitRepositoryInput,
  FakeWorktree,
} from "@repo/core/modules/git/adapters/git/fake-git-repository.mapper";
export type { FakeTree } from "@repo/core/modules/git/adapters/git/fake-git-tree.mapper";

export const FAKE_GIT = "/fake/bin/git";
const FAKE_VERSION = "git version 2.50.0";
const LISTED_FILES = 200;
export { FAKE_HEAD } from "@repo/core/modules/git/adapters/git/fake-git-tree.mapper";
const MODIFIED: UncommittedFile = {
  path: "file.txt",
  status: "modified",
  added: 1,
  removed: 1,
};

export class FakeGitAdapter implements GitPort {
  public readonly executables = new Map<string, string | null>([
    [FAKE_GIT, FAKE_VERSION],
  ]);
  public developerTools = true;
  public readonly takenPaths = new Set<string>();
  private readonly repositories = new Map<string, FakeRepository>();
  private readonly heads = new Map<string, string>();
  private readonly fetches = new Map<string, number>();
  public readonly restored: Omit<GitRestoreInput, "git">[] = [];

  public addRepository(input: FakeGitRepositoryInput): void {
    this.repositories.set(input.root, fakeRepositoryOf(input));
  }

  public commitBase({ root, commit, tree }: FakeCommitInput): void {
    const repository = this.repositories.get(root);
    if (repository !== undefined) {
      repository.base = { commit, tree };
    }
  }

  public pushToOrigin({ root, commit, tree }: FakeCommitInput): void {
    const repository = this.repositories.get(root);
    if (repository !== undefined) {
      repository.fetched = { commit, tree };
    }
  }

  public fetchesOf(root: string): number {
    return this.fetches.get(root) ?? 0;
  }

  public removeRepository(root: string): void {
    this.repositories.delete(root);
  }

  public worktreesOf(root: string): FakeWorktree[] {
    return (this.repositories.get(root)?.worktrees ?? []).map(
      ({ path, branch, lockReason }) => ({ path, branch, lockReason }),
    );
  }

  public dropFolder(path: string): void {
    const found = this.registered(path);
    if (found !== null) {
      found.folder = false;
      found.files = [];
    }
    this.takenPaths.delete(path);
  }

  public dirty(path: string, file: UncommittedFile = MODIFIED): void {
    this.registered(path)?.files.push(file);
  }

  public dropBranch(root: string, branch: string): void {
    const repository = this.repositories.get(root);
    if (repository !== undefined) {
      repository.branches = repository.branches.filter(
        (name) => name !== branch,
      );
    }
  }

  public locate(searchPath: string): Promise<string | null> {
    const found =
      searchPath
        .split(":")
        .map((folder) => join(folder, "git"))
        .find((path) => this.executables.has(path)) ?? null;
    return Promise.resolve(found);
  }

  public developerToolsInstalled(): Promise<boolean> {
    return Promise.resolve(this.developerTools);
  }

  public version(executable: string): Promise<string | null> {
    return Promise.resolve(this.executables.get(executable) ?? null);
  }

  public findRepository({
    folder,
  }: FindRepositoryInput): Promise<GitRepository | null> {
    const found = [...this.repositories.values()].find(
      (repository) =>
        repository.root === folder ||
        repository.folders.includes(folder) ||
        repository.worktrees.some((worktree) => worktree.path === folder),
    );
    return Promise.resolve(found === undefined ? null : { root: found.root });
  }

  public userName({ root }: GitRepositoryInput): Promise<string | null> {
    return Promise.resolve(this.repositories.get(root)?.userName ?? null);
  }

  public remoteUrls({ root }: GitRepositoryInput): Promise<string[]> {
    const repository = this.repositories.get(root);
    if (repository === undefined) {
      return Promise.reject(new Error("git could not read the remotes"));
    }
    const { originUrl } = repository;
    return Promise.resolve(originUrl === null ? [] : [originUrl]);
  }

  public originUrl({ root }: GitRepositoryInput): Promise<string | null> {
    return Promise.resolve(this.repositories.get(root)?.originUrl ?? null);
  }

  public defaultBase({ root }: GitRepositoryInput): Promise<string | null> {
    const repository = this.repositories.get(root) ?? null;
    if (repository === null) {
      return Promise.resolve(null);
    }
    return Promise.resolve(
      repository.originHead ??
        repository.current ??
        (repository.branches.length > 0 ? "HEAD" : null),
    );
  }

  public branches({ root }: GitRepositoryInput): Promise<string[]> {
    return Promise.resolve(
      [...(this.repositories.get(root)?.branches ?? [])].toSorted(),
    );
  }

  public addWorktree(input: AddWorktreeInput): Promise<GitFailure | null> {
    const repository = this.repositories.get(input.root) ?? null;
    const failure = this.failureOf(repository, input);
    if (repository !== null && failure === null) {
      if (!repository.branches.includes(input.branch)) {
        repository.branches.push(input.branch);
      }
      repository.worktrees = repository.worktrees.filter(
        (worktree) => worktree.path !== input.path,
      );
      repository.worktrees.push({
        path: input.path,
        branch: input.branch,
        lockReason: input.lockReason,
        folder: true,
        files: [],
      });
      this.takenPaths.add(input.path);
    }
    return Promise.resolve(failure);
  }

  public addDetachedWorktree({
    root,
    path,
  }: AddDetachedWorktreeInput): Promise<boolean> {
    const repository = this.repositories.get(root) ?? null;
    if (repository === null || this.takenPaths.has(path)) {
      return Promise.resolve(false);
    }
    repository.worktrees.push({
      path,
      branch: null,
      lockReason: null,
      folder: true,
      files: [],
    });
    this.takenPaths.add(path);
    return Promise.resolve(true);
  }

  public worktrees({
    root,
  }: GitRepositoryInput): Promise<GitWorktreeEntry[] | null> {
    const repository = this.repositories.get(root) ?? null;
    if (repository === null) {
      return Promise.resolve(null);
    }
    const linked = repository.worktrees
      .map((worktree) => ({
        path: worktree.path,
        branch: worktree.branch,
        main: false,
        locked: worktree.lockReason,
        prunable: !worktree.folder && worktree.lockReason === null,
      }))
      .toSorted((left, right) => left.path.localeCompare(right.path));
    return Promise.resolve([
      {
        path: root,
        branch: repository.current,
        main: true,
        locked: null,
        prunable: false,
      },
      ...linked,
    ]);
  }

  public lockWorktree({ root, path, reason }: GitLockInput): Promise<boolean> {
    const found = this.linked(root, path);
    if (found?.lockReason !== null) {
      return Promise.resolve(false);
    }
    found.lockReason = reason;
    return Promise.resolve(true);
  }

  public unlockWorktree({
    root,
    path,
  }: GitWorktreePathInput): Promise<boolean> {
    const found = this.linked(root, path);
    if (found === null) {
      return Promise.resolve(false);
    }
    const wasLocked = found.lockReason !== null;
    found.lockReason = null;
    return Promise.resolve(wasLocked);
  }

  public removeWorktree({
    root,
    path,
    force,
  }: GitRemoveInput): Promise<GitRemoval> {
    return Promise.resolve(this.removeFrom({ root, path, force }));
  }

  public uncommitted({
    worktree,
  }: GitUncommittedInput): Promise<GitUncommitted> {
    const found = this.registered(worktree);
    if (found?.folder !== true) {
      return Promise.resolve({ kind: "unreadable" });
    }
    return Promise.resolve({
      kind: "listed",
      files: found.files.slice(0, LISTED_FILES),
      total: found.files.length,
    });
  }

  public moveHead(path: string, commit: string): void {
    this.heads.set(path, commit);
  }

  public headOf(path: string): string | null {
    const known =
      this.repositories.has(path) ||
      [...this.repositories.values()].some((repository) =>
        repository.worktrees.some((worktree) => worktree.path === path),
      );
    return known ? (this.heads.get(path) ?? FAKE_HEAD) : null;
  }

  public head({ root }: GitRepositoryInput): Promise<string | null> {
    return Promise.resolve(this.headOf(root));
  }

  public currentBranch({ root }: GitRepositoryInput): Promise<string | null> {
    return Promise.resolve(this.repositories.get(root)?.current ?? null);
  }

  public restoreFiles({
    root,
    commit,
    paths,
  }: GitRestoreInput): Promise<boolean> {
    if (!this.repositories.has(root)) {
      return Promise.resolve(false);
    }
    this.restored.push({ root, commit, paths });
    return Promise.resolve(true);
  }

  public baseRef({ root }: GitRepositoryInput): Promise<GitBaseRef | null> {
    const repository = this.repositories.get(root);
    if (repository?.originHead === null || repository === undefined) {
      return Promise.resolve(null);
    }
    return Promise.resolve({
      name: repository.originHead,
      commit: repository.base?.commit ?? FAKE_HEAD,
      refFile: `${root}/.git/refs/remotes/${repository.originHead}`,
    });
  }

  public treeFiles(input: GitTreeFilesInput): Promise<GitTreeFile[] | null> {
    return Promise.resolve(filesAt(this.repositories, input));
  }

  public treeFile(input: GitTreeFileInput): Promise<GitTreeBlob | null> {
    return Promise.resolve(blobAt(this.repositories, input));
  }

  public fetch({ root }: GitRepositoryInput): Promise<boolean> {
    const repository = this.repositories.get(root);
    if (repository?.originHead === null || repository === undefined) {
      return Promise.resolve(false);
    }
    this.fetches.set(root, this.fetchesOf(root) + 1);
    if (repository.fetched !== null) {
      repository.base = repository.fetched;
      repository.fetched = null;
    }
    return Promise.resolve(true);
  }

  public branchPlace({
    root,
    branch,
  }: GitBranchInput): Promise<GitBranchPlace | null> {
    const repository = this.repositories.get(root);
    if (repository === undefined) {
      return Promise.reject(
        new Error("git could not read where the branch is"),
      );
    }
    return Promise.resolve(this.placeOf(repository, branch));
  }

  private placeOf(
    repository: FakeRepository,
    branch: string,
  ): GitBranchPlace | null {
    if (repository.branches.includes(branch)) {
      return "local";
    }
    const holders = Object.values(repository.remotes).filter((branches) =>
      branches.includes(branch),
    ).length;
    if (holders === 0) {
      return null;
    }
    return holders === 1 ? "remote" : "ambiguous";
  }

  private removeFrom({
    root,
    path,
    force,
  }: Omit<GitRemoveInput, "git">): GitRemoval {
    if (path === root && this.repositories.has(root)) {
      return "failed";
    }
    const repository = this.repositories.get(root) ?? null;
    const found = this.linked(root, path);
    if (repository === null || found === null) {
      return "not-registered";
    }
    if (found.lockReason !== null) {
      return "locked";
    }
    if (found.files.length > 0 && !force) {
      return "dirty";
    }
    repository.worktrees = repository.worktrees.filter(
      (worktree) => worktree !== found,
    );
    this.takenPaths.delete(path);
    return "removed";
  }

  private linked(root: string, path: string): RegisteredWorktree | null {
    return (
      this.repositories
        .get(root)
        ?.worktrees.find((worktree) => worktree.path === path) ?? null
    );
  }

  private registered(path: string): RegisteredWorktree | null {
    for (const repository of this.repositories.values()) {
      const found = repository.worktrees.find(
        (worktree) => worktree.path === path,
      );
      if (found !== undefined) {
        return found;
      }
    }
    return null;
  }

  private failureOf(
    repository: FakeRepository | null,
    input: AddWorktreeInput,
  ): GitFailure | null {
    if (repository === null) {
      return "repo-missing";
    }
    if (input.create && !this.basesOf(repository).includes(input.base)) {
      return "base-missing";
    }
    if (this.takenPaths.has(input.path)) {
      return "path-taken";
    }
    const stale = this.linked(repository.root, input.path);
    const replaced = stale !== null && input.force && stale.lockReason === null;
    const held = this.branchHeld(repository, input);
    if ((stale !== null && !replaced) || held) {
      return held ? "branch-unavailable" : "unknown";
    }
    const place = input.create
      ? "local"
      : this.placeOf(repository, input.branch);
    return place === "local" || place === "remote" ? null : "unknown";
  }

  private basesOf(repository: FakeRepository): string[] {
    return [
      ...repository.branches,
      ...(repository.originHead === null ? [] : [repository.originHead]),
      ...(repository.branches.length > 0 ? ["HEAD"] : []),
    ];
  }

  private branchHeld(
    repository: FakeRepository,
    { branch, create, force }: AddWorktreeInput,
  ): boolean {
    if (!create) {
      return (
        !force &&
        repository.worktrees.some((worktree) => worktree.branch === branch)
      );
    }
    const wanted = branch.toLowerCase();
    return repository.branches.some((name) => {
      const existing = name.toLowerCase();
      return (
        existing === wanted ||
        existing.startsWith(`${wanted}/`) ||
        wanted.startsWith(`${existing}/`)
      );
    });
  }
}
