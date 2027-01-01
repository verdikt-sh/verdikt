import { createHash } from "node:crypto";
import { join } from "node:path";

import type { SetAsideOutcome } from "@repo/core/libs/fs/leave-once-confirmed";
import type { InMemoryDisk } from "@repo/core/modules/worktree/adapters/worktree-disk/in-memory-kept-documents.client";
import {
  KEPT_FILES,
  KEPT_MANIFEST,
  type KeptManifest,
  keptContentsOf,
  keptPathSchema,
  keptPathsOf,
  keptTaskIdSchema,
} from "@repo/core/modules/worktree/adapters/worktree-disk/kept-documents.schema";
import type {
  HeldDocuments,
  KeepFilesInput,
  KeptContents,
  LeavingDocuments,
  LeavingDocumentsPort,
} from "@repo/core/modules/worktree/adapters/worktree-disk/worktree-disk.port";

export class InMemoryLeavingDocumentsClient implements LeavingDocumentsPort {
  private readonly aside: string;

  public constructor(
    private readonly root: string,
    private readonly disk: InMemoryDisk,
  ) {
    this.aside = `${root}-leaving`;
  }

  public async held(): Promise<HeldDocuments[]> {
    return [...this.namesIn(this.root)]
      .filter((name) => keptTaskIdSchema.safeParse(name).success)
      .map((taskId) => ({ taskId, bytes: this.bytesOf(taskId) }));
  }

  public async contentsOf(taskId: string): Promise<KeptContents | null> {
    const hasOthers = [...this.disk.files.keys()].some((path) =>
      path.startsWith(`${this.placeOf(taskId)}.`),
    );
    return hasOthers ? null : this.contentsIn(this.placeOf(taskId));
  }

  public async setAside(
    taskId: string,
    { leavingId, contents }: LeavingDocuments,
  ): Promise<SetAsideOutcome> {
    const held = await this.contentsOf(taskId);
    const folder = this.folderOf(leavingId);
    if (held?.contents !== contents || this.disk.hasFolder(folder)) {
      return "changed";
    }
    this.move(this.placeOf(taskId), join(folder, taskId));
    return "set-aside";
  }

  public async putBack(leavingId: string): Promise<void> {
    const folder = this.folderOf(leavingId);
    for (const taskId of this.namesIn(folder)) {
      if (!this.disk.hasFolder(this.placeOf(taskId))) {
        this.move(join(folder, taskId), this.placeOf(taskId));
      }
    }
  }

  public async drop(leavingId: string): Promise<void> {
    this.disk.drop(this.folderOf(leavingId));
  }

  public async keepFiles({ taskId, files }: KeepFilesInput): Promise<boolean> {
    const target = this.placeOf(taskId);
    const isPlaced = files.every(
      ({ path }) => keptPathSchema.safeParse(path).data === path,
    );
    if (!isPlaced || this.disk.hasFolder(target)) {
      return false;
    }
    for (const { path, content } of files) {
      this.disk.write({
        path: join(target, KEPT_FILES, path),
        content: new TextDecoder().decode(content),
      });
    }
    const manifest: KeptManifest = {
      version: 1,
      paths: files.map(({ path }) => path).toSorted(),
    };
    this.disk.write({
      path: join(target, KEPT_MANIFEST),
      content: JSON.stringify(manifest),
    });
    return true;
  }

  private bytesOf(taskId: string): number {
    const files = `${join(this.placeOf(taskId), KEPT_FILES)}/`;
    return [...this.disk.files]
      .filter(([path]) => path.startsWith(files))
      .reduce((sum, [, content]) => sum + Buffer.byteLength(content), 0);
  }

  private placeOf(taskId: string): string {
    return join(this.root, keptTaskIdSchema.parse(taskId));
  }

  private folderOf(leavingId: string): string {
    return join(this.aside, keptTaskIdSchema.parse(leavingId));
  }

  private namesIn(folder: string): Set<string> {
    return new Set(
      [...this.disk.files.keys()]
        .filter((path) => path.startsWith(`${folder}/`))
        .map((path) => path.slice(folder.length + 1).split("/")[0] ?? ""),
    );
  }

  private move(from: string, to: string): void {
    const { files } = this.disk;
    for (const path of [...files.keys()].filter((one) =>
      one.startsWith(`${from}/`),
    )) {
      files.set(to + path.slice(from.length), files.get(path) ?? "");
      files.delete(path);
    }
  }

  private contentsIn(folder: string): KeptContents | null {
    const { files } = this.disk;
    const paths = keptPathsOf(files.get(join(folder, KEPT_MANIFEST)) ?? "");
    const root = `${join(folder, KEPT_FILES)}/`;
    const held = [...files].filter(([path]) => path.startsWith(root));
    if (
      paths === null ||
      held.length !== paths.length ||
      !paths.every((path) => files.has(`${root}${path}`))
    ) {
      return null;
    }
    return keptContentsOf(
      held.map(([path, content]) => {
        const bytes = new TextEncoder().encode(content);
        return {
          path: path.slice(root.length),
          bytes: bytes.byteLength,
          hash: createHash("sha256").update(bytes).digest("hex"),
        };
      }),
    );
  }
}
