import { dirname, isAbsolute, join, relative, sep } from "node:path";
import { StringDecoder } from "node:string_decoder";

import { ArgumentInvalidException } from "@repo/core/libs/exceptions/exception";
import { InMemoryKeptDocumentsClient } from "@repo/core/modules/worktree/adapters/worktree-disk/in-memory-kept-documents.client";
import { IGNORE_EVERYTHING } from "@repo/core/modules/worktree/adapters/worktree-disk/kept-documents.schema";
import {
  type BringFileInput,
  type FolderPresence,
  INITIAL_PROMPT_FILE,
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
  TASK_FOLDER_LINKED,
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
import { LaneFolderDomainService } from "@repo/core/modules/worktree/domain/services/lane-folder/lane-folder.domain-service";
import {
  type RemovalFacts,
  TASKS_FOLDER,
} from "@repo/core/modules/worktree/domain/worktree/worktree.types";
import { isTaskFolderName } from "@repo/server-contract/document-path";

export const IN_MEMORY_HOME = "/fake/home";

export interface WriteFileInput {
  path: string;
  content: string;
  at?: Date;
}

export interface WriteBytesInput {
  path: string;
  bytes: Uint8Array;
  at?: Date;
}

const LANE_FOLDERS = new LaneFolderDomainService();

const PARENT = "..";

export class InMemoryWorktreeDiskAdapter implements WorktreeDiskPort {
  public readonly files = new Map<string, string>();
  public readonly modifiedAt = new Map<string, Date>();
  public readonly madeFolders = new Set<string>();
  private readonly rawBytes = new Map<string, Uint8Array>();
  private readonly locked = new Set<string>();
  private readonly readOnly = new Set<string>();
  private readonly links = new Map<string, string>();
  private readonly otherDevices = new Set<string>();
  public userName: string | null = "fake";
  public failWrites = false;
  private readsFail = false;
  private readonly keptDocumentsClient: InMemoryKeptDocumentsClient;

  public constructor(kept = "/fake/app-data/archived-documents") {
    this.keptDocumentsClient = new InMemoryKeptDocumentsClient(kept, {
      files: this.files,
      madeFolders: this.madeFolders,
      links: this.links,
      write: (input) => this.writeFile(input),
      drop: (path) => this.dropFolder(path),
      hasFolder: (path) => this.hasFolder(path),
      realOf: (path) => this.realOf(path),
      isLocked: (input) => this.isLocked(input),
    });
  }

  public worktreesFolder(): string {
    return join(IN_MEMORY_HOME, "Verdikt", "worktrees");
  }

  public osUserName(): string | null {
    return this.userName;
  }

  public failReads(fail: boolean): void {
    this.readsFail = fail;
  }

  public makeFolder(path: string): void {
    this.madeFolders.add(path);
  }

  public lock(path: string): void {
    this.locked.add(path);
  }

  public unlock(path: string): void {
    this.locked.delete(path);
  }

  public makeReadOnly(folder: string): void {
    this.readOnly.add(folder);
  }

  public link(path: string, target: string): void {
    this.links.set(path, target);
  }

  public otherDevice(path: string): void {
    this.otherDevices.add(path);
  }

  public dropFolder(path: string): void {
    const isUnder = (entry: string): boolean =>
      entry === path || entry.startsWith(`${path}/`);
    for (const entry of [...this.madeFolders].filter(isUnder)) {
      this.madeFolders.delete(entry);
    }
    for (const entry of [...this.files.keys()].filter(isUnder)) {
      this.files.delete(entry);
      this.rawBytes.delete(entry);
      this.modifiedAt.delete(entry);
    }
  }

  public writeFile({ path, content, at = new Date() }: WriteFileInput): void {
    this.files.set(path, content);
    this.rawBytes.delete(path);
    this.modifiedAt.set(path, at);
  }

  public writeBytes({ path, bytes, at = new Date() }: WriteBytesInput): void {
    this.files.set(path, new TextDecoder().decode(bytes));
    this.rawBytes.set(path, bytes);
    this.modifiedAt.set(path, at);
  }

  public folders(path: string): Promise<string[]> {
    const names = [...this.madeFolders, ...this.files.keys()].flatMap(
      (entry) => {
        const inside = relative(path, entry);
        const [first = ""] = inside.split("/");
        const isChild =
          inside !== "" && !inside.startsWith("..") && !first.startsWith("/");
        const isFolder = inside.includes("/") || this.madeFolders.has(entry);
        return isChild && isFolder ? [first] : [];
      },
    );
    return Promise.resolve([...new Set(names)].toSorted());
  }

  public writeTaskFile({
    worktree,
    slug,
    prompt,
  }: TaskFileInput): Promise<void> {
    if (this.failWrites) {
      return Promise.reject(new Error("the fake disk refuses to write"));
    }
    const tasks = join(worktree, TASKS_FOLDER);
    const file = join(tasks, slug, INITIAL_PROMPT_FILE);
    if (
      [file, join(tasks, slug), tasks, dirname(tasks)].some((path) =>
        this.links.has(path),
      )
    ) {
      return Promise.reject(new ArgumentInvalidException(TASK_FOLDER_LINKED));
    }
    const ignore = join(tasks, ".gitignore");
    if (!this.files.has(ignore)) {
      this.writeFile({ path: ignore, content: IGNORE_EVERYTHING });
    }
    this.writeFile({ path: file, content: prompt });
    return Promise.resolve();
  }

  public bringFile({ worktree, path, content }: BringFileInput): Promise<void> {
    const at = join(worktree, path);
    if (this.failWrites) {
      return Promise.reject(new Error("the fake disk refuses to write"));
    }
    if (this.links.has(at) || this.hasFolder(at)) {
      return Promise.reject(new Error("a script cannot be written there"));
    }
    this.writeFile({ path: at, content });
    return Promise.resolve();
  }

  public async restoreTaskFile(input: TaskFileInput): Promise<boolean> {
    const folder = join(input.worktree, TASKS_FOLDER, input.slug);
    const file = join(folder, INITIAL_PROMPT_FILE);
    if (this.files.has(file) || this.links.has(file)) {
      return false;
    }
    await this.writeTaskFile(input);
    return true;
  }

  public readTaskFolder({
    worktree,
    slug,
    keep,
    headBytes,
  }: TaskFolderInput): Promise<TaskFolderHead[]> {
    if (this.readsFail) {
      return Promise.reject(new Error("the fake disk refuses to read"));
    }
    const folder = join(worktree, TASKS_FOLDER, slug);
    const files = [...this.files.entries()]
      .filter(
        ([path]) =>
          this.isNamedIn(folder, path) &&
          keep(path.slice(folder.length + 1)) &&
          !this.madeFolders.has(path),
      )
      .map(([path, content]): TaskFolderHead => {
        const bytes = Buffer.from(content, "utf8").subarray(0, headBytes);
        return {
          name: path.slice(folder.length + 1),
          head: new StringDecoder("utf8").write(bytes),
          modifiedAt: this.modifiedAt.get(path) ?? new Date(0),
        };
      })
      .toSorted((one, other) => (one.name < other.name ? -1 : 1));
    return Promise.resolve(files);
  }

  public taskFolderNames({
    worktree,
    slug,
  }: TaskFolderNamesInput): Promise<string[]> {
    const folder = join(worktree, TASKS_FOLDER, slug);
    if (this.readsFail || this.locked.has(folder)) {
      return Promise.reject(new Error("the fake disk refuses to read"));
    }
    return Promise.resolve(
      [...this.files.keys()]
        .filter(
          (path) => this.isNamedIn(folder, path) && !this.madeFolders.has(path),
        )
        .map((path) => path.slice(folder.length + 1)),
    );
  }

  public deleteTaskFile({
    worktree,
    slug,
    name,
  }: TaskFolderFileInput): Promise<Exclude<TaskFileDeletion, "refused">> {
    const path = join(worktree, TASKS_FOLDER, slug, name);
    if (
      !this.files.has(path) ||
      this.madeFolders.has(path) ||
      this.links.has(path)
    ) {
      return Promise.resolve("missing");
    }
    if (this.readOnly.has(dirname(path))) {
      return Promise.resolve("read-only");
    }
    this.files.delete(path);
    this.rawBytes.delete(path);
    this.modifiedAt.delete(path);
    return Promise.resolve("deleted");
  }

  public readFile({
    worktree,
    path,
    maxBytes,
    sniffBytes,
  }: WorktreeFileInput): Promise<WorktreeFileBytes | null> {
    const file = this.fileAt({ worktree, path });
    if (file === null) {
      return Promise.resolve(null);
    }
    const bytes = this.bytesOf(file);
    const complete = bytes.byteLength <= maxBytes;
    return Promise.resolve({
      size: bytes.byteLength,
      modifiedAt: this.modifiedAt.get(file) ?? new Date(0),
      bytes: complete ? bytes : bytes.subarray(0, sniffBytes),
      complete,
    });
  }

  public probeFiles({
    worktree,
    paths,
    sniffBytes,
  }: WorktreeProbeInput): Promise<(Uint8Array | null)[]> {
    return Promise.resolve(
      paths.map((path) => {
        const file = this.fileAt({ worktree, path });
        return file === null
          ? null
          : this.bytesOf(file).subarray(0, sniffBytes);
      }),
    );
  }

  public resolveFolder({
    worktree,
    path,
  }: WorktreeResolveInput): Promise<string | null> {
    const folder = join(worktree, path);
    const inside = relative(worktree, folder);
    const [first = ""] = inside.split(sep);
    const known =
      this.madeFolders.has(folder) ||
      [...this.files.keys()].some((file) => file.startsWith(folder + sep));
    return Promise.resolve(
      first === PARENT || isAbsolute(inside) || !known ? null : folder,
    );
  }

  public presence(path: string): Promise<FolderPresence> {
    if (this.readsFail) {
      return Promise.resolve("unknown");
    }
    const there =
      this.links.has(path) || this.files.has(path) || this.hasFolder(path);
    return Promise.resolve(there ? "present" : "missing");
  }

  public removeFolderIfEmpty(path: string): Promise<boolean> {
    const holds = [...this.files.keys(), ...this.madeFolders].some((entry) =>
      entry.startsWith(`${path}/`),
    );
    return Promise.resolve(!holds && this.madeFolders.delete(path));
  }

  public removeLaneFolder({
    taskWorktree,
    path,
  }: LaneFolderInput): Promise<LaneFolderRemoval> {
    if (this.readsFail) {
      return Promise.resolve("failed");
    }
    const may = LANE_FOLDERS.mayRemove({
      path,
      realPath: isAbsolute(path) ? this.realOf(path) : null,
      realLanesFolder: this.realOf(LANE_FOLDERS.lanesFolderOf(taskWorktree)),
    });
    if (!may) {
      return Promise.resolve("refused");
    }
    const inside = (entry: string) =>
      entry === path || entry.startsWith(`${path}/`);
    for (const entry of [...this.files.keys()].filter(inside)) {
      this.files.delete(entry);
      this.rawBytes.delete(entry);
      this.modifiedAt.delete(entry);
    }
    for (const entry of [...this.madeFolders].filter(inside)) {
      this.madeFolders.delete(entry);
    }
    return Promise.resolve("removed");
  }

  public realPath(path: string): Promise<string | null> {
    return Promise.resolve(this.readsFail ? null : this.realOf(path));
  }

  public removalFacts({
    path,
    repoRoot,
  }: RemovalFactsInput): Promise<RemovalFacts> {
    if (this.readsFail) {
      return Promise.resolve({
        real: null,
        worktreesFolder: null,
        repoRoot: null,
        folder: null,
        sameDevice: null,
      });
    }
    const isFolder =
      !this.links.has(path) &&
      !(this.files.has(path) && !this.madeFolders.has(path));
    return Promise.resolve({
      real: this.realOf(path),
      worktreesFolder: this.realOf(this.worktreesFolder()),
      repoRoot: this.realOf(repoRoot),
      folder: isFolder,
      sameDevice: !this.otherDevices.has(path),
    });
  }

  public keepDocuments(input: KeepDocumentsInput): Promise<KeptDocuments> {
    return this.keptDocumentsClient.keep(input);
  }

  public keptDocuments(taskId: string): Promise<string[] | null> {
    return this.keptDocumentsClient.list(taskId);
  }

  public readKeptDocument(
    input: KeptDocumentReadInput,
  ): Promise<Uint8Array | null> {
    return this.keptDocumentsClient.read(input);
  }

  public putBackDocuments(
    input: PutBackDocumentsInput,
  ): Promise<PutBackKeptDocuments | null> {
    return this.keptDocumentsClient.putBack(input);
  }

  public setKeptAside(taskId: string): Promise<string | null> {
    return this.keptDocumentsClient.setAside(taskId);
  }

  public putBackFiles(input: PutBackFilesInput): Promise<PutBackDocuments> {
    return this.keptDocumentsClient.putBackFiles(input);
  }

  private hasFolder(path: string): boolean {
    return [...this.madeFolders, ...this.files.keys()].some(
      (entry) =>
        (entry === path && this.madeFolders.has(entry)) ||
        entry.startsWith(`${path}/`),
    );
  }

  private realOf(path: string): string {
    for (const [link, target] of this.links) {
      if (path === link || path.startsWith(`${link}/`)) {
        return this.realOf(target + path.slice(link.length));
      }
    }
    return path;
  }

  private fileAt({ worktree, path }: WorktreeResolveInput): string | null {
    const file = join(worktree, path);
    const inside = relative(worktree, file);
    const [first = ""] = inside.split(sep);
    if (
      inside === "" ||
      first === PARENT ||
      isAbsolute(inside) ||
      !this.files.has(file) ||
      this.madeFolders.has(file) ||
      this.isLocked({ worktree, file })
    ) {
      return null;
    }
    return file;
  }

  private isLocked({
    worktree,
    file,
  }: {
    worktree: string;
    file: string;
  }): boolean {
    for (
      let at = file;
      at !== worktree && at !== dirname(at);
      at = dirname(at)
    ) {
      if (this.locked.has(at)) {
        return true;
      }
    }
    return false;
  }

  private bytesOf(file: string): Uint8Array {
    return (
      this.rawBytes.get(file) ??
      new TextEncoder().encode(this.files.get(file) ?? "")
    );
  }

  private isNamedIn(folder: string, path: string): boolean {
    return (
      path.startsWith(`${folder}/`) &&
      isTaskFolderName(path.slice(folder.length + 1))
    );
  }
}
