import { Injectable } from "@nestjs/common";
import {
  FILE_READS_AT_ONCE,
  inBatches,
} from "@repo/core/libs/async/in-batches";
import { DocumentService } from "@repo/core/modules/document/document.service";
import type {
  DocumentReadInput,
  DocumentSaveArgs,
} from "@repo/core/modules/shareable-document/domain/document/document.types";
import { ShareableContentService } from "@repo/core/modules/shareable-document/services/shareable-content/shareable-content.service";
import type { ShareableTask } from "@repo/core/modules/task/task.service";
import { WorktreeService } from "@repo/core/modules/worktree/worktree.service";

const COMMAND_BYTES = 1024;

export interface DocumentSourceFile {
  path: string;
  stamp: string;
  size: number;
}

export interface DocumentSourceRead extends DocumentReadInput {
  maxBytes: number;
}

export interface DocumentSourceBytes {
  bytes: Uint8Array;
  complete: boolean;
  stamp: string;
}

export type DocumentPlace = "here" | "missing" | "unknown";

type StoredDocument = Pick<DocumentSaveArgs, "contentHash" | "path" | "size">;

interface Stated {
  size: number;
  modifiedAt: Date;
}

function stampOf({ size, modifiedAt }: Stated): string {
  return `${modifiedAt.getTime()}:${size}`;
}

export function statedBy(stamp: string): Stated {
  const [modifiedAt, size] = stamp.split(":").map(Number);
  return { size: size ?? 0, modifiedAt: new Date(modifiedAt ?? 0) };
}

@Injectable()
export class DocumentSourceService {
  public constructor(
    private readonly worktrees: WorktreeService,
    private readonly documents: DocumentService,
    private readonly shareable: ShareableContentService,
  ) {}

  private isShareable(name: string): boolean {
    return this.documents.isDocument(name);
  }

  public async placeOf(
    taskId: string,
    documents: readonly StoredDocument[],
  ): Promise<DocumentPlace> {
    const presence = await this.worktrees.taskFolderPresence(taskId);
    if (presence === "present" || documents.length === 0) {
      return "here";
    }
    for (const { path, contentHash, size } of documents) {
      const bytes = await this.readKept({ taskId, path, maxBytes: size });
      const kept =
        bytes === null ? null : await this.shareable.contentOf(path, bytes);
      if (kept?.contentHash !== contentHash) {
        return presence;
      }
    }
    return "here";
  }

  private async isPresent(taskId: string): Promise<boolean> {
    return (await this.worktrees.taskFolderPresence(taskId)) === "present";
  }

  public async files({
    taskId,
    archived,
  }: ShareableTask): Promise<DocumentSourceFile[] | null> {
    if (archived || !(await this.isPresent(taskId))) {
      return null;
    }
    const [folder, names] = await Promise.all([
      this.worktrees.taskFolderOf(taskId),
      this.worktrees.taskFolderNames({
        taskId,
        keep: (name) => this.isShareable(name),
      }),
    ]);
    if (folder === null) {
      return null;
    }
    const paths = names
      .map((name) => `${folder}/${name}`)
      .filter((path) => this.shareable.isTaskDocument(folder, path));
    const stated = await inBatches(paths, {
      size: FILE_READS_AT_ONCE,
      map: async (path) => ({
        path,
        file: await this.worktrees.readFile(taskId, {
          path,
          maxBytes: 0,
          sniffBytes: 0,
        }),
      }),
    });
    if (!(await this.isPresent(taskId))) {
      return null;
    }
    return stated.flatMap(({ path, file }) =>
      file === null ? [] : [{ path, stamp: stampOf(file), size: file.size }],
    );
  }

  public async count(task: ShareableTask): Promise<number> {
    const named = {
      taskId: task.taskId,
      keep: (name: string) => this.isShareable(name),
    };
    const kept = task.archived
      ? await this.worktrees.keptTaskFolderNames(named)
      : null;
    if (kept !== null) {
      return kept.length;
    }
    const files = task.archived ? null : await this.files(task);
    return (
      files?.length ?? (await this.worktrees.taskFolderNames(named)).length
    );
  }

  public async restorable<Listed extends { path: string }>(
    taskId: string,
    listed: readonly Listed[],
  ): Promise<Listed[] | null> {
    const folder = await this.worktrees.taskFolderOf(taskId);
    return folder === null
      ? null
      : listed.filter(({ path }) =>
          this.shareable.isTaskDocument(folder, path),
        );
  }

  public async read({
    taskId,
    path,
    maxBytes,
  }: DocumentSourceRead): Promise<DocumentSourceBytes | null> {
    const file = await this.worktrees.readFile(taskId, {
      path,
      maxBytes,
      sniffBytes: 0,
    });
    return file === null
      ? null
      : { bytes: file.bytes, complete: file.complete, stamp: stampOf(file) };
  }

  public async isCommandAlone({
    taskId,
    path,
    size,
  }: DocumentReadInput & { size: number }): Promise<boolean> {
    if (size > COMMAND_BYTES || !this.worktrees.isInitialPrompt(path)) {
      return false;
    }
    const file = await this.read({ taskId, path, maxBytes: COMMAND_BYTES });
    return (
      file !== null &&
      file.complete &&
      this.documents.isCommandAlone({ path, bytes: file.bytes })
    );
  }

  public async keptFiles(taskId: string): Promise<string[] | null> {
    const kept = await this.worktrees.keptFiles(taskId);
    if (kept === null) {
      return null;
    }
    const { taskFolder } = kept;
    return taskFolder === null
      ? []
      : kept.paths.filter((path) =>
          this.shareable.isTaskDocument(taskFolder, path),
        );
  }

  public readKept(input: DocumentSourceRead): Promise<Uint8Array | null> {
    return this.worktrees.readKeptDocument(input);
  }
}
