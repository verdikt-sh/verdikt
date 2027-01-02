import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";

import { Inject, Injectable } from "@nestjs/common";
import {
  ArgumentInvalidException,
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
import type { LockedCopiesFiles } from "@repo/core/modules/worktree/adapters/locked-copies-disk/locked-copies-disk.port";
import {
  type BroughtFile,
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
import {
  WorktreeAggregate,
  type WorktreeFailure,
} from "@repo/core/modules/worktree/domain/worktree/worktree.aggregate";
import { BroughtFilesService } from "@repo/core/modules/worktree/services/brought-files/brought-files.service";
import { WorktreeLineService } from "@repo/core/modules/worktree/services/worktree-line/worktree-line.service";
import {
  type LockedCopiesProvider,
  WorktreeLockedCopiesService,
} from "@repo/core/modules/worktree/services/worktree-locked-copies/worktree-locked-copies.service";
import { WorktreeRemovalService } from "@repo/core/modules/worktree/services/worktree-removal/worktree-removal.service";

export type BeforeUse = (folder: string) => Promise<void>;

export interface CreateWorktreeInput {
  taskId: string;
  repoId: string;
  repoRoot: string;
  repoName: string;
  title: string;
  prompt: string;
  launchNote?: string | null;
  startRef?: string | null;
  refresh?: () => Promise<void>;
  brought?: readonly BroughtFile[];
  lockedCopies?: LockedCopiesProvider;
  lockedFolder?: string | null;
  beforeUse?: BeforeUse;
}

export interface CheckoutTaskInput {
  taskId: string;
  repoId: string | null;
  folder: string;
  branch: string | null;
  startRef?: string | null;
  beforeUse?: BeforeUse;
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

interface NamedWorktree {
  input: CreateWorktreeInput;
  facts: RepositoryFacts;
  unread: WorktreeFailure | null;
  shared: Promise<LockedCopiesFiles | null> | null;
  branch: string;
  slug: string;
  path: string;
}

const NO_FACTS: RepositoryFacts = {
  userName: null,
  branches: [],
  base: "HEAD",
  entries: [],
};

const DETACHED = "HEAD";

const FIRST_NAME_WAIT_MS = 1000;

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
    private readonly guard: WorktreeRemovalDomainService,
    private readonly lockedCopies: WorktreeLockedCopiesService,
    private readonly brought: BroughtFilesService,
    private readonly removals: WorktreeRemovalService,
    private readonly line: WorktreeLineService,
    logging: LoggingService,
  ) {
    this.logger = logging.child({ context: "worktree" });
  }

  public async firstName(root: string): Promise<string> {
    const stop = new AbortController();
    const userName = await Promise.race([
      this.git.userName(root).catch(() => null),
      delay(FIRST_NAME_WAIT_MS, null, { signal: stop.signal }).catch(
        () => null,
      ),
    ]);
    stop.abort();
    return this.branchName.firstName({
      userName,
      osUserName: this.disk.osUserName(),
    });
  }

  public async failInterrupted(): Promise<void> {
    const left = await this.worktrees.findCreating();
    if (left.length === 0) {
      return;
    }
    const at = this.clock.now();
    for (const worktree of left) {
      worktree.fail("interrupted", at);
    }
    await this.worktrees.save(left);
  }

  public async build(
    input: CreateWorktreeInput,
    folder: string,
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
        folders: await this.takenFolders(folder, {
          entries: facts.entries,
          but: input.taskId,
        }),
      },
    });
    const path = join(folder, slug);
    return this.line.at(path, () =>
      this.buildAt({ input, facts, unread, shared, branch, slug, path }),
    );
  }

  public async onCheckout(
    input: CheckoutTaskInput,
  ): Promise<WorktreeAggregate> {
    await input.beforeUse?.(input.folder);
    const worktree = WorktreeAggregate.onCheckout({
      taskId: input.taskId,
      repoId: input.repoId,
      path: input.folder,
      branch: input.branch ?? DETACHED,
      startRef: input.startRef ?? null,
      at: this.clock.now(),
    });
    await this.worktrees.save(worktree);
    return worktree;
  }

  private async buildAt({
    input,
    facts,
    unread,
    shared,
    branch,
    slug,
    path,
  }: NamedWorktree): Promise<WorktreeAggregate> {
    const worktree = WorktreeAggregate.start({
      taskId: input.taskId,
      repoId: input.repoId,
      path,
      branch,
      startRef: input.startRef ?? null,
      launchNote: input.launchNote ?? null,
      at: this.clock.now(),
    });
    await this.worktrees.save(worktree);
    const failure =
      unread ??
      (await this.add({
        input,
        branch,
        path,
        base: input.startRef ?? facts.base,
      })) ??
      (await this.writeTaskFile({ input, path, slug })) ??
      (await this.bringFiles(path, input.brought ?? []));
    if (failure === null && shared !== null) {
      await this.lockedCopies.writeAtCreation({
        worktreePath: path,
        reading: shared,
        folder: input.lockedFolder ?? null,
      });
    }
    if (failure === null) {
      await input.beforeUse?.(path);
      worktree.ready(this.clock.now());
    } else {
      worktree.fail(failure, this.clock.now());
    }
    await this.worktrees.save(worktree);
    return worktree;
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
    { entries, but }: { entries: GitWorktreeEntry[]; but: string },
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
      kept: [
        ...known
          .filter((worktree) => worktree.taskId !== but)
          .map((worktree) => worktree.path),
        ...this.line.busyPaths(),
      ],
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

  private async writeTaskFile({
    input,
    path,
    slug,
  }: {
    input: CreateWorktreeInput;
    path: string;
    slug: string;
  }): Promise<WorktreeFailure | null> {
    try {
      await this.disk.writeTaskFile({
        worktree: path,
        slug,
        prompt: input.launchNote ?? input.prompt,
      });
      return null;
    } catch (error) {
      this.logger.error("the task file could not be written", { err: error });
      if (error instanceof ArgumentInvalidException) {
        await this.removals.clearInLine(input);
      }
      return "unknown";
    }
  }

  private async bringFiles(
    worktree: string,
    files: readonly BroughtFile[],
  ): Promise<WorktreeFailure | null> {
    try {
      await this.brought.bringInto(worktree, files);
      return null;
    } catch (error) {
      this.logger.error("the scripts of a flow could not be brought", {
        err: error,
      });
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
