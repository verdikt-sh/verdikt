import { Inject, Injectable } from "@nestjs/common";
import {
  GitMissingException,
  GitTooOldException,
} from "@repo/core/libs/exceptions/exception";
import {
  GIT_HISTORY_PORT,
  type GitFileCommit,
  type GitFileHistoryInput,
  type GitHistoryPort,
} from "@repo/core/modules/git/adapters/git-history/git-history.port";
import {
  GIT_STORAGE_PORT,
  type GitRefSize,
  type GitRefSizesInput,
  type GitStoragePort,
} from "@repo/core/modules/git/adapters/git-storage/git-storage.port";
import {
  GIT_SWITCH_PORT,
  type GitCheckoutInput,
  type GitCheckpoint,
  type GitCheckpointInput,
  type GitListedRef,
  type GitIgnoredInput,
  type GitLocksInput,
  type GitNewBranchInput,
  type GitObstacle,
  type GitOperation,
  type GitPathsSnapshotInput,
  type GitSwitchPort,
} from "@repo/core/modules/git/adapters/git-switch/git-switch.port";
import {
  type AddDetachedWorktreeInput,
  type AddWorktreeInput,
  GIT_PORT,
  type GitBaseRef,
  type GitBetweenInput,
  type GitBranchInput,
  type GitBranchPlace,
  type GitBranchRef,
  type GitChange,
  type GitCommitTreeInput,
  type GitConflictFile,
  type GitFailure,
  type GitPort,
  type GitLockInput,
  type GitMerge,
  type GitMergeInput,
  type GitRefPrefixInput,
  type GitRemoval,
  type GitRemoveInput,
  type GitRepository,
  type GitResetHeadInput,
  type GitRevisionInput,
  type GitSetRefInput,
  type GitTakePathsInput,
  type GitSnapshotInput,
  type GitTreeBlob,
  type GitPathsInput,
  type GitChangedFilesInput,
  type GitTreeFile,
  type GitTreeFileInput,
  type GitRestoreInput,
  type GitTreeFilesInput,
  type GitUncommitted,
  type GitUncommittedInput,
  type GitWorktreeEntry,
  type GitWorktreePathInput,
  type UncommittedFile,
} from "@repo/core/modules/git/adapters/git/git.port";
import { ShellEnvironmentService } from "@repo/core/modules/shell-environment/shell-environment.service";

export type {
  GitFileCommit,
  GitBaseRef,
  GitBranchPlace,
  GitBranchRef,
  GitChange,
  GitConflictFile,
  GitCheckpoint,
  GitFailure,
  GitListedRef,
  GitMerge,
  GitObstacle,
  GitOperation,
  GitRemoval,
  GitRepository,
  GitTreeBlob,
  GitTreeFile,
  GitUncommitted,
  GitWorktreeEntry,
  UncommittedFile,
};
export type GitCommittedFileInput = Omit<GitFileHistoryInput, "git">;
export type GitCommitFilesInput = Omit<GitTreeFilesInput, "git">;
export type GitCommitFileInput = Omit<GitTreeFileInput, "git">;
export type GitFilePathsInput = Omit<GitPathsInput, "git">;
export type GitFilesChangedInput = Omit<GitChangedFilesInput, "git">;
export type GitFilesRestoreInput = Omit<GitRestoreInput, "git">;
export type { GitRefSize };

export type GitWorktreeSnapshotInput = Omit<GitSnapshotInput, "git">;
export type GitRefInput = Omit<GitSetRefInput, "git">;
export type GitRefsInput = Omit<GitRefPrefixInput, "git">;
export type GitCommitsInput = Omit<GitBetweenInput, "git">;
export type GitThreeWayInput = Omit<GitMergeInput, "git">;
export type GitPathsTakenInput = Omit<GitTakePathsInput, "git">;
export type GitTreeCommitInput = Omit<GitCommitTreeInput, "git">;
export type GitHeadResetInput = Omit<GitResetHeadInput, "git">;
export type GitCommitOfInput = Omit<GitRevisionInput, "git">;
export type GitSwitchCheckpointInput = Omit<GitCheckpointInput, "git">;
export type GitDiskPathsInput = Omit<GitPathsSnapshotInput, "git">;
export type GitLocksClearedInput = Omit<GitLocksInput, "git">;
export type GitIgnoredPathsInput = Omit<GitIgnoredInput, "git">;
export type GitBranchMadeInput = Omit<GitNewBranchInput, "git">;
export type GitHeadSwitchInput = Omit<GitCheckoutInput, "git">;

