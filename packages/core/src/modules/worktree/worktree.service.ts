import {
  Inject,
  Injectable,
  type OnApplicationBootstrap,
} from "@nestjs/common";
import type {
  FileWatch,
  FileWatchSignal,
} from "@repo/core/modules/file-watcher/adapters/file-watcher/file-watcher.port";
import type { GitUncommitted } from "@repo/core/modules/git/git.service";
import type { LoggerPort } from "@repo/core/modules/logging/adapters/logger/logger.port";
import { LoggingService } from "@repo/core/modules/logging/logging.service";
import type { LockedCopiesWritten } from "@repo/core/modules/worktree/adapters/locked-copies-disk/locked-copies-disk.port";
import {
  type BroughtFile,
  type FolderPresence,
  type KeptDocumentReadInput,
  type KeptDocuments,
  type PutBackDocuments,
  type PutBackKeptDocuments,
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
  LanesCleared,
  LaneTeardown,
  RunIsOver,
} from "@repo/core/modules/worktree/domain/lane-worktree/lane-worktree.types";
import {
  type TaskFolderName,
  WorktreePathDomainService,
} from "@repo/core/modules/worktree/domain/services/worktree-path/worktree-path.domain-service";
import type { WorktreeFailure } from "@repo/core/modules/worktree/domain/worktree/worktree.aggregate";
import type {
  RepoPlace,
  WorktreeHead,
  WorktreePlace,
  WorktreeSettled,
} from "@repo/core/modules/worktree/domain/worktree/worktree.types";
import { BroughtFilesService } from "@repo/core/modules/worktree/services/brought-files/brought-files.service";
import { LaneArchiveService } from "@repo/core/modules/worktree/services/lane-archive/lane-archive.service";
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
  type FilesPlace,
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
import { WorktreeHeadService } from "@repo/core/modules/worktree/services/worktree-head/worktree-head.service";
import { WorktreeIgnoredService } from "@repo/core/modules/worktree/services/worktree-ignored/worktree-ignored.service";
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
import { WorktreePlaceService } from "@repo/core/modules/worktree/services/worktree-place/worktree-place.service";
import {
  type RecreateWorktreeInput,
  type WorktreeBranch,
  type WorktreeBranchInput,
  type WorktreeRecreation,
  WorktreeRecreationService,
} from "@repo/core/modules/worktree/services/worktree-recreation/worktree-recreation.service";
import {
  type RemovalStop,
  type RemoveWorktreeInput,
  type WorktreeRemoval,
  WorktreeRemovalService,
} from "@repo/core/modules/worktree/services/worktree-removal/worktree-removal.service";
import {
  type UncommittedCopyInput,
  type TaskAndState,
  type UncommittedPutBack,
  type UndoWriteInput,
  WorktreeUncommittedService,
} from "@repo/core/modules/worktree/services/worktree-uncommitted/worktree-uncommitted.service";
import type { WorktreeView } from "@repo/core/modules/worktree/services/worktree-view/worktree-view.service";
import { WorktreeWaitService } from "@repo/core/modules/worktree/services/worktree-wait/worktree-wait.service";

export type {
  BroughtFile,
  FailedDocument,
  FolderPresence,
  KeptDocumentReadInput,
  KeptDocuments,
  PutBackDocuments,
  PutBackFile,
  SkippedReason,
} from "@repo/core/modules/worktree/adapters/worktree-disk/worktree-disk.port";
export type { FileWatch, FileWatchSignal, LanePlace, LaneStep, TaskFolderName };
export type { UncommittedConflict } from "@repo/core/modules/worktree/services/worktree-uncommitted/worktree-uncommitted.service";
export type { CreateWorktreeInput, TaskFileDeletion, WorktreeView };
export type { KeepTaskDocumentsInput, KeptFiles, PutBackTaskFilesInput };
export type { RemovalStop, RemoveWorktreeInput, WorktreeRemoval };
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
export { LEFT_WITHOUT_CHECKOUT } from "@repo/core/modules/worktree/services/worktree-view/worktree-view.service";
export type { WorktreeFileListing, WorktreeRetryPlan, WorktreeRetryRead };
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
export type { RepoPlace, WorktreePlace, WorktreeSettled };

