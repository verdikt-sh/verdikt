import { dirname } from "node:path";

import { Inject, Injectable } from "@nestjs/common";
import {
  GitMissingException,
  GitTooOldException,
} from "@repo/core/libs/exceptions/exception";
import { ClockService } from "@repo/core/modules/clock/clock.service";
import {
  type GitBranchPlace,
  type GitFailure,
  type GitWorktreeEntry,
  GitService,
} from "@repo/core/modules/git/git.service";
import type { LoggerPort } from "@repo/core/modules/logging/adapters/logger/logger.port";
import { LoggingService } from "@repo/core/modules/logging/logging.service";
import {
  WORKTREE_DISK_PORT,
  type WorktreeDiskPort,
} from "@repo/core/modules/worktree/adapters/worktree-disk/worktree-disk.port";
import {
  WORKTREE_REPOSITORY,
  type WorktreeRepositoryPort,
} from "@repo/core/modules/worktree/database/worktree/worktree.repository.port";
import { WorktreeRemovalDomainService } from "@repo/core/modules/worktree/domain/services/worktree-removal/worktree-removal.domain-service";
import type { WorktreeBase } from "@repo/core/modules/worktree/domain/worktree/worktree.aggregate";
import { WorktreeLineService } from "@repo/core/modules/worktree/services/worktree-line/worktree-line.service";

export interface RecreateWorktreeInput {
  taskId: string;
  repoRoot: string;
  branch: "kept" | "new-from-base";
}

export interface WorktreeBranchInput {
  taskId: string;
  repoRoot: string;
}

export interface WorktreeBranch {
  name: string;
  place: GitBranchPlace | null;
  base: string;
}

export type WorktreeRecreation =
  | { kind: "recreated"; from: "local" | "remote" | "base" }
  | { kind: "no-worktree" }
  | { kind: "already-registered"; branch: string | null }
  | { kind: "path-occupied" }
  | { kind: "branch-elsewhere"; path: string }
  | { kind: "locked-by-other" }
  | { kind: "branch-missing" }
  | { kind: "branch-ambiguous" }
  | { kind: "branch-unavailable" }
  | {
      kind:
        | "repo-missing"
        | "base-missing"
        | "timed-out"
        | "git-missing"
        | "git-too-old"
        | "unknown";
    };

interface RecreationInLine extends RecreateWorktreeInput {
  path: string;
  name: string;
  recorded: WorktreeBase | null;
}

interface Candidate extends RecreationInLine {
  stale: GitWorktreeEntry | null;
  place: GitBranchPlace | null;
}

interface Addition extends Candidate {
  place: "local" | "remote" | null;
}

const NO_WORKTREE: WorktreeRecreation = { kind: "no-worktree" };
const UNKNOWN: WorktreeRecreation = { kind: "unknown" };

function recreationOf(failure: GitFailure): WorktreeRecreation {
  return { kind: failure === "path-taken" ? "path-occupied" : failure };
}

@Injectable()
export class WorktreeRecreationService {
  private readonly logger: LoggerPort;

  public constructor(
    @Inject(WORKTREE_REPOSITORY)
    private readonly worktrees: WorktreeRepositoryPort,
    @Inject(WORKTREE_DISK_PORT) private readonly disk: WorktreeDiskPort,
    private readonly git: GitService,
    private readonly guard: WorktreeRemovalDomainService,
    private readonly line: WorktreeLineService,
    private readonly clock: ClockService,
    logging: LoggingService,
  ) {
    this.logger = logging.child({ context: "worktree" });
  }

  public async recreate(
    input: RecreateWorktreeInput,
  ): Promise<WorktreeRecreation> {
    const queued = await this.worktrees.getById(input.taskId);
    if (queued === null || !queued.isReady()) {
      return NO_WORKTREE;
    }
    return this.line.run(dirname(queued.path), async () => {
      const worktree = await this.worktrees.getById(input.taskId);
      if (worktree === null || !worktree.isReady()) {
        return NO_WORKTREE;
      }
      const { path, branch: name, base: recorded } = worktree;
      return this.recreateInLine({ ...input, path, name, recorded }).catch(
        (error: unknown) => this.failed(error),
      );
    });
  }

  public async branchOf({
    taskId,
    repoRoot,
  }: WorktreeBranchInput): Promise<WorktreeBranch | null> {
    const worktree = await this.worktrees.getById(taskId);
    if (worktree === null || !worktree.isReady()) {
      return null;
    }
    try {
      const [place, base] = await Promise.all([
        this.git.branchPlace({ root: repoRoot, branch: worktree.branch }),
        this.baseRefOf(repoRoot, worktree.base),
      ]);
      return { name: worktree.branch, place, base };
    } catch (error) {
      this.logger.warn("the branch of a task could not be read", {
        taskId,
        err: error,
      });
      return null;
    }
  }