export type GitWorktreeInput = Omit<AddWorktreeInput, "git">;
export type GitDetachedWorktreeInput = Omit<AddDetachedWorktreeInput, "git">;
export type GitWorktreeLockInput = Omit<GitLockInput, "git">;
export type GitWorktreeUnlockInput = Omit<GitWorktreePathInput, "git">;
export type GitWorktreeRemoveInput = Omit<GitRemoveInput, "git">;
export type GitWorktreeUncommittedInput = Omit<GitUncommittedInput, "git">;
export type GitWorktreeBranchInput = Omit<GitBranchInput, "git">;

const APPLE_SHIM = "/usr/bin/git";
const LOWEST_VERSION = [2, 38] as const;
const PRINTED_VERSION = /git version (\d+)\.(\d+)/u;

interface Version {
  major: number;
  minor: number;
}

function readVersion(printed: string): Version | null {
  const match = PRINTED_VERSION.exec(printed);
  return match === null
    ? null
    : { major: Number(match[1]), minor: Number(match[2]) };
}

function isTooOld({ major, minor }: Version): boolean {
  const [lowestMajor, lowestMinor] = LOWEST_VERSION;
  return major < lowestMajor || (major === lowestMajor && minor < lowestMinor);
}

@Injectable()
export class GitService {
  private probing: Promise<string> | null = null;

  public constructor(
    @Inject(GIT_PORT) private readonly port: GitPort,
    private readonly shellEnvironment: ShellEnvironmentService,
    @Inject(GIT_SWITCH_PORT) private readonly switches: GitSwitchPort,
    @Inject(GIT_HISTORY_PORT) private readonly history: GitHistoryPort,
    @Inject(GIT_STORAGE_PORT) private readonly stored: GitStoragePort,
  ) {}

  public async findRepository(folder: string): Promise<GitRepository | null> {
    return this.port.findRepository({ git: await this.probe(), folder });
  }

  public async userName(root: string): Promise<string | null> {
    return this.port.userName({ git: await this.probe(), root });
  }

  public async remoteUrls(root: string): Promise<string[]> {
    return this.port.remoteUrls({ git: await this.probe(), root });
  }

  public async originUrl(root: string): Promise<string | null> {
    return this.port.originUrl({ git: await this.probe(), root });
  }

  public async head(path: string): Promise<string | null> {
    return this.port.head({ git: await this.probe(), root: path });
  }

  public async currentBranch(root: string): Promise<string | null> {
    return this.port.currentBranch({ git: await this.probe(), root });
  }

  public async restoreFiles(input: GitFilesRestoreInput): Promise<boolean> {
    return this.port.restoreFiles({ ...input, git: await this.probe() });
  }

  public async snapshot(
    input: GitWorktreeSnapshotInput,
  ): Promise<string | null> {
    return this.port.snapshot({ ...input, git: await this.probe() });
  }

  public async setRef(input: GitRefInput): Promise<boolean> {
    return this.port.setRef({ ...input, git: await this.probe() });
  }

  public async deleteRefs(input: GitRefsInput): Promise<boolean> {
    return this.port.deleteRefs({ ...input, git: await this.probe() });
  }

  public async changesBetween(
    input: GitCommitsInput,
  ): Promise<GitChange[] | null> {
    return this.port.changesBetween({ ...input, git: await this.probe() });
  }

  public async mergeTrees(input: GitThreeWayInput): Promise<GitMerge> {
    return this.port.mergeTrees({ ...input, git: await this.probe() });
  }

  public async takePaths(input: GitPathsTakenInput): Promise<string | null> {
    return this.port.takePaths({ ...input, git: await this.probe() });
  }

