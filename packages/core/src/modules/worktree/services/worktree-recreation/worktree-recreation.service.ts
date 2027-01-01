import { basename, dirname, join } from "node:path";

import { Inject, Injectable } from "@nestjs/common";
import {
  GitMissingException,
  GitTooOldException,
} from "@repo/core/libs/exceptions/exception";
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
import type { WorktreeAggregate } from "@repo/core/modules/worktree/domain/worktree/worktree.aggregate";
import { WorktreeHeadService } from "@repo/core/modules/worktree/services/worktree-head/worktree-head.service";
import { WorktreeLineService } from "@repo/core/modules/worktree/services/worktree-line/worktree-line.service";

export interface RecreateWorktreeInput {
  taskId: string;
  repoRoot: string;
  branch: "kept" | "new-from-base";
  codeComes?: () => Promise<(folder: string) => Promise<void>>;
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
  | { kind: "recreated"; from: "local" | "remote" | "base" | "commit" }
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
  worktree: WorktreeAggregate;
}

interface Candidate extends RecreationInLine {
  stale: GitWorktreeEntry | null;
  name: string;
  commit: string | null;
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

function headOf(
  { worktree, branch }: RecreationInLine,
  here: GitWorktreeEntry | null,
): { name: string; commit: string | null } {
  if (branch !== "kept") {
    return { name: worktree.branch, commit: null };
  }
  if (typeof here?.head !== "string") {
    return { name: worktree.branch, commit: worktree.detachedCommit };
  }
  return here.branch === null
    ? { name: worktree.branch, commit: here.head }
    : { name: here.branch, commit: null };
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
    private readonly heads: WorktreeHeadService,
    logging: LoggingService,
  ) {
    this.logger = logging.child({ context: "worktree" });
  }

  public async recreate(
    input: RecreateWorktreeInput,
  ): Promise<WorktreeRecreation> {
    const queued = await this.worktrees.getById(input.taskId);
    if (queued?.isReady() !== true) {
      return NO_WORKTREE;
    }
    if (!queued.ownsFolder()) {
      return { kind: "already-registered", branch: queued.branch };
    }
    const recreation = await this.inTurn(input);
    if (recreation.kind !== "branch-elsewhere") {
      return recreation;
    }
    const leaving = await this.leavingAt(recreation.path);
    if (leaving === null) {
      return recreation;
    }
    await this.line.at(leaving, () => Promise.resolve());
    return this.inTurn(input);
  }

  public async branchOf({
    taskId,
    repoRoot,
  }: WorktreeBranchInput): Promise<WorktreeBranch | null> {
    const worktree = await this.worktrees.getById(taskId);
    if (worktree?.ownsFolder() !== true) {
      return null;
    }
    try {
      const [place, base] = await Promise.all([
        worktree.detachedCommit === null
          ? this.git.branchPlace({ root: repoRoot, branch: worktree.branch })
          : ("local" as const),
        this.baseOf({ repoRoot, worktree }),
      ]);
      return { name: worktree.branch, place, base: base.name };
    } catch (error) {
      this.logger.warn("the branch of a task could not be read", {
        taskId,
        err: error,
      });
      return null;
    }
  }

  private inTurn(input: RecreateWorktreeInput): Promise<WorktreeRecreation> {
    return this.line.onRecreation(input.taskId, async (worktree) => {
      if (worktree === null) {
        return NO_WORKTREE;
      }
      return this.recreateInLine({ ...input, worktree }).catch(
        (error: unknown) => this.failed(error),
      );
    });
  }

  private async leavingAt(path: string): Promise<string | null> {
    for (const busy of this.line.busyPaths()) {
      const real = await this.disk.realPath(dirname(busy));
      if (
        busy === path ||
        (real !== null && join(real, basename(busy)) === path)
      ) {
        return busy;
      }
    }
    return null;
  }

  private async recreateInLine(
    input: RecreationInLine,
  ): Promise<WorktreeRecreation> {
    const { repoRoot, worktree } = input;
    const { path } = worktree;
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
        : this.alreadyThere(input, here);
    }
    const { name, commit } = headOf(input, here);
    if (commit !== null) {
      return this.checked({ ...input, stale: here, name, commit, place: null });
    }
    const elsewhere = entries.find(
      (entry) => entry !== here && entry.branch === name,
    );
    if (elsewhere !== undefined) {
      return { kind: "branch-elsewhere", path: elsewhere.path };
    }
    const place = await this.git.branchPlace({ root: repoRoot, branch: name });
    return this.checked({ ...input, stale: here, name, commit, place });
  }

  private async alreadyThere(
    { taskId, repoRoot, worktree }: RecreationInLine,
    here: GitWorktreeEntry,
  ): Promise<WorktreeRecreation> {
    if (here.locked !== this.guard.lockReason(taskId)) {
      return { kind: "already-registered", branch: here.branch };
    }
    if (here.branch !== null) {
      await this.heads.remember(worktree, here);
    }
    await this.heads.back({ worktree, repoRoot, entry: here });
    return { kind: "already-registered", branch: worktree.branch };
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
    if (candidate.commit !== null) {
      return this.added({ ...candidate, place });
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
    const { taskId, repoRoot, worktree, name, commit, stale, place } = addition;
    const { path } = worktree;
    const reason = this.guard.lockReason(taskId);
    if (stale !== null) {
      if (!(await this.heads.held({ taskId, repoRoot, entry: stale }))) {
        return UNKNOWN;
      }
      if (addition.branch === "kept") {
        await this.heads.remember(worktree, stale);
      }
    }
    const kept = addition.branch === "kept";
    const base = commit ?? (kept ? name : (await this.baseOf(addition)).ref);
    const held =
      stale !== null && stale.locked !== null
        ? { root: repoRoot, path: stale.path }
        : null;
    if (held !== null && !(await this.git.unlockWorktree(held))) {
      return UNKNOWN;
    }
    const came = await this.codeComing(addition);
    let failure: GitFailure | null = "unknown";
    try {
      failure = await this.git.addWorktree({
        root: repoRoot,
        path,
        branch: commit === null ? name : null,
        base,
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
    await came(path);
    const entry = await this.locked({ repoRoot, path, reason });
    if (entry !== null) {
      await this.heads.back({ worktree, repoRoot, entry });
    }
    return {
      kind: "recreated",
      from: commit === null ? (place ?? "base") : "commit",
    };
  }

  private async codeComing({
    commit,
    place,
    codeComes,
  }: Addition): Promise<(folder: string) => Promise<void>> {
    const isOwnCode = commit !== null || place === "local";
    return isOwnCode || codeComes === undefined
      ? () => Promise.resolve()
      : codeComes();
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
  }): Promise<GitWorktreeEntry | null> {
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
    return entry ?? null;
  }

  private async baseOf({
    repoRoot,
    worktree: { startRef },
  }: Pick<RecreationInLine, "repoRoot" | "worktree">): Promise<{
    name: string;
    ref: string;
  }> {
    const started =
      startRef === null ? null : await this.git.refAt(repoRoot, startRef);
    if (startRef !== null && started !== null) {
      return { name: started.name, ref: startRef };
    }
    const base = (await this.git.defaultBase(repoRoot)) ?? "HEAD";
    return { name: base, ref: base };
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
