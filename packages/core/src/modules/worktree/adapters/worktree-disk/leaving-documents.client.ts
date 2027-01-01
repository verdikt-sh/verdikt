import { createHash, randomUUID } from "node:crypto";
import {
  lstat,
  mkdir,
  open,
  readdir,
  readFile,
  rename,
  rm,
  rmdir,
} from "node:fs/promises";
import { dirname, join, relative } from "node:path";

import type { SetAsideOutcome } from "@repo/core/libs/fs/leave-once-confirmed";
import { syncFolders } from "@repo/core/libs/fs/sync-folder";
import {
  KEPT_FILES,
  KEPT_MANIFEST,
  type KeptManifest,
  keptContentsOf,
  keptPathSchema,
  keptPathsOf,
  keptTaskIdSchema,
  STAGED_SUFFIX,
} from "@repo/core/modules/worktree/adapters/worktree-disk/kept-documents.schema";
import {
  codeOf,
  entryAt,
} from "@repo/core/modules/worktree/adapters/worktree-disk/placed-documents.client";
import type {
  HeldDocuments,
  KeepFilesInput,
  KeptContents,
  LeavingDocuments,
  LeavingDocumentsPort,
} from "@repo/core/modules/worktree/adapters/worktree-disk/worktree-disk.port";

async function namesIn(folder: string): Promise<string[]> {
  return readdir(folder).catch((error: unknown) => {
    if (codeOf(error) === "ENOENT") {
      return [];
    }
    throw error;
  });
}

async function bytesIn(folder: string): Promise<number> {
  const entries = await readdir(join(folder, KEPT_FILES), {
    recursive: true,
    withFileTypes: true,
  }).catch(() => []);
  let bytes = 0;
  for (const entry of entries.filter((one) => one.isFile())) {
    const stats = await lstat(join(entry.parentPath, entry.name)).catch(
      () => null,
    );
    bytes += stats?.size ?? 0;
  }
  return bytes;
}

async function writeSynced(
  path: string,
  content: string | Uint8Array,
): Promise<void> {
  await mkdir(dirname(path), { recursive: true });
  const file = await open(path, "wx");
  try {
    await file.writeFile(content);
    await file.sync();
  } finally {
    await file.close();
  }
}

export class LeavingDocumentsClient implements LeavingDocumentsPort {
  private readonly aside: string;

  public constructor(private readonly root: string) {
    this.aside = `${root}-leaving`;
  }

  public async held(): Promise<HeldDocuments[]> {
    const held: HeldDocuments[] = [];
    for (const name of await namesIn(this.root)) {
      if (keptTaskIdSchema.safeParse(name).success) {
        held.push({
          taskId: name,
          bytes: await bytesIn(join(this.root, name)),
        });
      }
    }
    return held;
  }

  public async contentsOf(taskId: string): Promise<KeptContents | null> {
    const target = this.placeOf(taskId);
    const others = (await namesIn(this.root)).filter((name) =>
      name.startsWith(`${taskId}.`),
    );
    return others.length > 0 ? null : this.contentsIn(target);
  }

  public async setAside(
    taskId: string,
    { leavingId, contents }: LeavingDocuments,
  ): Promise<SetAsideOutcome> {
    const held = await this.contentsOf(taskId);
    const folder = this.folderOf(leavingId);
    if (held?.contents !== contents || (await entryAt(folder)) !== null) {
      return "changed";
    }
    const aside = join(folder, taskId);
    try {
      await mkdir(folder, { recursive: true });
      await rename(this.placeOf(taskId), aside);
      await syncFolders([folder, this.aside, this.root]);
    } catch (error) {
      await this.putBack(leavingId);
      return { stuck: error };
    }
    if ((await this.contentsIn(aside))?.contents !== contents) {
      await this.putBack(leavingId);
      return "changed";
    }
    return "set-aside";
  }

  public async putBack(leavingId: string): Promise<void> {
    const folder = this.folderOf(leavingId);
    for (const taskId of await namesIn(folder)) {
      const target = this.placeOf(taskId);
      if ((await entryAt(target)) !== null) {
        return;
      }
      await mkdir(this.root, { recursive: true });
      await rename(join(folder, taskId), target);
      await syncFolders([this.root]);
    }
    await rmdir(folder).catch(() => null);
  }

  public async drop(leavingId: string): Promise<void> {
    await rm(this.folderOf(leavingId), { recursive: true, force: true });
  }

  public async keepFiles({ taskId, files }: KeepFilesInput): Promise<boolean> {
    const target = this.placeOf(taskId);
    const isPlaced = files.every(
      ({ path }) => keptPathSchema.safeParse(path).data === path,
    );
    if (!isPlaced || (await entryAt(target)) !== null) {
      return false;
    }
    const staged = join(this.root, `${taskId}.${randomUUID()}${STAGED_SUFFIX}`);
    try {
      for (const { path, content } of files) {
        await writeSynced(join(staged, KEPT_FILES, path), content);
      }
      const manifest: KeptManifest = {
        version: 1,
        paths: files.map(({ path }) => path).toSorted(),
      };
      await writeSynced(join(staged, KEPT_MANIFEST), JSON.stringify(manifest));
      await syncFolders([
        staged,
        ...files.map(({ path }) => dirname(join(staged, KEPT_FILES, path))),
      ]);
      await rename(staged, target);
      await syncFolders([this.root]);
      return true;
    } finally {
      await rm(staged, { recursive: true, force: true });
    }
  }

  private placeOf(taskId: string): string {
    return join(this.root, keptTaskIdSchema.parse(taskId));
  }

  private folderOf(leavingId: string): string {
    return join(this.aside, keptTaskIdSchema.parse(leavingId));
  }

  private async contentsIn(folder: string): Promise<KeptContents | null> {
    const text = await readFile(join(folder, KEPT_MANIFEST), "utf8").catch(
      () => null,
    );
    const paths = text === null ? null : keptPathsOf(text);
    const root = join(folder, KEPT_FILES);
    const found = await readdir(root, {
      recursive: true,
      withFileTypes: true,
    }).catch(() => []);
    const entries = found.filter((entry) => !entry.isDirectory());
    const held = new Set(
      entries.flatMap((entry) =>
        entry.isFile()
          ? [relative(root, join(entry.parentPath, entry.name))]
          : [],
      ),
    );
    if (
      paths === null ||
      held.size !== entries.length ||
      held.size !== new Set(paths).size ||
      !paths.every((path) => held.has(path))
    ) {
      return null;
    }
    const files: KeptContents["files"] = [];
    for (const path of held) {
      const content = await readFile(join(root, path)).catch(() => null);
      if (content === null) {
        return null;
      }
      files.push({
        path,
        bytes: content.byteLength,
        hash: createHash("sha256").update(content).digest("hex"),
      });
    }
    return keptContentsOf(files);
  }
}
