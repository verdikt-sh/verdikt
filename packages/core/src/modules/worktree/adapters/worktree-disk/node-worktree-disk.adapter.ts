import { constants, type Stats } from "node:fs";
import {
  type FileHandle,
  lstat,
  open,
  readdir,
  realpath,
  stat,
  unlink,
} from "node:fs/promises";
import { homedir, userInfo } from "node:os";
import { basename, dirname, isAbsolute, join, sep } from "node:path";
import { StringDecoder } from "node:string_decoder";

import {
  FILE_READS_AT_ONCE,
  inBatches,
} from "@repo/core/libs/async/in-batches";
import {
  isGone,
  isMissing,
  isOutOfReach,
  isReadOnly,
} from "@repo/core/libs/fs/fs-errors";
import { writeScriptFile } from "@repo/core/libs/fs/script-file";
import { InitialPromptClient } from "@repo/core/modules/worktree/adapters/worktree-disk/initial-prompt.client";
import { KeptDocumentsClient } from "@repo/core/modules/worktree/adapters/worktree-disk/kept-documents.client";
import { LaneFoldersClient } from "@repo/core/modules/worktree/adapters/worktree-disk/lane-folders.client";
import { LeavingDocumentsClient } from "@repo/core/modules/worktree/adapters/worktree-disk/leaving-documents.client";
import { TaskFolderNamesClient } from "@repo/core/modules/worktree/adapters/worktree-disk/task-folder-names.client";
import {
  type BringFileInput,
  type FolderPresence,
  type KeepDocumentsInput,
  type KeptDocumentReadInput,
  type KeptDocuments,
  type PutBackDocuments,
  type PutBackDocumentsInput,
  type PutBackKeptDocuments,
  type PutBackFilesInput,
  type LaneFolderInput,
  type LaneFolderRemoval,
  type RemovalFactsInput,
  type TaskFileInput,
  type TaskFileDeletion,
  type TaskFolderHead,
  type TaskFolderFileInput,
  type TaskFolderInput,
  type TaskFolderNamesInput,
  type WorktreeDiskPort,
  type WorktreeFileBytes,
  type WorktreeFileInput,
  type WorktreeProbeInput,
  type WorktreeResolveInput,
} from "@repo/core/modules/worktree/adapters/worktree-disk/worktree-disk.port";
import {
  type RemovalFacts,
  TASKS_FOLDER,
} from "@repo/core/modules/worktree/domain/worktree/worktree.types";

const OPEN_INSIDE =
  constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK;

interface OpenedFile {
  real: string;
  handle: FileHandle;
  size: number;
  modifiedAt: Date;
}

async function realOf(path: string): Promise<string | null> {
  try {
    return await realpath(path);
  } catch (error) {
    const parent = dirname(path);
    if (!isMissing(error) || parent === path) {
      return null;
    }
    const real = await realOf(parent);
    return real === null ? null : join(real, basename(path));
  }
}

async function entryAt(path: string): Promise<Stats | "missing" | null> {
  try {
    return await lstat(path);
  } catch (error) {
    return isMissing(error) ? "missing" : null;
  }
}

async function folderAt(path: string): Promise<Stats | null> {
  try {
    return await stat(path);
  } catch {
    return null;
  }
}

export interface NodeWorktreeDiskOptions {
  keptDocuments: string;
}

export class NodeWorktreeDiskAdapter implements WorktreeDiskPort {
  private readonly kept: KeptDocumentsClient;
  public readonly leaving: LeavingDocumentsClient;
  private readonly lanes = new LaneFoldersClient(realOf);

  private readonly names = new TaskFolderNamesClient();
  private readonly initialPrompt = new InitialPromptClient();

  public constructor(private readonly options: NodeWorktreeDiskOptions) {
    this.kept = new KeptDocumentsClient(options.keptDocuments);
    this.leaving = new LeavingDocumentsClient(options.keptDocuments);
  }

  public keptDocumentsFolder(): string {
    return this.options.keptDocuments;
  }

  public worktreesFolder(): string {
    return join(homedir(), "Verdikt", "worktrees");
  }

  public osUserName(): string | null {
    try {
      const { username } = userInfo();
      return username === "" ? null : username;
    } catch {
      return null;
    }
  }

