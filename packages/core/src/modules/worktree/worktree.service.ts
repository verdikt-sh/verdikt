import { join } from "node:path";

import {
  Inject,
  Injectable,
  type OnApplicationBootstrap,
} from "@nestjs/common";
import { EventBus } from "@nestjs/cqrs";
import { ClockService } from "@repo/core/modules/clock/clock.service";
import type { FileWatch } from "@repo/core/modules/file-watcher/adapters/file-watcher/file-watcher.port";
import {
  type GitUncommitted,
  GitService,
} from "@repo/core/modules/git/git.service";
import type { LoggerPort } from "@repo/core/modules/logging/adapters/logger/logger.port";
import { LoggingService } from "@repo/core/modules/logging/logging.service";
import type { LockedCopiesWritten } from "@repo/core/modules/worktree/adapters/locked-copies-disk/locked-copies-disk.port";
import {
  type FolderPresence,
  type KeptDocumentReadInput,
  type KeptDocuments,
  type PutBackDocuments,
  type TaskFileDeletion,
  WORKTREE_DISK_PORT,
  type WorktreeDiskPort,
} from "@repo/core/modules/worktree/adapters/worktree-disk/worktree-disk.port";
import type { WorktreeFileListing } from "@repo/core/modules/worktree/adapters/worktree-files/worktree-files.port";
import {
  WORKTREE_REPOSITORY,
  type WorktreeRepositoryPort,
} from "@repo/core/modules/worktree/database/worktree/worktree.repository.port";
import type {
  LaneOutcome,
  LanePlace,
  LaneRequest,
  LaneRun,
  LaneStep,
  LaneSteps,
  LaneTeardown,
} from "@repo/core/modules/worktree/domain/lane-worktree/lane-worktree.types";
import { BranchNameDomainService } from "@repo/core/modules/worktree/domain/services/branch-name/branch-name.domain-service";
import {
  type TaskFolderName,
  WorktreePathDomainService,
} from "@repo/core/modules/worktree/domain/services/worktree-path/worktree-path.domain-service";
import { CheckoutReadyEvent } from "@repo/core/modules/worktree/domain/worktree/checkout-ready.event";
import { WorktreeFailedEvent } from "@repo/core/modules/worktree/domain/worktree/worktree-failed.event";
import { WorktreeReadyEvent } from "@repo/core/modules/worktree/domain/worktree/worktree-ready.event";
import type {
  WorktreeAggregate,
  WorktreeFailure,
} from "@repo/core/modules/worktree/domain/worktree/worktree.aggregate";
import type {
  WorktreePlace,
  WorktreeSettled,
} from "@repo/core/modules/worktree/domain/worktree/worktree.types";
import { LaneWorktreeService } from "@repo/core/modules/worktree/services/lane-worktree/lane-worktree.service";
import {
  type CheckoutTaskInput,
  type CreateWorktreeInput,
  WorktreeCreationService,
} from "@repo/core/modules/worktree/services/worktree-creation/worktree-creation.service";
import {
  type KeepTaskDocumentsInput,
  type KeptFiles,
  type PutBackTaskFilesInput,
  type RestoreTaskFileInput,
  WorktreeDocumentsService,
} from "@repo/core/modules/worktree/services/worktree-documents/worktree-documents.service";
import {
  type TaskFolderEntry,
  type TaskFolderNamesRequest,
  type TaskFolderRequest,
  type TaskFolderWatchRequest,
  type WorktreeFile,
  type WorktreeFileRequest,
  WorktreeFileService,
  type WorktreeFileTarget,
  type WorktreeProbeRequest,
} from "@repo/core/modules/worktree/services/worktree-file/worktree-file.service";
import { WorktreeLineService } from "@repo/core/modules/worktree/services/worktree-line/worktree-line.service";
import {
  type LeaveLockedFolderInput,
  type RewriteLockedCopiesInput,
  type WriteLockedCopiesInput,
  WorktreeLockedCopiesService,
} from "@repo/core/modules/worktree/services/worktree-locked-copies/worktree-locked-copies.service";
import {
  type RecreateWorktreeInput,
  type WorktreeBranch,
  type WorktreeBranchInput,
  type WorktreeRecreation,
  WorktreeRecreationService,
} from "@repo/core/modules/worktree/services/worktree-recreation/worktree-recreation.service";
import {
  type RemoveWorktreeInput,
  type WorktreeRemoval,
  WorktreeRemovalService,
} from "@repo/core/modules/worktree/services/worktree-removal/worktree-removal.service";
import {
  BEING_MADE,
  NEVER_STARTED,
  NOT_WRITTEN_DOWN,
  type WorktreeView,
  WorktreeViewService,
} from "@repo/core/modules/worktree/services/worktree-view/worktree-view.service";
import { WorktreeWaitService } from "@repo/core/modules/worktree/services/worktree-wait/worktree-wait.service";

