import { randomUUID } from "node:crypto";
import { basename, dirname, join, relative } from "node:path";

import {
  firstOfEachPath,
  isStagedDocument,
  IGNORE_EVERYTHING,
  KEPT_FILES,
  KEPT_MANIFEST,
  type KeptManifest,
  keptPathSchema,
  keptPathsOf,
  keptTaskIdSchema,
  leftCopiesOf,
  TASKS_IGNORE,
  TASKS_PREFIX,
  UNREAD_SUFFIX,
} from "@repo/core/modules/worktree/adapters/worktree-disk/kept-documents.schema";
import type {
  KeepDocumentsInput,
  KeptDocumentReadInput,
  KeptDocuments,
  PutBackDocuments,
  PutBackDocumentsInput,
  PutBackFailure,
  PutBackFilesInput,
  PutBackKeptDocuments,
  SkippedDocument,
} from "@repo/core/modules/worktree/adapters/worktree-disk/worktree-disk.port";

export interface InMemoryDisk {
  files: Map<string, string>;
  madeFolders: Set<string>;
  links: Map<string, string>;
  write(input: { path: string; content: string }): void;
  drop(path: string): void;
  hasFolder(path: string): boolean;
  realOf(path: string): string;
  isLocked(input: { worktree: string; file: string }): boolean;
}

interface Collected {
  copied: Map<string, string>;
  skipped: SkippedDocument[];
}

interface PlacedEntry {
  path: string;
  content: () => string | null;
}

function under(folder: string): (entry: string) => boolean {
  return (entry) => entry.startsWith(`${folder}/`);
}

export class InMemoryKeptDocumentsClient {
  public constructor(
    private readonly kept: string,
    private readonly disk: InMemoryDisk,
  ) {}

  public async keep({
    worktree,
    taskId,
    paths,
  }: KeepDocumentsInput): Promise<KeptDocuments> {
    const target = this.targetOf(taskId);
    const left = leftCopiesOf(taskId, this.names());
    for (const name of [...left.tmp, ...left.old]) {
      this.disk.drop(join(this.kept, name));
    }
    const collected: Collected = { copied: new Map(), skipped: [] };
    for (const path of paths) {
      this.collect({ worktree, path }, collected);
    }
    const kept = [...collected.copied.keys()].toSorted();
    if (kept.length > 0) {
      this.disk.drop(target);
      for (const path of kept) {
        const content = collected.copied.get(path) ?? "";
        this.disk.write({ path: join(target, KEPT_FILES, path), content });
      }
      const manifest: KeptManifest = { version: 1, paths: kept };
      const content = JSON.stringify(manifest);
      this.disk.write({ path: join(target, KEPT_MANIFEST), content });
    }
    return { kept, skipped: collected.skipped };
  }

  public async list(taskId: string): Promise<string[] | null> {
    const copy = this.copyOf(taskId);
    return copy === null ? null : this.manifestOf(copy);
  }

  public async read({
    taskId,
    path,
    maxBytes,
  }: KeptDocumentReadInput): Promise<Uint8Array | null> {
    const copy = this.copyOf(taskId);
    const listed = copy === null ? null : this.manifestOf(copy);
    const content =
      copy === null || listed?.includes(path) !== true
        ? null
        : (this.disk.files.get(join(copy, KEPT_FILES, path)) ?? null);
    const bytes = content === null ? null : new TextEncoder().encode(content);
    return bytes !== null && bytes.byteLength <= maxBytes ? bytes : null;
  }

  public async putBack({
    worktree,
    taskId,
  }: PutBackDocumentsInput): Promise<PutBackKeptDocuments | null> {
    const target = this.targetOf(taskId);
    const manifest = join(target, KEPT_MANIFEST);
    if (this.disk.isLocked({ worktree: this.kept, file: manifest })) {
      return {
        putBack: [],
        alreadyThere: [],
        failed: [{ path: KEPT_MANIFEST, reason: "unreadable" }],
      };
    }
    const paths = this.manifestOf(target);
    if (paths === null) {
      return null;
    }
    return this.place(
      worktree,
      paths.map((path) => ({
        path,
        content: () => {
          const file = join(target, KEPT_FILES, path);
          return this.disk.isLocked({ worktree: this.kept, file })
            ? null
            : (this.disk.files.get(file) ?? "");
        },
      })),
    );
  }

  public async setAside(taskId: string): Promise<string | null> {
    const from = this.copyOf(taskId);
    if (from === null) {
      return null;
    }
    const to = join(this.kept, `${taskId}.${randomUUID()}${UNREAD_SUFFIX}`);
    this.move(from, to);
    return to;
  }

  public async putBackFiles({
    worktree,
    files,
  }: PutBackFilesInput): Promise<PutBackDocuments> {
    const decoder = new TextDecoder();
    const { putBack, alreadyThere } = this.place(
      worktree,
      firstOfEachPath(files).map(({ path, content }) => ({
        path,
        content: () => decoder.decode(content),
      })),
    );
    return { putBack, alreadyThere };
  }

