import { join } from "node:path";

import { FakeGitCommits } from "@repo/core/modules/git/adapters/git/fake-git-commit.mapper";
import {
  addTo,
  baseRefOf,
  branchRefsIn,
  detachedIn,
  entriesIn,
  type FakeGitRepositoryInput,
  type FakeRepository,
  type FakeWorktree,
  failureOf,
  fetchInto,
  fakeRepositoryOf,
  mergeBaseIn,
  originMainOf,
  placeOf,
  linkedIn,
  lockIn,
  type RegisteredWorktree,
  registeredIn,
  removalIn,
  refIn,
  repositoryIn,
  switchedIn,
  uncommittedIn,
  unlockIn,
} from "@repo/core/modules/git/adapters/git/fake-git-repository.mapper";
import {
  type FakeCommitInput,
  blobAt,
  blobIn,
  FAKE_HEAD,
  filesAt,
  MODIFIED,
  noFiles,
} from "@repo/core/modules/git/adapters/git/fake-git-tree.mapper";
import type {
  AddDetachedWorktreeInput,
  AddWorktreeInput,
  FindRepositoryInput,
  GitBaseRef,
  GitBranchInput,
  GitBetweenInput,
  GitCommitTreeInput,
  GitBranchPlace,
  GitBranchRef,
  GitRefInput,
  GitChange,
  GitChangedFilesInput,
  GitFailure,
  GitLockInput,
  GitMerge,
  GitMergeInput,
  GitPort,
  GitRefPrefixInput,
  GitRemoval,
  GitRemoveInput,
  GitRepository,
  GitRepositoryInput,
  GitResetHeadInput,
  GitRevisionInput,
  GitSetRefInput,
  GitSnapshotInput,
  GitTakePathsInput,
  GitTreeBlob,
  GitPathsInput,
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
export { FAKE_HEAD } from "@repo/core/modules/git/adapters/git/fake-git-tree.mapper";
const FAILED: GitMerge = { kind: "failed" };
export class FakeGitAdapter implements GitPort {
  public readonly executables = new Map<string, string | null>([
    [FAKE_GIT, FAKE_VERSION],
  ]);
  public developerTools = true;
  public readonly takenPaths = new Set<string>();
  private readonly repositories = new Map<string, FakeRepository>();
  private readonly heads = new Map<string, string>();
  private readonly commits = new FakeGitCommits();
  private readonly ignored = new Map<string, ReadonlySet<string>>();
  private readonly fetches = new Map<string, number>();
  public readonly setAsideFiles = noFiles;
  public readonly recasedFiles = noFiles;
  public readonly restored: Omit<GitRestoreInput, "git">[] = [];

  public addRepository(input: FakeGitRepositoryInput): void {
    this.repositories.set(input.root, fakeRepositoryOf(input));
  }

  public commitBase({ root, ...base }: FakeCommitInput): void {
    this.change(root, { base });
  }

  public commitBranch({
    root,
    ref,
    ...branch
  }: FakeCommitInput & { ref: string }): void {
    const known = this.repositories.get(root)?.branchCommits ?? {};
    this.change(root, { branchCommits: { ...known, [ref]: branch } });
  }

  public forkAt({ root, ...fork }: FakeCommitInput): void {
    this.change(root, { fork });
  }

  public commitHead({ root, tree }: Omit<FakeCommitInput, "commit">): void {
    this.change(root, { head: tree });
  }

  public pushToOrigin({ root, ...fetched }: FakeCommitInput): void {
    this.change(root, { fetched });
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

  public switchTo(path: string, branch: string | null): void {
    switchedIn(this.repositories, { path, branch });
  }

  public dropBranch(root: string, branch: string): void {
    const branches = this.repositories.get(root)?.branches ?? [];
    this.change(root, { branches: branches.filter((name) => name !== branch) });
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
    const repository = this.repositories.get(root);
    if (!repository) return Promise.resolve(null);
    return Promise.resolve(
      originMainOf(repository) ??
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
    const failure = failureOf(repository, {
      input,
      taken: this.takenPaths.has(input.path),
      stale: linkedIn(this.repositories, input),
      known: this.known(input.root, input.base),
    });
    if (repository !== null && failure === null) {
      if (input.branch === null) {
        this.heads.set(input.path, input.base);
      }
      addTo(repository, input);
      this.takenPaths.add(input.path);
    }
    return Promise.resolve(failure);
  }

  public addDetachedWorktree({
    root,
    path,
    commit,
  }: AddDetachedWorktreeInput): Promise<boolean> {
    if (
      this.takenPaths.has(path) ||
      !detachedIn(this.repositories, { root, path })
    ) {
      return Promise.resolve(false);
    }
    this.takenPaths.add(path);
    if (this.commits.checkedOut(path, commit)) {
      this.heads.set(path, commit);
    }
    return Promise.resolve(true);
  }

  public worktrees({
    root,
  }: GitRepositoryInput): Promise<GitWorktreeEntry[] | null> {
    return Promise.resolve(
      entriesIn(this.repositories, {
        root,
        headOf: (path) => this.headOf(path),
      }),
    );
  }

  public lockWorktree({ root, path, reason }: GitLockInput): Promise<boolean> {
    return Promise.resolve(lockIn(this.repositories, { root, path, reason }));
  }

  public unlockWorktree(input: GitWorktreePathInput): Promise<boolean> {
    return Promise.resolve(unlockIn(this.repositories, input));
  }

  public removeWorktree({
    root,
    path,
    force,
  }: GitRemoveInput): Promise<GitRemoval> {
    const removal = removalIn(this.repositories, { root, path, force });
    if (removal === "removed") {
      this.takenPaths.delete(path);
    }
    return Promise.resolve(removal);
  }

  public uncommitted({
    worktree,
  }: GitUncommittedInput): Promise<GitUncommitted> {
    return Promise.resolve(uncommittedIn(this.registered(worktree)));
  }

  public moveHead(path: string, commit: string): void {
    this.heads.set(path, commit);
  }

  public headOf(path: string): string | null {
    return this.repositoryOf(path) && (this.heads.get(path) ?? FAKE_HEAD);
  }

  public head({ root }: GitRepositoryInput): Promise<string | null> {
    return Promise.resolve(this.headOf(root));
  }

  public currentBranch({ root }: GitRepositoryInput): Promise<string | null> {
    return Promise.resolve(this.repositories.get(root)?.current ?? null);
  }

  public restoreFiles(input: GitRestoreInput): Promise<boolean> {
    if (!this.repositories.has(input.root)) {
      return Promise.resolve(false);
    }
    const { git: _git, ...restored } = input;
    this.restored.push(restored);
    this.commits.restore(input.root, input);
    return Promise.resolve(true);
  }

  public baseRef({ root }: GitRepositoryInput): Promise<GitBaseRef | null> {
    const repository = this.repositories.get(root);
    return Promise.resolve(repository ? baseRefOf(repository) : null);
  }

  public refAt({ root, ref }: GitRefInput): Promise<GitBaseRef | null> {
    const repository = this.repositories.get(root);
    return Promise.resolve(repository ? refIn(repository, ref) : null);
  }

  public branchRefs({ root }: GitRepositoryInput): Promise<GitBranchRef[]> {
    const repository = this.repositories.get(root);
    return repository === undefined
      ? Promise.reject(new Error("git could not list the branches"))
      : Promise.resolve(branchRefsIn(repository));
  }

  public mergeBase(input: GitBetweenInput): Promise<string | null> {
    return Promise.resolve(mergeBaseIn(this.repositories, input));
  }

  public remoteRefsFolder({
    root,
  }: GitRepositoryInput): Promise<string | null> {
    return Promise.resolve(
      this.repositories.has(root) ? `${root}/.git/refs/remotes/origin` : null,
    );
  }

  public treeFiles(input: GitTreeFilesInput): Promise<GitTreeFile[] | null> {
    return Promise.resolve(filesAt(this.repositories, input));
  }

  public ignore(root: string, paths: readonly string[]): void {
    this.ignored.set(root, new Set(paths));
  }

  public ignoredPaths({ root }: GitPathsInput): Promise<Set<string> | null> {
    return Promise.resolve(
      this.repositories.has(root) ? new Set(this.ignored.get(root)) : null,
    );
  }

  public async heldFiles(input: GitPathsInput): Promise<Set<string> | null> {
    const ignored = await this.ignoredPaths(input);
    return ignored && new Set(input.paths.filter((path) => !ignored.has(path)));
  }

  public changedFiles(input: GitChangedFilesInput): Promise<Set<string>> {
    return Promise.resolve(this.commits.changed(input.root, input));
  }

  public treeFile(input: GitTreeFileInput): Promise<GitTreeBlob | null> {
    const made = this.commits.treeOf(input.commit);
    return Promise.resolve(
      made === null
        ? blobAt(this.repositories, input)
        : blobIn(Object.fromEntries(made), input),
    );
  }

  public fetch({ root }: GitRepositoryInput): Promise<boolean> {
    const repository = this.repositories.get(root);
    if (repository === undefined || originMainOf(repository) === null) {
      return Promise.resolve(false);
    }
    this.fetches.set(root, this.fetchesOf(root) + 1);
    fetchInto(repository);
    return Promise.resolve(true);
  }

  public filesOf(root: string): Map<string, string> {
    return this.commits.filesOf(root);
  }

  public commitWorktree(root: string): void {
    this.heads.set(root, this.commits.snapshot(root, null));
  }

  public refsOf(root: string): string[] {
    return this.commits.refsOf(this.repositoryOf(root) ?? root);
  }

  public snapshot({ root, parent }: GitSnapshotInput): Promise<string | null> {
    const known = this.known(root, parent);
    return Promise.resolve(known ? this.commits.snapshot(root, parent) : null);
  }

  public setRef({ root, ref, commit }: GitSetRefInput): Promise<boolean> {
    const known = this.known(root, commit);
    if (known) {
      this.commits.setRef(this.repositoryOf(root) ?? root, { ref, commit });
    }
    return Promise.resolve(known);
  }

  public deleteRefs({ root, prefix }: GitRefPrefixInput): Promise<boolean> {
    const known = this.known(root, FAKE_HEAD);
    this.commits.deleteRefs(this.repositoryOf(root) ?? root, prefix);
    return Promise.resolve(known);
  }

  public changesBetween(input: GitBetweenInput): Promise<GitChange[] | null> {
    const known = this.known(input.root, input.from);
    return Promise.resolve(known ? this.commits.changesBetween(input) : null);
  }

  public mergeTrees(input: GitMergeInput): Promise<GitMerge> {
    const known = this.known(input.root, input.base);
    return Promise.resolve(known ? this.commits.merge(input) : FAILED);
  }

  public takePaths(input: GitTakePathsInput): Promise<string | null> {
    const known = this.known(input.root, input.from);
    return Promise.resolve(known ? this.commits.takePaths(input) : null);
  }

  public writeTree(input: GitBetweenInput): Promise<boolean> {
    const known = this.known(input.root, input.from);
    return Promise.resolve(known && this.commits.writeTree(input.root, input));
  }

  public commitTree(input: GitCommitTreeInput): Promise<string | null> {
    const known = this.known(input.root, input.parent);
    return Promise.resolve(known ? this.commits.commitTree(input) : null);
  }

  public resetHead({ root, commit }: GitResetHeadInput): Promise<boolean> {
    const known = this.known(root, commit);
    if (known) {
      this.heads.set(root, commit);
    }
    return Promise.resolve(known);
  }

  public commitOf({
    root,
    revision,
  }: GitRevisionInput): Promise<string | null> {
    const at = this.known(root, FAKE_HEAD) ? this.repositoryOf(root) : null;
    return Promise.resolve(at && this.commits.commitOf(at, revision));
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
    return Promise.resolve(placeOf(repository, branch));
  }

  private change(root: string, changed: Partial<FakeRepository>): void {
    Object.assign(this.repositories.get(root) ?? {}, changed);
  }

  private repositoryOf(path: string): string | null {
    return repositoryIn(this.repositories, path)?.root ?? null;
  }

  private known(root: string, commit: string): boolean {
    this.commits.known(FAKE_HEAD, new Map());
    return (
      this.repositoryOf(root) !== null && this.commits.treeOf(commit) !== null
    );
  }

  private registered(path: string): RegisteredWorktree | null {
    return registeredIn(this.repositories, path);
  }
}
