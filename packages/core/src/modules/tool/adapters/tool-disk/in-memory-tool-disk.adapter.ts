import { createHash } from "node:crypto";
import { dirname, join } from "node:path";

import { SCRIPT_MAX_BYTES } from "@repo/core/libs/fs/script-file";
import { hasShebang } from "@repo/core/libs/text/shebang";
import {
  CLOSED_FOLDER_VERSION,
  type NewToolFile,
  type ToolCreation,
  type ToolDiskPort,
  type ToolFileAsk,
  type ToolFileEntry,
  type ToolFileInput,
  type ToolFilesInput,
  type ToolFolderInput,
  type ToolRemoval,
} from "@repo/core/modules/tool/adapters/tool-disk/tool-disk.port";
import type { ToolFileContent } from "@repo/core/modules/tool/domain/tool/tool.types";

export const IN_MEMORY_TOOLS_HOME = "/fake/home";

const FIRST_WRITTEN_AT = new Date("2026-01-01T00:00:00Z");

interface MemoryFile {
  content: string;
  version: number;
  modifiedAt: Date;
  isOutside: boolean;
}

export class InMemoryToolDiskAdapter implements ToolDiskPort {
  public readonly reads: string[] = [];
  public readonly unreadable = new Set<string>();
  public readonly linkedFolders = new Set<string>();
  public readonly outsideFolders = new Set<string>();
  public isReadOnly = false;
  private readonly files = new Map<string, MemoryFile>();
  private versions = 0;

  public put(path: string, content: string): void {
    this.write(path, {
      content,
      modifiedAt: FIRST_WRITTEN_AT,
      isOutside: false,
    });
  }

  public linkOutside(path: string): void {
    this.write(path, {
      content: "",
      modifiedAt: new Date(0),
      isOutside: true,
    });
  }

  public delete(path: string): void {
    this.files.delete(path);
  }

  public home(): string {
    return IN_MEMORY_TOOLS_HOME;
  }

  public scan({
    folder,
    keep,
    isClosed,
  }: ToolFolderInput): Promise<ToolFileEntry[]> {
    const start = `${folder}/`;
    const closed = new Set<string>();
    const files = [...this.files]
      .filter(([path]) => path.startsWith(start))
      .map(([path, file]) => ({
        path: path.slice(start.length),
        real: path.slice(start.length),
        version: String(file.version),
        modifiedAt: file.modifiedAt,
        isOutside: file.isOutside,
      }))
      .filter(({ path }) => {
        const above = this.closedAbove(path, isClosed);
        if (above !== null) {
          closed.add(above);
        }
        return above === null && !isClosed(path) && keep(path);
      });
    return Promise.resolve([
      ...files,
      ...[...closed].filter(keep).map((path) => ({
        path,
        real: path,
        version: CLOSED_FOLDER_VERSION,
        modifiedAt: new Date(0),
        isOutside: false,
      })),
    ]);
  }

  public read({
    folder,
    files,
  }: ToolFilesInput): Promise<Map<string, ToolFileContent>> {
    return Promise.resolve(
      new Map(
        files.flatMap((file) => {
          const read = this.contentOf(folder, file);
          return read === null ? [] : [[file.path, read]];
        }),
      ),
    );
  }

  public create({ folder, path, content }: NewToolFile): Promise<ToolCreation> {
    const at = join(folder, path);
    if ([...this.outsideFolders].some((link) => at.startsWith(`${link}/`))) {
      return Promise.resolve("outside");
    }
    if (this.files.has(at)) {
      return Promise.resolve("taken");
    }
    if (this.isReadOnly) {
      return Promise.resolve("failed");
    }
    this.put(at, content);
    return Promise.resolve("created");
  }

  public remove({ folder, path }: ToolFileInput): Promise<ToolRemoval> {
    const file = join(folder, path);
    if (this.linkedFolders.has(dirname(file))) {
      return Promise.resolve("linked");
    }
    return Promise.resolve(
      !this.isReadOnly && this.files.delete(file) ? "removed" : "failed",
    );
  }

  private closedAbove(
    path: string,
    isClosed: ToolFolderInput["isClosed"],
  ): string | null {
    const segments = path.split("/");
    const folders = segments
      .slice(0, -1)
      .map((_, index) => segments.slice(0, index + 1).join("/"));
    return folders.find(isClosed) ?? null;
  }

  private write(path: string, file: Omit<MemoryFile, "version">): void {
    this.versions += 1;
    this.files.set(path, { ...file, version: this.versions });
  }

  private contentOf(
    folder: string,
    { path, as }: ToolFileAsk,
  ): ToolFileContent | null {
    this.reads.push(path);
    const file = this.files.get(join(folder, path)) ?? null;
    if (file === null || this.unreadable.has(join(folder, path))) {
      return { kind: "hidden", why: "unreadable", sha256: null };
    }
    const { content } = file;
    if (as === "maybe-script" && !hasShebang(content)) {
      return null;
    }
    const isTooBig = Buffer.byteLength(content) > SCRIPT_MAX_BYTES;
    if (!isTooBig && !content.includes("\0")) {
      return { kind: "text", content };
    }
    return {
      kind: "hidden",
      why: isTooBig ? "too-big" : "not-text",
      sha256: createHash("sha256").update(content).digest("hex"),
    };
  }
}