export type {
  FolderPresence,
  KeptDocumentReadInput,
  KeptDocuments,
  PutBackDocuments,
  PutBackFile,
  SkippedReason,
} from "@repo/core/modules/worktree/adapters/worktree-disk/worktree-disk.port";
export type { LanePlace, LaneStep, TaskFolderName, WorktreeFileListing };
export type { CreateWorktreeInput } from "@repo/core/modules/worktree/services/worktree-creation/worktree-creation.service";
export type {
  KeepTaskDocumentsInput,
  KeptFiles,
  PutBackTaskFilesInput,
} from "@repo/core/modules/worktree/services/worktree-documents/worktree-documents.service";
export type {
  RemovalStop,
  RemoveWorktreeInput,
  WorktreeRemoval,
} from "@repo/core/modules/worktree/services/worktree-removal/worktree-removal.service";
export type {
  RecreateWorktreeInput,
  WorktreeBranch,
  WorktreeBranchInput,
  WorktreeRecreation,
} from "@repo/core/modules/worktree/services/worktree-recreation/worktree-recreation.service";
export type {
  LockedCopiesContent,
  LockedCopiesFiles,
  LockedCopy,
  LockedCopiesWritten,
} from "@repo/core/modules/worktree/adapters/locked-copies-disk/locked-copies-disk.port";
export type {
  LeaveLockedFolderInput,
  LockedCopiesProvider,
  RewriteLockedCopiesInput,
  WriteLockedCopiesInput,
} from "@repo/core/modules/worktree/services/worktree-locked-copies/worktree-locked-copies.service";
export {
  WORKTREE_FAILURES,
  type WorktreeFailure,
  type WorktreeStatus,
} from "@repo/core/modules/worktree/domain/worktree/worktree.aggregate";
export type {
  FileWatch,
  FileWatchSignal,
} from "@repo/core/modules/file-watcher/adapters/file-watcher/file-watcher.port";
export type { WorktreeView } from "@repo/core/modules/worktree/services/worktree-view/worktree-view.service";
export type {
  TaskFolderEntry,
  TaskFolderNamesRequest,
  TaskFolderRequest,
  TaskFolderWatchRequest,
  WorktreeFile,
  WorktreeFileRequest,
  WorktreeFileTarget,
  WorktreeProbeRequest,
} from "@repo/core/modules/worktree/services/worktree-file/worktree-file.service";
export type {
  WorktreePlace,
  WorktreeSettled,
} from "@repo/core/modules/worktree/domain/worktree/worktree.types";

@Injectable()
export class WorktreeService implements OnApplicationBootstrap {
  private readonly logger: LoggerPort;
  private readonly making = new Set<string>();
  private readonly unwritten = new Set<string>();

  public constructor(
    @Inject(WORKTREE_REPOSITORY)
    private readonly worktrees: WorktreeRepositoryPort,
    @Inject(WORKTREE_DISK_PORT) private readonly disk: WorktreeDiskPort,
    private readonly git: GitService,
    private readonly branchName: BranchNameDomainService,
    private readonly paths: WorktreePathDomainService,
    private readonly clock: ClockService,
    private readonly files: WorktreeFileService,
    private readonly line: WorktreeLineService,
    private readonly creation: WorktreeCreationService,
    private readonly removal: WorktreeRemovalService,
    private readonly recreation: WorktreeRecreationService,
    private readonly documents: WorktreeDocumentsService,
    private readonly lockedCopies: WorktreeLockedCopiesService,
    private readonly events: EventBus,
    private readonly views: WorktreeViewService,
    private readonly waits: WorktreeWaitService,
    private readonly lanes: LaneWorktreeService,
    logging: LoggingService,
  ) {
    this.logger = logging.child({ context: "worktree" });
  }

  public async onApplicationBootstrap(): Promise<void> {
    try {
      await this.failInterrupted();
    } catch (error) {
      this.logger.error(
        "the worktrees a stopped host left half made could not be marked",
        { err: error },
      );
    }
  }