  public async folders(path: string): Promise<string[]> {
    try {
      const entries = await readdir(path, { withFileTypes: true });
      return entries
        .filter((entry) => entry.isDirectory())
        .map((entry) => entry.name);
    } catch (error) {
      if (isMissing(error)) {
        return [];
      }
      throw error;
    }
  }

  public writeTaskFile(input: TaskFileInput): Promise<void> {
    return this.initialPrompt.write(input);
  }

  public bringFile({ worktree, ...file }: BringFileInput): Promise<void> {
    return writeScriptFile({ root: worktree, ...file });
  }

  public restoreTaskFile(input: TaskFileInput): Promise<boolean> {
    return this.initialPrompt.restore(input);
  }

  public async readTaskFolder({
    worktree,
    slug,
    keep,
    headBytes,
  }: TaskFolderInput): Promise<TaskFolderHead[]> {
    const place = await this.names.placeOf({ worktree, slug });
    if (place === null) {
      return [];
    }
    const { folder } = place;
    const names = (await this.names.namesOf(place)).filter(keep).toSorted();
    const files = await inBatches(names, {
      size: FILE_READS_AT_ONCE,
      map: (name) => this.readHead({ folder, name, headBytes }),
    });
    return files.filter((file) => file !== null);
  }

  public async taskFolderNames(input: TaskFolderNamesInput): Promise<string[]> {
    const place = await this.names.placeOf(input);
    return place === null ? [] : this.names.namesOf(place);
  }

  public async deleteTaskFile({
    worktree,
    slug,
    name,
  }: TaskFolderFileInput): Promise<Exclude<TaskFileDeletion, "refused">> {
    const inside = join(TASKS_FOLDER, slug, name);
    const folder = await this.resolveFolder({
      worktree,
      path: dirname(inside),
    });
    if (folder === null) {
      return "missing";
    }
    const path = join(folder, basename(inside));
    const entry = await entryAt(path);
    if (entry === "missing" || entry === null || !entry.isFile()) {
      return "missing";
    }
    try {
      await unlink(path);
      return "deleted";
    } catch (error) {
      if (isMissing(error)) {
        return "missing";
      }
      if (isReadOnly(error)) {
        return "read-only";
      }
      throw error;
    }
  }

  private async readHead({
    folder,
    name,
    headBytes,
  }: {
    folder: string;
    name: string;
    headBytes: number;
  }): Promise<TaskFolderHead | null> {
    try {
      const handle = await open(
        join(folder, name),
        constants.O_RDONLY | constants.O_NOFOLLOW,
      );
      try {
        const buffer = Buffer.alloc(headBytes);
        const { bytesRead } = await handle.read(buffer, 0, headBytes, 0);
        const { mtime } = await handle.stat();
        return {
          name,
          head: new StringDecoder("utf8").write(buffer.subarray(0, bytesRead)),
          modifiedAt: mtime,
        };
      } finally {
        await handle.close();
      }
    } catch (error) {
      if (isGone(error)) {
        return null;
      }
      throw error;
    }
  }
  public async readFile({
    worktree,
    path,
    maxBytes,
    sniffBytes,
  }: WorktreeFileInput): Promise<WorktreeFileBytes | null> {
    const opened = await this.openInside({ worktree, path });
    if (opened === null) {
      return null;
    }
    try {
      const complete = opened.size <= maxBytes;
      const bytes = await this.readBytes(
        opened.handle,
        complete ? opened.size : Math.min(sniffBytes, opened.size),
      );
      return {
        size: opened.size,
        modifiedAt: opened.modifiedAt,
        bytes,
        complete,
      };
    } finally {
      await opened.handle.close();
    }
  }

  public probeFiles({
    worktree,
    paths,
    sniffBytes,
  }: WorktreeProbeInput): Promise<(Uint8Array | null)[]> {
    return inBatches(paths, {
      size: FILE_READS_AT_ONCE,
      map: (path) =>
        this.probe({ worktree, path, sniffBytes }).catch(() => null),
    });
  }

  public async resolveFolder({
    worktree,
    path,
  }: WorktreeResolveInput): Promise<string | null> {
    try {
      const real = await this.realInside({ worktree, path });
      return real !== null && (await stat(real)).isDirectory() ? real : null;
    } catch (error) {
      if (isOutOfReach(error)) {
        return null;
      }
      throw error;
    }
  }

