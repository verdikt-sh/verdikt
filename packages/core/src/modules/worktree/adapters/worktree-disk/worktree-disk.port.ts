import type { SetAsideOutcome } from "@repo/core/libs/fs/leave-once-confirmed";
import type { RemovalFacts } from "@repo/core/modules/worktree/domain/worktree/worktree.types";

export const WORKTREE_DISK_PORT = Symbol("WORKTREE_DISK_PORT");

export const TASK_FOLDER_OUTSIDE =
  "the task folder is not a folder inside the worktree";

export interface TaskFileInput {
  worktree: string;
  slug: string;
  prompt: string;
}

export const INITIAL_PROMPT_FILE = "task.md";

export interface TaskFolderInput {
  worktree: string;
  slug: string;
  keep: (name: string) => boolean;
  headBytes: number;
}

export interface TaskFolderNamesInput {
  worktree: string;
  slug: string;
}

export type TaskFileDeletion = "deleted" | "missing" | "read-only" | "refused";

export interface TaskFolderFileInput {
  worktree: string;
  slug: string;
  name: string;
}

export interface TaskFolderHead {
  name: string;
  head: string;
  modifiedAt: Date;
}

export interface WorktreeFileInput {
  worktree: string;
  path: string;
  maxBytes: number;
  sniffBytes: number;
}

export interface WorktreeFileBytes {
  size: number;
  modifiedAt: Date;
  bytes: Uint8Array;
  complete: boolean;
}

export interface WorktreeProbeInput {
  worktree: string;
  paths: readonly string[];
  sniffBytes: number;
}

export interface WorktreeResolveInput {
  worktree: string;
  path: string;
}

export type FolderPresence = "present" | "missing" | "unknown";

export interface LaneFolderInput {
  taskWorktree: string;
  path: string;
}

export type LaneFolderRemoval = "removed" | "refused" | "failed";

export interface RemovalFactsInput {
  path: string;
  repoRoot: string;
}

export interface KeepDocumentsInput {
  worktree: string;
  taskId: string;
  paths: readonly string[];
}

export type SkippedReason = "missing" | "outside" | "unreadable";

export interface SkippedDocument {
  path: string;
  reason: SkippedReason;
}

export interface KeptDocuments {
  kept: string[];
  skipped: SkippedDocument[];
}

export interface KeptDocumentReadInput {
  taskId: string;
  path: string;
  maxBytes: number;
}

export interface PutBackDocumentsInput {
  worktree: string;
  taskId: string;
}

export interface PutBackDocuments {
  putBack: string[];
  alreadyThere: string[];
}

export type PutBackFailure = "unreadable" | "unwritable";

export interface FailedDocument {
  path: string;
  reason: PutBackFailure;
}

export interface PutBackKeptDocuments extends PutBackDocuments {
  failed: FailedDocument[];
}

export interface PutBackFile {
  path: string;
  content: Uint8Array;
}

export interface PutBackFilesInput {
  worktree: string;
  files: readonly PutBackFile[];
}

export interface BroughtFile {
  path: string;
  content: string;
}

export interface BringFileInput extends BroughtFile {
  worktree: string;
}

export interface KeptContents {
  contents: string;
  files: { path: string; bytes: number; hash: string }[];
}

export interface LeavingDocuments {
  leavingId: string;
  contents: string;
}

export interface KeepFilesInput {
  taskId: string;
  files: readonly PutBackFile[];
}

export interface HeldDocuments {
  taskId: string;
  bytes: number;
}

export interface LeavingDocumentsPort {
  held(): Promise<HeldDocuments[]>;
  contentsOf(taskId: string): Promise<KeptContents | null>;
  setAside(taskId: string, leaving: LeavingDocuments): Promise<SetAsideOutcome>;
  putBack(leavingId: string): Promise<void>;
  drop(leavingId: string): Promise<void>;
  keepFiles(input: KeepFilesInput): Promise<boolean>;
}

export interface WorktreeDiskPort {
  readonly leaving: LeavingDocumentsPort;
  worktreesFolder(): string;
  keptDocumentsFolder(): string;
  osUserName(): string | null;
  folders(path: string): Promise<string[]>;
  writeTaskFile(input: TaskFileInput): Promise<void>;
  bringFile(input: BringFileInput): Promise<void>;
  restoreTaskFile(input: TaskFileInput): Promise<boolean>;
  readTaskFolder(input: TaskFolderInput): Promise<TaskFolderHead[]>;
  taskFolderNames(input: TaskFolderNamesInput): Promise<string[]>;
  deleteTaskFile(
    input: TaskFolderFileInput,
  ): Promise<Exclude<TaskFileDeletion, "refused">>;
  readFile(input: WorktreeFileInput): Promise<WorktreeFileBytes | null>;
  probeFiles(input: WorktreeProbeInput): Promise<(Uint8Array | null)[]>;
  resolveFolder(input: WorktreeResolveInput): Promise<string | null>;
  presence(path: string): Promise<FolderPresence>;
  removeLaneFolder(input: LaneFolderInput): Promise<LaneFolderRemoval>;
  removeFolderIfEmpty(path: string): Promise<boolean>;
  realPath(path: string): Promise<string | null>;
  removalFacts(input: RemovalFactsInput): Promise<RemovalFacts>;
  keepDocuments(input: KeepDocumentsInput): Promise<KeptDocuments>;
  keptDocuments(taskId: string): Promise<string[] | null>;
  readKeptDocument(input: KeptDocumentReadInput): Promise<Uint8Array | null>;
  putBackDocuments(
    input: PutBackDocumentsInput,
  ): Promise<PutBackKeptDocuments | null>;
  setKeptAside(taskId: string): Promise<string | null>;
  putBackFiles(input: PutBackFilesInput): Promise<PutBackDocuments>;
}