  public async failInterrupted(): Promise<void> {
    await this.creation.failInterrupted();
    await this.lanes.clearInterrupted();
  }

  public async create(
    input: CreateWorktreeInput,
    keepTask: () => Promise<void>,
  ): Promise<WorktreeView> {
    this.making.add(input.taskId);
    try {
      await keepTask();
    } catch (error) {
      this.making.delete(input.taskId);
      throw error;
    }
    const folder = join(this.disk.worktreesFolder(), input.repoName);
    return this.line
      .run(folder, () => this.creation.build(input, folder))
      .then((worktree) => this.views.viewOf(worktree))
      .catch((error: unknown) => {
        this.logger.error("a worktree could not be written down", {
          err: error,
        });
        this.unwritten.add(input.taskId);
        return NOT_WRITTEN_DOWN;
      })
      .then((view) => {
        this.published(input, view);
        return view;
      })
      .finally(() => this.making.delete(input.taskId));
  }

  public async ownsFolder(taskId: string): Promise<boolean> {
    return (await this.worktrees.getById(taskId))?.ownsFolder() === true;
  }

  public async onCheckout(input: CheckoutTaskInput): Promise<WorktreeView> {
    const view = this.views.viewOf(await this.creation.onCheckout(input));
    this.events.publish(new CheckoutReadyEvent(input.taskId));
    this.waits.wake(input.taskId);
    return view;
  }

  private published(input: CreateWorktreeInput, view: WorktreeView): void {
    this.waits.wake(input.taskId);
    if (view.status === "ready" && view.path !== null) {
      this.events.publish(
        new WorktreeReadyEvent(input.taskId, input.repoRoot, view.path),
      );
      return;
    }
    const failure = this.views.failureIn(view);
    if (failure !== null) {
      this.events.publish(new WorktreeFailedEvent(input.taskId, failure));
    }
  }

  public async failureOf(taskId: string): Promise<WorktreeFailure | null> {
    const view = this.writtenViewOf(
      taskId,
      (await this.worktrees.getById(taskId)) ?? undefined,
    );
    return view === null ? null : this.views.failureIn(view);
  }

  private writtenViewOf(
    taskId: string,
    worktree: WorktreeAggregate | undefined,
  ): WorktreeView | null {
    if (this.unwritten.has(taskId)) {
      return NOT_WRITTEN_DOWN;
    }
    return worktree === undefined ? null : this.views.viewOf(worktree);
  }

  public async forTasks(
    taskIds: readonly string[],
  ): Promise<Map<string, WorktreeView>> {
    const making = new Set(this.making);
    const all = await this.worktrees.findAll();
    const byTask = new Map(all.map((worktree) => [worktree.taskId, worktree]));
    return new Map(
      taskIds.map((taskId): [string, WorktreeView] => [
        taskId,
        this.writtenViewOf(taskId, byTask.get(taskId)) ??
          (making.has(taskId) ? BEING_MADE : NEVER_STARTED),
      ]),
    );
  }

  public firstName(root: string): Promise<string> {
    return this.creation.firstName(root);
  }

  public readTaskFolder(
    taskId: string,
    request: TaskFolderRequest,
  ): Promise<TaskFolderEntry[]> {
    return this.files.readTaskFolder(taskId, request);
  }

  public readFile(
    taskId: string,
    input: WorktreeFileTarget & WorktreeFileRequest,
  ): Promise<WorktreeFile | null> {
    return this.files.readFile(taskId, input);
  }

  public probeFiles(
    taskId: string,
    request: WorktreeProbeRequest,
  ): Promise<(Uint8Array | null)[]> {
    return this.files.probeFiles(taskId, request);
  }

  public watchTaskFolder(
    taskId: string,
    request: TaskFolderWatchRequest,
  ): Promise<FileWatch | null> {
    return this.files.watchTaskFolder(taskId, request);
  }

  public listFiles(taskId: string): Promise<WorktreeFileListing | null> {
    return this.files.listFiles(taskId);
  }

  public taskFolderNames(input: TaskFolderNamesRequest): Promise<string[]> {
    return this.files.taskFolderNames(input);
  }

  public deleteTaskFile(
    taskId: string,
    name: string,
  ): Promise<TaskFileDeletion> {
    return this.files.deleteTaskFile(taskId, name);
  }

  public taskFolderOf(taskId: string): Promise<string | null> {
    return this.files.taskFolderOf(taskId);
  }