  public async presence(path: string): Promise<FolderPresence> {
    const entry = await entryAt(path);
    if (entry === null) {
      return "unknown";
    }
    return entry === "missing" ? "missing" : "present";
  }

  public removeLaneFolder(input: LaneFolderInput): Promise<LaneFolderRemoval> {
    return this.lanes.remove(input);
  }

  public removeFolderIfEmpty(path: string): Promise<boolean> {
    return this.lanes.removeIfEmpty(path);
  }

  public realPath(path: string): Promise<string | null> {
    return realOf(path);
  }

  public async removalFacts({
    path,
    repoRoot,
  }: RemovalFactsInput): Promise<RemovalFacts> {
    const worktrees = this.worktreesFolder();
    const [real, worktreesFolder, root, entry, home] = await Promise.all([
      realOf(path),
      realOf(worktrees),
      realOf(repoRoot),
      entryAt(path),
      folderAt(worktrees),
    ]);
    if (entry === null) {
      return {
        real,
        worktreesFolder,
        repoRoot: root,
        folder: null,
        sameDevice: null,
      };
    }
    if (entry === "missing") {
      return {
        real,
        worktreesFolder,
        repoRoot: root,
        folder: true,
        sameDevice: true,
      };
    }
    return {
      real,
      worktreesFolder,
      repoRoot: root,
      folder: entry.isDirectory(),
      sameDevice: home === null ? null : entry.dev === home.dev,
    };
  }

  public keepDocuments(input: KeepDocumentsInput): Promise<KeptDocuments> {
    return this.kept.keep(input);
  }

  public keptDocuments(taskId: string): Promise<string[] | null> {
    return this.kept.list(taskId);
  }

  public readKeptDocument(
    input: KeptDocumentReadInput,
  ): Promise<Uint8Array | null> {
    return this.kept.read(input);
  }

  public putBackDocuments(
    input: PutBackDocumentsInput,
  ): Promise<PutBackKeptDocuments | null> {
    return this.kept.putBack(input);
  }

  public setKeptAside(taskId: string): Promise<string | null> {
    return this.kept.setAside(taskId);
  }

  public putBackFiles(input: PutBackFilesInput): Promise<PutBackDocuments> {
    return this.kept.putBackFiles(input);
  }

  private async realInside({
    worktree,
    path,
  }: WorktreeResolveInput): Promise<string | null> {
    const root = await realpath(worktree);
    const real = await realpath(isAbsolute(path) ? path : join(root, path));
    return real === root || real.startsWith(root + sep) ? real : null;
  }

  private async probe({
    worktree,
    path,
    sniffBytes,
  }: WorktreeResolveInput & {
    sniffBytes: number;
  }): Promise<Uint8Array | null> {
    const opened = await this.openInside({ worktree, path });
    if (opened === null) {
      return null;
    }
    try {
      return await this.readBytes(
        opened.handle,
        Math.min(sniffBytes, opened.size),
      );
    } finally {
      await opened.handle.close();
    }
  }

  private async openInside({
    worktree,
    path,
  }: WorktreeResolveInput): Promise<OpenedFile | null> {
    try {
      const real = await this.realInside({ worktree, path });
      if (real === null) {
        return null;
      }
      const handle = await this.openFile(real);
      if (handle === null) {
        return null;
      }
      const stats = await handle.stat().catch(async (error: unknown) => {
        await handle.close();
        throw error;
      });
      if (!stats.isFile()) {
        await handle.close();
        return null;
      }
      return { real, handle, size: stats.size, modifiedAt: stats.mtime };
    } catch (error) {
      if (isOutOfReach(error)) {
        return null;
      }
      throw error;
    }
  }

  private async openFile(real: string): Promise<FileHandle | null> {
    try {
      return await open(real, OPEN_INSIDE);
    } catch (error) {
      if ((await stat(real)).isFile()) {
        throw error;
      }
      return null;
    }
  }

  private async readBytes(
    handle: FileHandle,
    length: number,
  ): Promise<Uint8Array> {
    const buffer = Buffer.alloc(length);
    let filled = 0;
    while (filled < length) {
      const { bytesRead } = await handle.read(
        buffer,
        filled,
        length - filled,
        filled,
      );
      if (bytesRead === 0) {
        break;
      }
      filled += bytesRead;
    }
    return new Uint8Array(buffer.buffer, buffer.byteOffset, filled);
  }
}
