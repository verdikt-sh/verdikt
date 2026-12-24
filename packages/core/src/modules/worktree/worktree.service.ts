import {
  Inject,
  Injectable,
  type OnApplicationBootstrap,
} from "@nestjs/common";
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
  type BroughtFile,
  type FolderPresence,
  type KeptDocumentReadInput,
  type KeptDocuments,
  type PutBackDocuments,
  type TaskFileDeletion,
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
  LaneStep,
  LaneSteps,
  LaneTeardown,
  RunIsOver,
} from "@repo/core/modules/worktree/domain/lane-worktree/lane-worktree.types";
import { BranchNameDomainService } from "@repo/core/modules/worktree/domain/services/branch-name/branch-name.domain-service";
import {
  type TaskFolderName,
  WorktreePathDomainService,
} from "@repo/core/modules/worktree/domain/services/worktree-path/worktree-path.domain-service";
import type { WorktreeFailure } from "@repo/core/modules/worktree/domain/worktree/worktree.aggregate";
import type {
  RepoPlace,
  WorktreePlace,
  WorktreeSettled,
} from "@repo/core/modules/worktree/domain/worktree/worktree.types";
import { BroughtFilesService } from "@repo/core/modules/worktree/services/brought-files/brought-files.service";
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
import {
  type LeaveLockedFolderInput,
  type RewriteLockedCopiesInput,
  type WriteLockedCopiesInput,
  WorktreeLockedCopiesService,
} from "@repo/core/modules/worktree/services/worktree-locked-copies/worktree-locked-copies.service";
import {
  WorktreeMakingService,
  type WorktreeRetryPlan,
  type WorktreeRetryRead,
} from "@repo/core/modules/worktree/services/worktree-making/worktree-making.service";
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
  type UncommittedCopyInput,
  type UncommittedPutBack,
  WorktreeUncommittedService,
} from "@repo/core/modules/worktree/services/worktree-uncommitted/worktree-uncommitted.service";
import type { WorktreeView } from "@repo/core/modules/worktree/services/worktree-view/worktree-view.service";
import { WorktreeWaitService } from "@repo/core/modules/worktree/services/worktree-wait/worktree-wait.service";

export type {
  BroughtFile,
  FolderPresence,
  KeptDocumentReadInput,
  KeptDocuments,
  PutBackDocuments,
  PutBackFile,
  SkippedReason,
} from "@repo/core/modules/worktree/adapters/worktree-disk/worktree-disk.port";
export type { LanePlace, LaneStep, TaskFolderName, WorktreeFileListing };
export type { UncommittedConflict } from "@repo/core/modules/worktree/services/worktree-uncommitted/worktree-uncommitted.service";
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
  type WorktreeKind,
  type WorktreeStatus,
} from "@repo/core/modules/worktree/domain/worktree/worktree.aggregate";
export type {
  FileWatch,
  FileWatchSignal,
} from "@repo/core/modules/file-watcher/adapters/file-watcher/file-watcher.port";
export { LEFT_WITHOUT_CHECKOUT } from "@repo/core/modules/worktree/services/worktree-view/worktree-view.service";
export type {
  WorktreeRetryPlan,
  WorktreeRetryRead,
} from "@repo/core/modules/worktree/services/worktree-making/worktree-making.service";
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
  RepoPlace,
  WorktreePlace,
  WorktreeSettled,
} from "@repo/core/modules/worktree/domain/worktree/worktree.types";

@Injectable()
export class WorktreeService implements OnApplicationBootstrap {
  private readonly logger: LoggerPort;

