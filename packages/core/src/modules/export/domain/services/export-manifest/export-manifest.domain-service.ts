import { Injectable } from "@nestjs/common";
import type {
  ExportCommentSource,
  ExportedComment,
  ExportedTask,
  ExportedThread,
  ExportManifest,
  ExportTaskEntry,
  ExportThreadSource,
} from "@repo/core/modules/export/domain/export/export.types";
import { ExportNameDomainService } from "@repo/core/modules/export/domain/services/export-name/export-name.domain-service";

const MANIFEST_VERSION = 1;
const FOLDER_LENGTH = 60;
const UNTITLED_FOLDER = "task";

function slug(title: string): string {
  const cleaned = title
    .normalize("NFKD")
    .replaceAll(/\p{M}/gu, "")
    .toLowerCase()
    .replaceAll(/[^a-z0-9]+/gu, "-")
    .replaceAll(/^-+|-+$/gu, "")
    .slice(0, FOLDER_LENGTH)
    .replaceAll(/-+$/gu, "");
  return cleaned === "" ? UNTITLED_FOLDER : cleaned;
}

function stamp(date: Date | null): string | null {
  return date === null ? null : date.toISOString();
}

@Injectable()
export class ExportManifestDomainService {
  public constructor(private readonly names: ExportNameDomainService) {}

  public folders<T extends { title: string }>(
    tasks: readonly T[],
  ): { task: T; folder: string }[] {
    const taken = new Set<string>();
    return tasks.map((task) => ({
      task,
      folder: this.names.freeName(slug(task.title), taken),
    }));
  }

  public files(
    paths: readonly string[],
    taskFolderNameOf: (path: string) => string | null,
  ): ReadonlyMap<string, string> {
    const taken = new Set<string>();
    const files = new Map<string, string>();
    for (const path of paths) {
      if (!files.has(path)) {
        const name = taskFolderNameOf(path) ?? path;
        files.set(path, this.names.freeName(name, taken));
      }
    }
    return files;
  }

  public manifest({
    exportedAt,
    tasks,
  }: {
    exportedAt: Date;
    tasks: readonly ExportTaskEntry[];
  }): ExportManifest {
    return {
      version: MANIFEST_VERSION,
      exportedAt: exportedAt.toISOString(),
      tasks: tasks.map((entry) => this.task(entry)),
    };
  }

  private task({
    folder,
    task,
    files,
    documents,
    threads,
  }: ExportTaskEntry): ExportedTask {
    return {
      folder,
      title: task.title,
      repo: task.repoName,
      branch: task.branch,
      state: task.state,
      archivedAt: stamp(task.archivedAt),
      createdAt: task.createdAt.toISOString(),
      updatedAt: task.updatedAt.toISOString(),
      documents,
      threads: threads.flatMap((thread) => this.thread(thread, files)),
    };
  }

  private thread(
    thread: ExportThreadSource,
    files: ReadonlyMap<string, string>,
  ): ExportedThread[] {
    const comments = thread.comments
      .filter(({ deleted }) => !deleted)
      .map((comment) => this.comment(comment));
    if (comments.length === 0) {
      return [];
    }
    return [
      {
        file: files.get(thread.path) ?? null,
        anchor: thread.anchor.exact,
        createdAt: thread.createdAt.toISOString(),
        resolvedAt: stamp(thread.resolvedAt),
        comments,
      },
    ];
  }

  private comment(comment: ExportCommentSource): ExportedComment {
    return {
      author: comment.author.name,
      body: comment.body,
      createdAt: comment.createdAt.toISOString(),
      editedAt: stamp(comment.editedAt),
    };
  }
}