  public async commitTree(input: GitTreeCommitInput): Promise<string | null> {
    return this.port.commitTree({ ...input, git: await this.probe() });
  }

  public async writeTree(input: GitCommitsInput): Promise<boolean> {
    return this.port.writeTree({ ...input, git: await this.probe() });
  }

  public async resetHead(input: GitHeadResetInput): Promise<boolean> {
    return this.port.resetHead({ ...input, git: await this.probe() });
  }

  public async commitOf(input: GitCommitOfInput): Promise<string | null> {
    return this.port.commitOf({ ...input, git: await this.probe() });
  }

  public async operationIn(root: string): Promise<GitOperation | null> {
    return this.switches.operation({ git: await this.probe(), root });
  }

  public async checkpoint(
    input: GitSwitchCheckpointInput,
  ): Promise<GitCheckpoint | null> {
    return this.switches.checkpoint({ ...input, git: await this.probe() });
  }

  public async ignoredIn(input: GitIgnoredPathsInput): Promise<string[]> {
    return this.switches.ignoredIn({ ...input, git: await this.probe() });
  }

  public async clearLocks(input: GitLocksClearedInput): Promise<boolean> {
    return this.switches.clearLocks({ ...input, git: await this.probe() });
  }

  public async snapshotPaths(input: GitDiskPathsInput): Promise<string | null> {
    return this.switches.snapshotPaths({ ...input, git: await this.probe() });
  }

  public async obstacleBetween(
    input: GitCommitsInput,
  ): Promise<GitObstacle | null> {
    return this.switches.obstacle({ ...input, git: await this.probe() });
  }

  public async createBranch(input: GitBranchMadeInput): Promise<boolean> {
    return this.switches.createBranch({ ...input, git: await this.probe() });
  }

  public async dropBranch(input: GitBranchMadeInput): Promise<boolean> {
    return this.switches.dropBranch({ ...input, git: await this.probe() });
  }

  public async checkOut(input: GitHeadSwitchInput): Promise<boolean> {
    return this.switches.checkOut({ ...input, git: await this.probe() });
  }

  public async refsUnder(input: GitRefsInput): Promise<GitListedRef[]> {
    return this.switches.refsUnder({ ...input, git: await this.probe() });
  }

  public async baseRef(root: string): Promise<GitBaseRef | null> {
    return this.port.baseRef({ git: await this.probe(), root });
  }

  public async refAt(root: string, ref: string): Promise<GitBaseRef | null> {
    return this.port.refAt({ git: await this.probe(), root, ref });
  }

  public async branchRefs(root: string): Promise<GitBranchRef[]> {
    return this.port.branchRefs({ git: await this.probe(), root });
  }

  public async mergeBase(input: GitCommitsInput): Promise<string | null> {
    return this.port.mergeBase({ ...input, git: await this.probe() });
  }

  public async remoteRefsFolder(root: string): Promise<string | null> {
    return this.port.remoteRefsFolder({ git: await this.probe(), root });
  }

  public async treeFiles(
    input: GitCommitFilesInput,
  ): Promise<GitTreeFile[] | null> {
    return this.port.treeFiles({ ...input, git: await this.probe() });
  }

  public async ignoredPaths(
    input: GitFilePathsInput,
  ): Promise<Set<string> | null> {
    return this.port.ignoredPaths({ ...input, git: await this.probe() });
  }

  public async setAsideFiles(
    input: GitFilePathsInput,
  ): Promise<Set<string> | null> {
    return this.port.setAsideFiles({ ...input, git: await this.probe() });
  }

  public async recasedFiles(
    input: GitFilesChangedInput,
  ): Promise<Set<string> | null> {
    return this.port.recasedFiles({ ...input, git: await this.probe() });
  }

  public async ignoredFiles(root: string): Promise<string[] | null> {
    return this.port.ignored.list({ root, git: await this.probe() });
  }

  public async seenFiles(root: string): Promise<string[] | null> {
    return this.port.ignored.seen({ root, git: await this.probe() });
  }