  public taskFolderPresence(taskId: string): Promise<FolderPresence> {
    return this.files.taskFolderPresence(taskId);
  }

  public taskFolderFileOf(path: string): TaskFolderName | null {
    return this.paths.taskFolderFileOf(path);
  }

  public remove(input: RemoveWorktreeInput): Promise<WorktreeRemoval> {
    return this.removal.remove(input);
  }

  public folderOf(taskId: string): Promise<FolderPresence> {
    return this.removal.folderOf(taskId);
  }

  public uncommittedOf(taskId: string): Promise<GitUncommitted | null> {
    return this.removal.uncommittedOf(taskId);
  }

  public recreate(input: RecreateWorktreeInput): Promise<WorktreeRecreation> {
    return this.recreation.recreate(input);
  }

  public branchOf(input: WorktreeBranchInput): Promise<WorktreeBranch | null> {
    return this.recreation.branchOf(input);
  }

  public keepDocuments(
    input: KeepTaskDocumentsInput,
  ): Promise<KeptDocuments | null> {
    return this.documents.keepDocuments(input);
  }

  public keptDocuments(taskId: string): Promise<string[] | null> {
    return this.documents.keptDocuments(taskId);
  }

  public keptFiles(taskId: string): Promise<KeptFiles | null> {
    return this.documents.keptFiles(taskId);
  }

  public readKeptDocument(
    input: KeptDocumentReadInput,
  ): Promise<Uint8Array | null> {
    return this.documents.readKeptDocument(input);
  }

  public keptTaskFolderNames(
    input: TaskFolderNamesRequest,
  ): Promise<string[] | null> {
    return this.documents.keptTaskFolderNames(input);
  }

  public putBackDocuments(taskId: string): Promise<PutBackDocuments | null> {
    return this.documents.putBackDocuments(taskId);
  }

  public putBackFiles(
    input: PutBackTaskFilesInput,
  ): Promise<PutBackDocuments | null> {
    return this.documents.putBackFiles(input);
  }

  public restoreTaskFile(input: RestoreTaskFileInput): Promise<boolean> {
    return this.documents.restoreTaskFile(input);
  }

  public writeLockedCopies(
    input: WriteLockedCopiesInput,
  ): Promise<LockedCopiesWritten | null> {
    return this.lockedCopies.write(input);
  }

  public leaveLockedFolder(input: LeaveLockedFolderInput): Promise<void> {
    return this.lockedCopies.leave(input);
  }

  public async rewriteLockedCopies({
    taskId,
    lockedCopies,
    folder,
  }: RewriteLockedCopiesInput): Promise<LockedCopiesWritten | null> {
    const content = await this.lockedCopies.readSafely(lockedCopies);
    return content === null
      ? null
      : this.lockedCopies.write({ taskId, content, folder });
  }

  public async lockedFolderOf(
    taskId: string,
    folder: string | null = null,
  ): Promise<string | null> {
    const worktree = await this.worktrees.getById(taskId);
    return worktree?.ownsFolder() === true
      ? this.lockedCopies.folderOf(worktree.path, folder)
      : null;
  }

  public settled(
    taskId: string,
    signal: AbortSignal,
  ): Promise<WorktreeSettled | null> {
    return this.waits.settled(taskId, {
      signal,
      failure: () => this.failureOf(taskId),
      place: () => this.placeOf(taskId),
    });
  }

  public addLanes(requests: readonly LaneRequest[]): Promise<LaneOutcome[]> {
    return this.lanes.add(requests);
  }

  public removeLanes(laneIds: readonly string[]): Promise<void> {
    return this.lanes.remove(laneIds);
  }

  public removeLanesOfRun(run: LaneRun): Promise<void> {
    return this.lanes.removeOfRun(run);
  }

  public removeLanesOfSteps(steps: LaneSteps): Promise<void> {
    return this.lanes.removeOfSteps(steps);
  }

  public lanesOfTask(taskId: string): Promise<LanePlace[]> {
    return this.lanes.ofTask(taskId);
  }

  public laneAt(step: LaneStep): Promise<LanePlace | null> {
    return this.lanes.at(step);
  }

  public tearsDownLanesWith(teardown: LaneTeardown): void {
    this.lanes.tearsDownWith(teardown);
  }

  public async placeOf(taskId: string): Promise<WorktreePlace | null> {
    const worktree = await this.worktrees.getById(taskId);
    return worktree?.isReady() === true
      ? { path: worktree.path, repoId: worktree.repoId }
      : null;
  }
}
