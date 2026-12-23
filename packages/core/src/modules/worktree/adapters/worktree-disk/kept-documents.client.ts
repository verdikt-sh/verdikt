import { randomUUID } from "node:crypto";
import { constants } from "node:fs";
import {
  lstat,
  mkdir,
  open,
  readdir,
  readFile,
  realpath,
  rename,
  rm,
  writeFile,
} from "node:fs/promises";
import { dirname, join } from "node:path";

import {
  ASIDE_SUFFIX,
  firstOfEachPath,
  isStagedDocument,
  KEPT_FILES,
  KEPT_MANIFEST,
  type KeptManifest,
  keptPathSchema,
  keptPathsOf,
  keptTaskIdSchema,
  leftCopiesOf,
  STAGED_SUFFIX,
  UNREAD_SUFFIX,
} from "@repo/core/modules/worktree/adapters/worktree-disk/kept-documents.schema";
import {
  codeOf,
  entryAt,
  isInside,
  PlacedDocumentsClient,
} from "@repo/core/modules/worktree/adapters/worktree-disk/placed-documents.client";
import type {
  KeepDocumentsInput,
  KeptDocumentReadInput,
  KeptDocuments,
  PutBackDocuments,
  PutBackDocumentsInput,
  PutBackFilesInput,
  PutBackKeptDocuments,
  SkippedDocument,
  SkippedReason,
} from "@repo/core/modules/worktree/adapters/worktree-disk/worktree-disk.port";

const REPLACED_CODES: ReadonlySet<unknown> = new Set(["ENOTEMPTY", "EEXIST"]);

const ABSENT_CODES: ReadonlySet<unknown> = new Set(["ENOENT", "ENOTDIR"]);

interface Collected {
  kept: Map<string, Uint8Array>;
  skipped: SkippedDocument[];
}

function readFailureOf(error: unknown): SkippedReason {
  const code = codeOf(error);
  if (code === "ENOENT") {
    return "missing";
  }
  return code === "ELOOP" ? "outside" : "unreadable";
}

export class KeptDocumentsClient {
  private readonly placed = new PlacedDocumentsClient();

  public constructor(private readonly root: string) {}

  public async keep({
    worktree,
    taskId,
    paths,
  }: KeepDocumentsInput): Promise<KeptDocuments> {
    const target = await this.ready(taskId);
    const collected = await this.collect(worktree, paths);
    const kept = [...collected.kept.keys()].toSorted();
    if (kept.length === 0) {
      return { kept, skipped: collected.skipped };
    }
    const staged = join(this.root, `${taskId}.${randomUUID()}${STAGED_SUFFIX}`);
    try {
      for (const path of kept) {
        const copy = join(staged, KEPT_FILES, path);
        await mkdir(dirname(copy), { recursive: true });
        await writeFile(copy, collected.kept.get(path) ?? new Uint8Array());
      }
      const manifest: KeptManifest = { version: 1, paths: kept };
      await writeFile(join(staged, KEPT_MANIFEST), JSON.stringify(manifest));
      await this.replace({ staged, target, taskId });
    } finally {
      await rm(staged, { recursive: true, force: true });
    }
    return { kept, skipped: collected.skipped };
  }

  public async list(taskId: string): Promise<string[] | null> {
    const copy = await this.copyOf(taskId);
    return copy === null ? null : this.manifestOf(copy);
  }

