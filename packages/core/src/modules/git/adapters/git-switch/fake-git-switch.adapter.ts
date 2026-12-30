import { createHash } from "node:crypto";

import type {
  GitCheckoutInput,
  GitCheckpoint,
  GitCheckpointInput,
  GitIgnoredInput,
  GitListedRef,
  GitLocksInput,
  GitNewBranchInput,
  GitObstacle,
  GitOperation,
  GitPathsSnapshotInput,
  GitSwitchPort,
} from "@repo/core/modules/git/adapters/git-switch/git-switch.port";
import type { FakeGitAdapter } from "@repo/core/modules/git/adapters/git/fake-git.adapter";
import type {
  GitBetweenInput,
  GitRefPrefixInput,
  GitRepositoryInput,
} from "@repo/core/modules/git/adapters/git/git.port";

function treeNameOf(files: ReadonlyMap<string, string>): string {
  const sorted = [...files].toSorted(([a], [b]) => a.localeCompare(b));
  return createHash("sha1").update(JSON.stringify(sorted)).digest("hex");
}

export class FakeGitSwitchAdapter implements GitSwitchPort {
  public readonly operations = new Map<string, GitOperation>();
  public readonly obstacles = new Map<string, GitObstacle>();
  public readonly ignored = new Set<string>();
  private readonly created = new Map<string, string>();

  public constructor(private readonly git: FakeGitAdapter) {}

  public operation({ root }: GitRepositoryInput): Promise<GitOperation | null> {
    return Promise.resolve(this.operations.get(root) ?? null);
  }

  public async checkpoint({
    git,
    root,
    message,
  }: GitCheckpointInput): Promise<GitCheckpoint | null> {
    const head = this.git.headOf(root);
    const commit =
      head === null
        ? null
        : await this.git.snapshot({ git, root, message, parent: head });
    return head === null || commit === null
      ? null
      : {
          commit,
          tree: treeNameOf(this.git.filesOf(root)),
          head,
          branch: await this.branchAt(root),
        };
  }

  public ignoredIn({ paths }: GitIgnoredInput): Promise<string[]> {
    return Promise.resolve(paths.filter((path) => this.ignored.has(path)));
  }

  public clearLocks({ root }: GitLocksInput): Promise<boolean> {
    if (this.operations.get(root) === "locked") {
      this.operations.delete(root);
    }
    return Promise.resolve(true);
  }

  public async snapshotPaths({
    base,
    paths,
    message,
    ...repo
  }: GitPathsSnapshotInput): Promise<string | null> {
    const there = await this.git.snapshot({ ...repo, parent: base, message });
    const tree =
      there === null
        ? null
        : await this.git.takePaths({ ...repo, tree: base, from: there, paths });
    return tree === null
      ? null
      : this.git.commitTree({ ...repo, tree, parent: base, message });
  }

  public obstacle({ root }: GitBetweenInput): Promise<GitObstacle | null> {
    return Promise.resolve(this.obstacles.get(root) ?? null);
  }

  public async createBranch({
    root,
    branch,
    commit,
  }: GitNewBranchInput): Promise<boolean> {
    const known = await this.git.branches({
      git: "",
      root: await this.mainOf(root),
    });
    if (known.includes(branch)) {
      return false;
    }
    const before = await this.branchAt(root);
    this.git.switchTo(root, branch);
    this.git.switchTo(root, before);
    this.created.set(branch, commit);
    return true;
  }

  public async dropBranch({
    root,
    branch,
    commit,
  }: GitNewBranchInput): Promise<boolean> {
    if (this.created.get(branch) !== commit) {
      return false;
    }
    this.git.dropBranch(await this.mainOf(root), branch);
    return this.created.delete(branch);
  }

  public checkOut({
    root,
    branch,
    commit,
  }: GitCheckoutInput): Promise<boolean> {
    this.git.switchTo(root, branch);
    this.git.moveHead(root, commit);
    return Promise.resolve(true);
  }

  public async refsUnder({
    git,
    root,
    prefix,
  }: GitRefPrefixInput): Promise<GitListedRef[]> {
    const refs = this.git.refsOf(root).filter((ref) => ref.startsWith(prefix));
    const listed = await Promise.all(
      refs.map(async (ref) => ({
        ref,
        commit: await this.git.commitOf({ git, root, revision: ref }),
        parent: await this.git.commitOf({ git, root, revision: `${ref}^1` }),
      })),
    );
    return listed.flatMap(({ ref, commit, parent }) =>
      commit === null ? [] : [{ ref, commit, parent, at: new Date(0) }],
    );
  }

  private async branchAt(root: string): Promise<string | null> {
    const listed = await this.git.worktrees({ git: "", root });
    return listed?.find(({ path }) => path === root)?.branch ?? null;
  }

  private async mainOf(root: string): Promise<string> {
    const listed = await this.git.worktrees({ git: "", root });
    return listed?.find(({ main }) => main)?.path ?? root;
  }
}