  private async recreateInLine(
    input: RecreationInLine,
  ): Promise<WorktreeRecreation> {
    const { repoRoot, path, name } = input;
    const entries = await this.git.worktrees(repoRoot);
    if (entries === null) {
      return this.unlisted(repoRoot);
    }
    const [real, presence] = await Promise.all([
      this.disk.realPath(path),
      this.disk.presence(path),
    ]);
    const here =
      entries.find(
        (entry) => !entry.main && (entry.path === path || entry.path === real),
      ) ?? null;
    if (presence === "unknown") {
      return UNKNOWN;
    }
    if (presence === "present") {
      return here === null
        ? { kind: "path-occupied" }
        : { kind: "already-registered", branch: here.branch };
    }
    const elsewhere = entries.find(
      (entry) => entry !== here && entry.branch === name,
    );
    if (elsewhere !== undefined) {
      return { kind: "branch-elsewhere", path: elsewhere.path };
    }
    const place = await this.git.branchPlace({ root: repoRoot, branch: name });
    return this.checked({ ...input, stale: here, place });
  }

  private async checked(candidate: Candidate): Promise<WorktreeRecreation> {
    const { stale, place } = candidate;
    if (place === "ambiguous") {
      return { kind: "branch-ambiguous" };
    }
    const lock = stale?.locked ?? null;
    if (lock !== null && lock !== this.guard.lockReason(candidate.taskId)) {
      return { kind: "locked-by-other" };
    }
    if (candidate.branch === "kept" && place === null) {
      return { kind: "branch-missing" };
    }
    if (candidate.branch === "new-from-base" && place !== null) {
      return { kind: "branch-unavailable" };
    }
    return this.added({ ...candidate, place });
  }

  private async added(addition: Addition): Promise<WorktreeRecreation> {
    const { taskId, repoRoot, path, name, stale, place } = addition;
    const reason = this.guard.lockReason(taskId);
    const held =
      stale !== null && stale.locked !== null
        ? { root: repoRoot, path: stale.path }
        : null;
    if (held !== null && !(await this.git.unlockWorktree(held))) {
      return UNKNOWN;
    }
    const kept = addition.branch === "kept";
    const ref = kept ? name : await this.baseRefOf(repoRoot, addition.recorded);
    let failure: GitFailure | null = "unknown";
    try {
      failure = await this.git.addWorktree({
        root: repoRoot,
        path,
        branch: name,
        base: ref,
        lockReason: reason,
        create: !kept,
        force: stale !== null,
      });
    } finally {
      if (failure !== null && held !== null) {
        await this.relocked({ ...held, reason });
      }
    }
    if (failure !== null) {
      return recreationOf(failure);
    }
    await this.locked({ repoRoot, path, reason });
    if (!kept) {
      await this.recordRecreatedBase({ taskId, repoRoot, name, ref });
    }
    return { kind: "recreated", from: place ?? "base" };
  }

  private async recordRecreatedBase({
    taskId,
    repoRoot,
    name,
    ref,
  }: {
    taskId: string;
    repoRoot: string;
    name: string;
    ref: string;
  }): Promise<void> {
    try {
      const [worktree, commit] = await Promise.all([
        this.worktrees.getById(taskId),
        this.git.commitOf(repoRoot, name),
      ]);
      if (worktree === null || commit === null) {
        return;
      }
      worktree.recreatedFrom({ ref, commit }, this.clock.now());
      await this.worktrees.save(worktree);
    } catch (error) {
      this.logger.warn(
        "the base a recreated worktree started from could not be recorded",
        {
          taskId,
          err: error,
        },
      );
    }
  }

  private async relocked(entry: {
    root: string;
    path: string;
    reason: string;
  }): Promise<void> {
    const message = "a stale worktree entry could not be locked again";
    try {
      if (!(await this.git.lockWorktree(entry))) {
        this.logger.warn(message, { path: entry.path });
      }
    } catch (error) {
      this.logger.warn(message, { path: entry.path, err: error });
    }
  }

  private async locked({
    repoRoot,
    path,
    reason,
  }: {
    repoRoot: string;
    path: string;
    reason: string;
  }): Promise<void> {
    const [entries, real] = await Promise.all([
      this.git.worktrees(repoRoot),
      this.disk.realPath(path),
    ]);
    const entry = entries?.find(
      (found) => found.path === path || found.path === real,
    );
    if (entry?.locked === null) {
      await this.git.lockWorktree({ root: repoRoot, path: entry.path, reason });
    }
  }

  private async baseRefOf(
    repoRoot: string,
    recorded: WorktreeBase | null,
  ): Promise<string> {
    if (
      recorded !== null &&
      (await this.git.commitOf(repoRoot, recorded.ref)) !== null
    ) {
      return recorded.ref;
    }
    return (await this.git.defaultBase(repoRoot)) ?? "HEAD";
  }

  private async unlisted(repoRoot: string): Promise<WorktreeRecreation> {
    const presence = await this.disk.presence(repoRoot);
    const repository =
      presence === "present" ? await this.git.findRepository(repoRoot) : null;
    if (presence !== "unknown" && repository === null) {
      return { kind: "repo-missing" };
    }
    this.logger.warn("the worktrees of a repository could not be listed", {
      repoRoot,
    });
    return UNKNOWN;
  }

  private failed(error: unknown): WorktreeRecreation {
    if (error instanceof GitMissingException) {
      return { kind: "git-missing" };
    }
    if (error instanceof GitTooOldException) {
      return { kind: "git-too-old" };
    }
    this.logger.error("a worktree could not be recreated", { err: error });
    return UNKNOWN;
  }
}