  public async read({
    taskId,
    path,
    maxBytes,
  }: KeptDocumentReadInput): Promise<Uint8Array | null> {
    const copy = await this.copyOf(taskId);
    const listed = copy === null ? null : await this.manifestOf(copy);
    if (copy === null || listed?.includes(path) !== true) {
      return null;
    }
    const files = join(copy, KEPT_FILES);
    const file = join(files, path);
    const stats = await lstat(file).catch(() => null);
    if (stats === null || stats.size > maxBytes) {
      return null;
    }
    const bytes = await this.readRegular({
      root: await realpath(files),
      path: file,
    });
    return bytes instanceof Uint8Array && bytes.byteLength <= maxBytes
      ? new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength)
      : null;
  }

  public async putBack({
    worktree,
    taskId,
  }: PutBackDocumentsInput): Promise<PutBackKeptDocuments | null> {
    const target = this.targetOf(taskId);
    await this.recover(taskId);
    let paths: string[] | null;
    try {
      paths = await this.manifestOf(target);
    } catch {
      return {
        putBack: [],
        alreadyThere: [],
        failed: [{ path: KEPT_MANIFEST, reason: "unreadable" }],
      };
    }
    if (paths === null) {
      return null;
    }
    return this.placed.place(
      await realpath(worktree),
      paths.map((path) => ({
        path,
        content: () => readFile(join(target, KEPT_FILES, path)),
      })),
    );
  }

  public async setAside(taskId: string): Promise<string | null> {
    const copy = await this.copyOf(taskId);
    if (copy === null) {
      return null;
    }
    const aside = join(this.root, `${taskId}.${randomUUID()}${UNREAD_SUFFIX}`);
    await rename(copy, aside);
    return aside;
  }

  public async putBackFiles({
    worktree,
    files,
  }: PutBackFilesInput): Promise<PutBackDocuments> {
    const { putBack, alreadyThere } = await this.placed.place(
      await realpath(worktree),
      firstOfEachPath(files).map(({ path, content }) => ({
        path,
        content: () => Promise.resolve(content),
      })),
    );
    return { putBack, alreadyThere };
  }

  private targetOf(taskId: string): string {
    if (!keptTaskIdSchema.safeParse(taskId).success) {
      throw new Error(`${JSON.stringify(taskId)} is not a task id`);
    }
    return join(this.root, taskId);
  }

  private async ready(taskId: string): Promise<string> {
    const target = this.targetOf(taskId);
    await mkdir(this.root, { recursive: true });
    await this.recover(taskId);
    const left = await this.leftOf(taskId);
    for (const name of [...left.tmp, ...left.old]) {
      await rm(join(this.root, name), { recursive: true, force: true });
    }
    return target;
  }

  private async leftOf(
    taskId: string,
  ): Promise<{ tmp: string[]; old: string[] }> {
    const names = await readdir(this.root).catch((error: unknown) => {
      if (codeOf(error) === "ENOENT") {
        return [];
      }
      throw error;
    });
    return leftCopiesOf(taskId, names);
  }

  private async recover(taskId: string): Promise<void> {
    const target = this.targetOf(taskId);
    const copy = await this.copyOf(taskId);
    if (copy !== null && copy !== target) {
      await rename(copy, target);
    }
  }

  private async copyOf(taskId: string): Promise<string | null> {
    const target = this.targetOf(taskId);
    if ((await entryAt(target)) !== null) {
      return target;
    }
    const { old } = await this.leftOf(taskId);
    const [aside] = old;
    return old.length === 1 && aside !== undefined
      ? join(this.root, aside)
      : null;
  }

  private async replace({
    staged,
    target,
    taskId,
  }: {
    staged: string;
    target: string;
    taskId: string;
  }): Promise<void> {
    try {
      await rename(staged, target);
      return;
    } catch (error) {
      if (!REPLACED_CODES.has(codeOf(error))) {
        throw error;
      }
    }
    const aside = join(this.root, `${taskId}.${randomUUID()}${ASIDE_SUFFIX}`);
    await rename(target, aside);
    await rename(staged, target);
    await rm(aside, { recursive: true, force: true });
  }

  private async manifestOf(target: string): Promise<string[] | null> {
    let text: string;
    try {
      text = await readFile(join(target, KEPT_MANIFEST), "utf8");
    } catch (error) {
      if (codeOf(error) === "ENOENT") {
        return null;
      }
      throw error;
    }
    const paths = keptPathsOf(text);
    for (const path of paths ?? []) {
      if (!(await this.isKeptFile(join(target, KEPT_FILES, path)))) {
        return null;
      }
    }
    return paths;
  }

  private async isKeptFile(path: string): Promise<boolean> {
    try {
      return (await lstat(path)).isFile();
    } catch (error) {
      if (ABSENT_CODES.has(codeOf(error))) {
        return false;
      }
      throw error;
    }
  }

  private async collect(
    worktree: string,
    paths: readonly string[],
  ): Promise<Collected> {
    const collected: Collected = { kept: new Map(), skipped: [] };
    const root = await realpath(worktree).then(
      (real) => ({ real, reason: null }),
      (error: unknown) => ({ real: null, reason: readFailureOf(error) }),
    );
    for (const path of paths) {
      const parsed = keptPathSchema.safeParse(path);
      if (!parsed.success) {
        collected.skipped.push({ path, reason: "outside" });
      } else if (root.real === null) {
        collected.skipped.push({ path, reason: root.reason });
      } else {
        await this.collectAt({ root: root.real, path: parsed.data, collected });
      }
    }
    return collected;
  }

  private async collectAt({
    root,
    path,
    collected,
  }: {
    root: string;
    path: string;
    collected: Collected;
  }): Promise<void> {
    const full = join(root, path);
    const entry = await entryAt(full);
    if (entry === null) {
      collected.skipped.push({ path, reason: "missing" });
      return;
    }
    const parent = await realpath(dirname(full)).catch(() => null);
    if (parent === null || !isInside(root, parent)) {
      collected.skipped.push({ path, reason: "outside" });
      return;
    }
    if (entry === "folder") {
      await this.collectFolder({ root, path, collected });
      return;
    }
    const read =
      entry === "file"
        ? await this.readRegular({ root, path: full })
        : "outside";
    if (read instanceof Uint8Array) {
      collected.kept.set(path, read);
    } else {
      collected.skipped.push({ path, reason: read });
    }
  }

  private async collectFolder({
    root,
    path,
    collected,
  }: {
    root: string;
    path: string;
    collected: Collected;
  }): Promise<void> {
    const found = await readdir(join(root, path)).catch(() => null);
    if (found === null) {
      collected.skipped.push({ path, reason: "unreadable" });
      return;
    }
    const names = found.filter((name) => !isStagedDocument(name));
    if (names.length === 0) {
      collected.skipped.push({ path, reason: "missing" });
      return;
    }
    for (const name of names.toSorted()) {
      await this.collectAt({ root, path: `${path}/${name}`, collected });
    }
  }

  private async readRegular({
    root,
    path,
  }: {
    root: string;
    path: string;
  }): Promise<Uint8Array | SkippedReason> {
    try {
      const handle = await open(
        path,
        constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK,
      );
      try {
        const [opened, checked, real] = await Promise.all([
          handle.stat(),
          lstat(path),
          realpath(path),
        ]);
        const same = opened.dev === checked.dev && opened.ino === checked.ino;
        return opened.isFile() && same && isInside(root, real)
          ? await handle.readFile()
          : "outside";
      } finally {
        await handle.close();
      }
    } catch (error) {
      return readFailureOf(error);
    }
  }
}