@Injectable()
export class WorktreeService implements OnApplicationBootstrap {
  private readonly logger: LoggerPort;

  public constructor(
    @Inject(WORKTREE_REPOSITORY)
    private readonly worktrees: WorktreeRepositoryPort,
    private readonly paths: WorktreePathDomainService,
    private readonly files: WorktreeFileService,
    private readonly creation: WorktreeCreationService,
    private readonly makings: WorktreeMakingService,
    private readonly removal: WorktreeRemovalService,
    private readonly recreation: WorktreeRecreationService,
    public readonly documents: WorktreeDocumentsService,
    private readonly uncommitted: WorktreeUncommittedService,
    private readonly lockedCopies: WorktreeLockedCopiesService,
    private readonly waits: WorktreeWaitService,
    private readonly places: WorktreePlaceService,
    private readonly lanes: LaneWorktreeService,
    private readonly laneArchives: LaneArchiveService,
    private readonly brought: BroughtFilesService,
    private readonly heads: WorktreeHeadService,
    public readonly ignored: WorktreeIgnoredService,
    logging: LoggingService,
  ) {
    this.logger = logging.child({ context: "worktree" });
  }

  public async onApplicationBootstrap(): Promise<void> {
    try {
      await this.creation.failInterrupted();
      await this.lanes.clearInterrupted();
    } catch (error) {
      this.logger.error(
        "the worktrees a stopped host left half made could not be marked",
        { err: error },
      );
    }
  }

  public async ownsFolder(taskId: string): Promise<boolean> {
    return (await this.worktrees.getById(taskId))?.ownsFolder() === true;
  }

  public leavesOn(taskId: string, head: WorktreeHead): Promise<void> {
    return this.heads.switched(taskId, head);
  }

  public create(
    input: CreateWorktreeInput,
    keepTask: () => Promise<void>,
  ): Promise<WorktreeView> {
    return this.makings.create(input, keepTask);
  }

  public bring(taskId: string, files: readonly BroughtFile[]): Promise<void> {
    return this.brought.bringToTask(taskId, files);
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

  public listFiles(of: FilesPlace): Promise<WorktreeFileListing | null> {
    return this.files.listFiles(of);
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

  public keepUncommitted(input: TaskAndState): Promise<boolean> {
    return this.uncommitted.keep(input);
  }

  public putBackUncommitted(input: TaskAndState): Promise<UncommittedPutBack> {
    return this.uncommitted.putBack(input);
  }

  public undoWrite(input: UndoWriteInput): Promise<UncommittedPutBack> {
    return this.uncommitted.undoWrite(input);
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

  public putBackDocuments(
    taskId: string,
  ): Promise<PutBackKeptDocuments | null> {
    return this.documents.putBackDocuments(taskId);
  }

  public setKeptAside(taskId: string): Promise<string | null> {
    return this.documents.setKeptAside(taskId);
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

  public lockedFolderOf(
    taskId: string,
    folder: string | null = null,
  ): Promise<string | null> {
    return this.lockedCopies.folderOf(taskId, folder);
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

  public clearLanes(lanes: LanesCleared): Promise<boolean> {
    return this.laneArchives.clear(lanes);
  }

  public bringLanesBack(taskId: string): Promise<boolean> {
    return this.laneArchives.bringBack(taskId);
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

  public startOf(taskId: string): ReturnType<WorktreePlaceService["startOf"]> {
    return this.places.startOf(taskId);
  }

  public placeOf(taskId: string): Promise<WorktreePlace | null> {
    return this.places.placeOf(taskId);
  }

  public placesOf(
    taskIds: readonly string[],
  ): Promise<Map<string, WorktreePlace>> {
    return this.places.placesOf(taskIds);
  }

  public async repoPlaceOf(taskId: string): Promise<RepoPlace | null> {
    return this.places.inRepo(await this.placeOf(taskId));
  }
}