  public constructor(
    @Inject(WORKTREE_REPOSITORY)
    private readonly worktrees: WorktreeRepositoryPort,
    private readonly git: GitService,
    private readonly branchName: BranchNameDomainService,
    private readonly paths: WorktreePathDomainService,
    private readonly clock: ClockService,
    private readonly files: WorktreeFileService,
    private readonly creation: WorktreeCreationService,
    private readonly makings: WorktreeMakingService,
    private readonly removal: WorktreeRemovalService,
    private readonly recreation: WorktreeRecreationService,
    private readonly documents: WorktreeDocumentsService,
    private readonly uncommitted: WorktreeUncommittedService,
    private readonly lockedCopies: WorktreeLockedCopiesService,
    private readonly waits: WorktreeWaitService,
    private readonly lanes: LaneWorktreeService,
    private readonly brought: BroughtFilesService,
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

  public async ownsFolder(taskId: string): Promise<boolean> {
    return (await this.worktrees.getById(taskId))?.ownsFolder() === true;
  }

  public create(
    input: CreateWorktreeInput,
    keepTask: () => Promise<void>,
  ): Promise<WorktreeView> {
    return this.makings.create(input, keepTask);
  }

  public async bring(
    taskId: string,
    files: readonly BroughtFile[],
  ): Promise<void> {
    const worktree = await this.worktrees.getById(taskId);
    if (worktree?.isReady() === true && worktree.ownsFolder()) {
      await this.brought.bring(worktree.path, files);
    }
  }

  public retry(
    taskId: string,
    planOf: (read: WorktreeRetryRead) => Promise<WorktreeRetryPlan>,
  ): Promise<WorktreeView> {
    return this.makings.retry(taskId, planOf);
  }

  public onCheckout(
    input: CheckoutTaskInput,
    keepTask: () => Promise<void>,
  ): Promise<WorktreeView> {
    return this.makings.onCheckout(input, keepTask);
  }

  public failureOf(taskId: string): Promise<WorktreeFailure | null> {
    return this.makings.failureOf(taskId);
  }

  public forTasks(
    taskIds: readonly string[],
  ): Promise<Map<string, WorktreeView>> {
    return this.makings.forTasks(taskIds);
  }

  public cutBeforeMaking(taskId: string): void {
    this.makings.cutBeforeMaking(taskId);
  }

  public whenMade(taskId: string, signal: AbortSignal): Promise<void> {
    return this.makings.whenMade(taskId, signal);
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

  public isInitialPrompt(path: string): boolean {
    return this.files.isInitialPrompt(path);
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

  public keepUncommitted(taskId: string): Promise<boolean> {
    return this.uncommitted.keep(taskId);
  }

  public putBackUncommitted(taskId: string): Promise<UncommittedPutBack> {
    return this.uncommitted.putBack(taskId);
  }

  public uncommittedCopyOf(
    input: UncommittedCopyInput,
  ): Promise<string | null> {
    return this.uncommitted.copyOf(input);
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

  public rewriteLockedCopies(
    input: RewriteLockedCopiesInput,
  ): Promise<LockedCopiesWritten | null> {
    return this.lockedCopies.rewrite(input);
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

  public removeLanes(
    laneIds: readonly string[],
    repoRoot: string | null = null,
  ): Promise<void> {
    return this.lanes.remove(laneIds, repoRoot);
  }

  public removeLanesOfSteps(steps: LaneSteps): Promise<void> {
    return this.lanes.removeOfSteps(steps);
  }

  public removeLanesLeft(isOver: RunIsOver): Promise<void> {
    return this.lanes.removeLeft(isOver);
  }

  public lanesOfTask(taskId: string): Promise<LanePlace[]> {
    return this.lanes.ofTask(taskId);
  }

  public lanesOfTasks(taskIds: readonly string[]): Promise<LanePlace[]> {
    return this.lanes.ofTasks(taskIds);
  }

  public laneAt(step: LaneStep): Promise<LanePlace | null> {
    return this.lanes.at(step);
  }

  public tearsDownLanesWith(teardown: LaneTeardown): void {
    this.lanes.tearsDownWith(teardown);
  }

  public async repoIdOf(taskId: string): Promise<string | null> {
    return (await this.worktrees.getById(taskId))?.repoId ?? null;
  }

  public async placeOf(taskId: string): Promise<WorktreePlace | null> {
    const worktree = await this.worktrees.getById(taskId);
    return worktree?.isReady() === true
      ? { path: worktree.path, repoId: worktree.repoId }
      : null;
  }

  public async repoPlaceOf(taskId: string): Promise<RepoPlace | null> {
    const place = await this.placeOf(taskId);
    const repoId = place?.repoId ?? null;
    return place === null || repoId === null
      ? null
      : { path: place.path, repoId };
  }
}