  private place(
    worktree: string,
    entries: readonly PlacedEntry[],
  ): PutBackKeptDocuments {
    if (entries.some(({ path }) => path.startsWith(TASKS_PREFIX))) {
      this.writeNew(worktree, {
        path: TASKS_IGNORE,
        content: () => IGNORE_EVERYTHING,
      });
    }
    const placed: PutBackKeptDocuments = {
      putBack: [],
      alreadyThere: [],
      failed: [],
    };
    for (const entry of entries) {
      const { path } = entry;
      const at = this.writeNew(worktree, entry);
      if (at === "written") {
        placed.putBack.push(path);
      } else if (at === "there") {
        placed.alreadyThere.push(path);
      } else {
        placed.failed.push({ path, reason: at });
      }
    }
    return placed;
  }

  private collect(
    { worktree, path }: { worktree: string; path: string },
    { copied, skipped }: Collected,
  ): void {
    const parsed = keptPathSchema.safeParse(path);
    if (!parsed.success) {
      skipped.push({ path, reason: "outside" });
      return;
    }
    const full = join(worktree, parsed.data);
    if (this.disk.realOf(dirname(full)) !== dirname(full)) {
      skipped.push({ path, reason: "outside" });
      return;
    }
    const isUnder = (entry: string): boolean =>
      entry === full || entry.startsWith(`${full}/`);
    const { files: all, madeFolders, links: allLinks } = this.disk;
    const files = [...all.keys()].filter(
      (file) =>
        isUnder(file) &&
        !madeFolders.has(file) &&
        !isStagedDocument(basename(file)),
    );
    const links = [...allLinks.keys()].filter(isUnder);
    const entries = [...all.keys(), ...madeFolders, ...links];
    const empty = [...madeFolders].filter(
      (folder) => isUnder(folder) && !entries.some(under(folder)),
    );
    if (files.length + links.length + empty.length === 0) {
      skipped.push({ path, reason: "missing" });
      return;
    }
    for (const link of links) {
      skipped.push({ path: relative(worktree, link), reason: "outside" });
    }
    for (const folder of empty) {
      skipped.push({ path: relative(worktree, folder), reason: "missing" });
    }
    for (const file of files.filter(
      (one) => !links.some((link) => under(link)(one)),
    )) {
      const at = relative(worktree, file);
      if (this.disk.isLocked({ worktree, file })) {
        skipped.push({ path: at, reason: "unreadable" });
      } else if (this.disk.realOf(file) === file) {
        copied.set(at, all.get(file) ?? "");
      } else {
        skipped.push({ path: at, reason: "outside" });
      }
    }
  }

  private targetOf(taskId: string): string {
    const target = this.placeOf(taskId);
    const from = this.copyOf(taskId);
    if (from !== null && from !== target) {
      this.move(from, target);
    }
    return target;
  }

  private move(from: string, to: string): void {
    const { files } = this.disk;
    for (const entry of [...files.keys()].filter(under(from))) {
      files.set(to + entry.slice(from.length), files.get(entry) ?? "");
      files.delete(entry);
    }
  }

  private copyOf(taskId: string): string | null {
    const target = this.placeOf(taskId);
    if (this.disk.hasFolder(target)) {
      return target;
    }
    const { old } = leftCopiesOf(taskId, this.names());
    const [aside] = old;
    return old.length === 1 && aside !== undefined
      ? join(this.kept, aside)
      : null;
  }

  private placeOf(taskId: string): string {
    if (!keptTaskIdSchema.safeParse(taskId).success) {
      throw new Error(`${JSON.stringify(taskId)} is not a task id`);
    }
    return join(this.kept, taskId);
  }

  private names(): Set<string> {
    return new Set(
      [...this.disk.files.keys()]
        .filter(under(this.kept))
        .map((entry) => entry.slice(this.kept.length + 1).split("/")[0] ?? ""),
    );
  }

  private manifestOf(target: string): string[] | null {
    const { files } = this.disk;
    const paths = keptPathsOf(files.get(join(target, KEPT_MANIFEST)) ?? "");
    const whole = paths?.every((path) =>
      files.has(join(target, KEPT_FILES, path)),
    );
    return whole === true ? paths : null;
  }

  private writeNew(
    worktree: string,
    { path, content }: PlacedEntry,
  ): "written" | "there" | PutBackFailure {
    const root = this.disk.realOf(worktree);
    const parent = this.disk.realOf(dirname(join(worktree, path)));
    if (parent !== root && !parent.startsWith(`${root}/`)) {
      return "unwritable";
    }
    const file = join(parent, path.split("/").at(-1) ?? "");
    const { files, links } = this.disk;
    for (const staged of [...files.keys()].filter(
      (one) => dirname(one) === parent && isStagedDocument(basename(one)),
    )) {
      files.delete(staged);
    }
    if (links.has(file)) {
      const real = this.disk.realOf(file);
      return files.has(real) || this.disk.hasFolder(real)
        ? "there"
        : "unwritable";
    }
    if (files.has(file) || this.disk.hasFolder(file)) {
      return "there";
    }
    const text = content();
    if (text === null) {
      return "unreadable";
    }
    if (this.disk.isLocked({ worktree, file })) {
      return "unwritable";
    }
    this.disk.write({ path: file, content: text });
    return "written";
  }
}
