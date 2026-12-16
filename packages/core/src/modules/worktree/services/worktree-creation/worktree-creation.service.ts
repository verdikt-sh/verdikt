import { join } from "node:path";

import { Inject, Injectable } from "@nestjs/common";
import { EventBus } from "@nestjs/cqrs";
import {
  GitMissingException,
  GitTooOldException,
} from "@repo/core/libs/exceptions/exception";
import { ClockService } from "@repo/core/modules/clock/clock.service";
import {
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
import { BranchNameDomainService } from "@repo/core/modules/worktree/domain/services/branch-name/branch-name.domain-service";
import { WorktreePathDomainService } from "@repo/core/modules/worktree/domain/services/worktree-path/worktree-path.domain-service";
import { WorktreeRemovalDomainService } from "@repo/core/modules/worktree/domain/services/worktree-removal/worktree-removal.domain-service";
import { WorktreeReadyEvent } from "@repo/core/modules/worktree/domain/worktree/worktree-ready.event";
import {
  WorktreeAggregate,
  type WorktreeBase,
  type WorktreeFailure,
} from "@repo/core/modules/worktree/domain/worktree/worktree.aggregate";
import {
  type LockedCopiesProvider,
  WorktreeLockedCopiesService,
} from "@repo/core/modules/worktree/services/worktree-locked-copies/worktree-locked-copies.service";

export type WorktreeBaseProvider = () => Promise<WorktreeBase | null>;

export interface CreateWorktreeInput {
  taskId: string;
  repoId: string;
  repoRoot: string;
  repoName: string;
  title: string;
  prompt: string;
  lockedCopies?: LockedCopiesProvider;
  lockedFolder?: string | null;
  base?: WorktreeBaseProvider;
}

interface RepositoryFacts {
  userName: string | null;
  branches: string[];
  base: string;
  entries: GitWorktreeEntry[];
}

interface RepositoryRead {
  facts: RepositoryFacts;
  failure: WorktreeFailure | null;
}

const NO_FACTS: RepositoryFacts = {
  userName: null,
  branches: [],
  base: "HEAD",
  entries: [],
};

interface WorktreeBuildSetup {
  folder: string;
  base: WorktreeBase | null;
}

@Injectable()
export class WorktreeCreationService {
  private readonly logger: LoggerPort;

  public constructor(
    @Inject(WORKTREE_REPOSITORY)
    private readonly worktrees: WorktreeRepositoryPort,
    @Inject(WORKTREE_DISK_PORT) private readonly disk: WorktreeDiskPort,
    private readonly git: GitService,
    private readonly branchName: BranchNameDomainService,
    private readonly paths: WorktreePathDomainService,
    private readonly clock: ClockService,
    private readonly events: EventBus,
    private readonly guard: WorktreeRemovalDomainService,
    private readonly lockedCopies: WorktreeLockedCopiesService,
    logging: LoggingService,
  ) {
    this.logger = logging.child({ context: "worktree" });
  }

  public async baseOf(
    input: CreateWorktreeInput,
  ): Promise<WorktreeBase | null> {
    if (input.base === undefined) {
      return null;
    }
    try {
      return await input.base();
    } catch (error) {
      this.logger.warn("the base of a new worktree could not be read", {
        err: error,
      });
      return null;
    }
  }

  public async build(
    input: CreateWorktreeInput,
    { folder, base }: WorktreeBuildSetup,
  ): Promise<WorktreeAggregate> {
    const shared =
      input.lockedCopies === undefined
        ? null
        : this.lockedCopies.readSafely(input.lockedCopies);
    const { facts, failure: unread } = await this.readRepository(
      input.repoRoot,
    );
    const { branch, slug } = this.branchName.name({
      userName: facts.userName,
      osUserName: this.disk.osUserName(),
      title: input.title,
      taken: {
        branches: facts.branches,
        folders: await this.takenFolders(folder, facts.entries),
      },
    });
    const path = join(folder, slug);
    const worktree = WorktreeAggregate.start({
      taskId: input.taskId,
      repoId: input.repoId,
      path,
      branch,
      base,
      at: this.clock.now(),
    });
    await this.worktrees.save(worktree);
    const failure =
      unread ??
      (await this.add({
        input,
        branch,
        path,
        base: base?.ref ?? facts.base,
      })) ??
      (await this.writeTaskFile({ path, slug, prompt: input.prompt }));
    if (failure === null && shared !== null) {
      await this.lockedCopies.writeAtCreation({
        worktreePath: path,
        reading: shared,
        folder: input.lockedFolder ?? null,
      });
    }
    if (failure === null) {
      await this.branched(worktree, input.repoRoot);
      worktree.ready(this.clock.now());
    } else {
      worktree.fail(failure, this.clock.now());
    }
    await this.worktrees.save(worktree);
    if (worktree.isReady()) {
      this.events.publish(
        new WorktreeReadyEvent(input.taskId, input.repoRoot, path),
      );
    }
    return worktree;
  }

  private async branched(
    worktree: WorktreeAggregate,
    root: string,
  ): Promise<void> {
    if (worktree.base === null) {
      return;
    }
    try {
      const commit = await this.git.commitOf(root, worktree.branch);
      if (commit !== null) {
        worktree.branchedFrom(commit);
      }
    } catch (error) {
      this.logger.warn(
        "the commit a new worktree started from could not be read",
        {
          err: error,
        },
      );
    }
  }

  private async readRepository(root: string): Promise<RepositoryRead> {
    try {
      const [userName, branches, base, entries] = await Promise.all([
        this.git.userName(root),
        this.git.branches(root),
        this.git.defaultBase(root),
        this.git.worktrees(root),
      ]);
      if (entries === null) {
        this.logger.error("git could not list the worktrees of a repository");
        const found = await this.git.findRepository(root);
        return { facts: NO_FACTS, failure: found ? "unknown" : "repo-missing" };
      }
      const facts = { userName, branches, base: base ?? "HEAD", entries };
      return { facts, failure: null };
    } catch (error) {
      return { facts: NO_FACTS, failure: this.failureOf(error) };
    }
  }

  private async takenFolders(
    folder: string,
    entries: GitWorktreeEntry[],
  ): Promise<string[]> {
    const [onDisk, known, real] = await Promise.all([
      this.disk.folders(folder),
      this.worktrees.findAll(),
      this.disk.realPath(folder),
    ]);
    return this.paths.takenFolders({
      folder,
      real,
      onDisk,
      kept: known.map((worktree) => worktree.path),
      held: entries.filter(({ main }) => !main).map(({ path }) => path),
    });
  }

  private async add({
    input,
    branch,
    path,
    base,
  }: {
    input: CreateWorktreeInput;
    branch: string;
    path: string;
    base: string;
  }): Promise<WorktreeFailure | null> {
    try {
      return await this.git.addWorktree({
        root: input.repoRoot,
        path,
        branch,
        base,
        lockReason: this.guard.lockReason(input.taskId),
        create: true,
        force: false,
      });
    } catch (error) {
      return this.failureOf(error);
    }
  }

  private async writeTaskFile(file: {
    path: string;
    slug: string;
    prompt: string;
  }): Promise<WorktreeFailure | null> {
    try {
      await this.disk.writeTaskFile({
        worktree: file.path,
        slug: file.slug,
        prompt: file.prompt,
      });
      return null;
    } catch (error) {
      this.logger.error("the task file could not be written", { err: error });
      return "unknown";
    }
  }

  private failureOf(error: unknown): WorktreeFailure {
    if (error instanceof GitMissingException) {
      return "git-missing";
    }
    if (error instanceof GitTooOldException) {
      return "git-too-old";
    }
    this.logger.error("git failed while creating a worktree", { err: error });
    return "unknown";
  }
}