  public async onlyIgnored(
    input: GitFilePathsInput,
  ): Promise<Set<string> | null> {
    return this.port.ignored.among({ ...input, git: await this.probe() });
  }

  public async heldFiles(
    input: GitFilePathsInput,
  ): Promise<Set<string> | null> {
    return this.port.heldFiles({ ...input, git: await this.probe() });
  }

  public async changedFiles(
    input: GitFilesChangedInput,
  ): Promise<Set<string> | null> {
    return this.port.changedFiles({ ...input, git: await this.probe() });
  }

  public async lastCommitOf(
    input: GitCommittedFileInput,
  ): Promise<GitFileCommit | null> {
    return this.history.lastCommitOf({ ...input, git: await this.probe() });
  }

  public async refSizes(
    input: Omit<GitRefSizesInput, "git">,
  ): Promise<GitRefSize[] | null> {
    return this.stored.refSizes({ ...input, git: await this.probe() });
  }

  public async treeFile(
    input: GitCommitFileInput,
  ): Promise<GitTreeBlob | null> {
    return this.port.treeFile({ ...input, git: await this.probe() });
  }

  public async fetch(root: string, remote: string): Promise<boolean> {
    return this.port.fetch({ git: await this.probe(), root, remote });
  }

  public async defaultBase(root: string): Promise<string | null> {
    return this.port.defaultBase({ git: await this.probe(), root });
  }

  public async branches(root: string): Promise<string[]> {
    return this.port.branches({ git: await this.probe(), root });
  }

  public async addWorktree(
    input: GitWorktreeInput,
  ): Promise<GitFailure | null> {
    return this.port.addWorktree({ ...input, git: await this.probe() });
  }

  public async addDetachedWorktree(
    input: GitDetachedWorktreeInput,
  ): Promise<boolean> {
    return this.port.addDetachedWorktree({ ...input, git: await this.probe() });
  }

  public async worktrees(root: string): Promise<GitWorktreeEntry[] | null> {
    return this.port.worktrees({ git: await this.probe(), root });
  }

  public async lockWorktree(input: GitWorktreeLockInput): Promise<boolean> {
    return this.port.lockWorktree({ ...input, git: await this.probe() });
  }

  public async unlockWorktree(input: GitWorktreeUnlockInput): Promise<boolean> {
    return this.port.unlockWorktree({ ...input, git: await this.probe() });
  }

  public async removeWorktree(
    input: GitWorktreeRemoveInput,
  ): Promise<GitRemoval> {
    return this.port.removeWorktree({ ...input, git: await this.probe() });
  }

  public async uncommitted(
    input: GitWorktreeUncommittedInput,
  ): Promise<GitUncommitted> {
    return this.port.uncommitted({ ...input, git: await this.probe() });
  }

  public async branchPlace(
    input: GitWorktreeBranchInput,
  ): Promise<GitBranchPlace | null> {
    return this.port.branchPlace({ ...input, git: await this.probe() });
  }

  private probe(): Promise<string> {
    this.probing ??= this.findGit().catch((error: unknown) => {
      this.probing = null;
      throw error;
    });
    return this.probing;
  }

  private async findGit(): Promise<string> {
    await this.shellEnvironment.whenUsable();
    const searchPath = this.shellEnvironment.agentEnvironment({}).PATH ?? "";
    const git = await this.port.locate(searchPath);
    if (git === null) {
      throw new GitMissingException("no git on the PATH");
    }
    if (git === APPLE_SHIM && !(await this.port.developerToolsInstalled())) {
      throw new GitMissingException(
        "/usr/bin/git is a shim and the developer tools are not installed",
      );
    }
    const printed = await this.port.version(git);
    const version = printed === null ? null : readVersion(printed);
    if (printed === null || version === null) {
      throw new GitMissingException(`${git} did not print a version`, {
        metadata: { printed },
      });
    }
    if (isTooOld(version)) {
      throw new GitTooOldException(`${git} is too old: ${printed}`, {
        metadata: { printed },
      });
    }
    return git;
  }
}
