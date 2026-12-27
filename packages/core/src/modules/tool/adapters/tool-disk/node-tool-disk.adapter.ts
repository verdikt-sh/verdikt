import { type BigIntStats, constants, type Dirent } from "node:fs";
import {
  type FileHandle,
  mkdir,
  open,
  readdir,
  realpath,
  stat,
  unlink,
  writeFile,
} from "node:fs/promises";
import { homedir } from "node:os";
import { dirname, join, relative, sep } from "node:path";

import {
  FILE_READS_AT_ONCE,
  inBatches,
} from "@repo/core/libs/async/in-batches";
import { isNotThere, isTaken } from "@repo/core/libs/fs/fs-errors";
import {
  fileDigestAt,
  SCRIPT_MAX_BYTES,
  strictUtf8,
} from "@repo/core/libs/fs/script-file";
import { hasShebang } from "@repo/core/libs/text/shebang";
import type { LoggerPort } from "@repo/core/modules/logging/adapters/logger/logger.port";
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

const SHEBANG_BYTES = 2;
const NO_TIME = new Date(0);

type ReadBytes = Uint8Array | "too-big" | "no-shebang";

interface Visit {
  root: string;
  below: string;
  real: string;
  above: readonly string[];
  keep: (path: string) => boolean;
  isClosed: (path: string) => boolean;
}

function below(root: string, path: string): string {
  return relative(root, path).split(sep).join("/");
}

function isWithin(root: string, path: string): boolean {
  return path === root || path.startsWith(`${root}${sep}`);
}

async function startsAsScript(handle: FileHandle): Promise<boolean> {
  const start = Buffer.alloc(SHEBANG_BYTES);
  await handle.read(start, 0, SHEBANG_BYTES, 0);
  return hasShebang(start.toString("latin1"));
}

export class NodeToolDiskAdapter implements ToolDiskPort {
  public constructor(private readonly logger: Pick<LoggerPort, "warn">) {}

  public home(): string {
    return homedir();
  }

  public async scan({
    folder,
    ...asked
  }: ToolFolderInput): Promise<ToolFileEntry[]> {
    const root = await this.realOf(folder);
    return root === null
      ? []
      : this.visited({ root, below: "", real: root, above: [], ...asked });
  }

  public async read({
    folder,
    files,
  }: ToolFilesInput): Promise<Map<string, ToolFileContent>> {
    const read = await inBatches(files, {
      size: FILE_READS_AT_ONCE,
      map: async (file) => ({
        path: file.path,
        content: await this.contentOf(folder, file),
      }),
    });
    return new Map(
      read.flatMap(({ path, content }) =>
        content === null ? [] : [[path, content]],
      ),
    );
  }

  public async create({
    folder,
    path,
    content,
  }: NewToolFile): Promise<ToolCreation> {
    const file = join(folder, path);
    try {
      await mkdir(folder, { recursive: true });
      const root = await realpath(folder);
      if (!isWithin(root, await this.nearestFolderOf(dirname(file)))) {
        return "outside";
      }
      await mkdir(dirname(file), { recursive: true });
      return await this.written(file, content);
    } catch (error) {
      this.logger.warn("a tool could not be created", { path, err: error });
      return "failed";
    }
  }

  public async remove({ folder, path }: ToolFileInput): Promise<ToolRemoval> {
    const file = join(folder, path);
    try {
      const [root, parent] = await Promise.all([
        realpath(folder),
        realpath(dirname(file)),
      ]);
      if (parent !== dirname(join(root, path))) {
        return "linked";
      }
      await unlink(file);
      return "removed";
    } catch (error) {
      this.logger.warn("a tool could not be deleted", { path, err: error });
      return "failed";
    }
  }

  private async nearestFolderOf(path: string): Promise<string> {
    return (
      (await this.realOf(path)) ?? (await this.nearestFolderOf(dirname(path)))
    );
  }

  private async written(file: string, content: string): Promise<ToolCreation> {
    try {
      await writeFile(file, content, { flag: "wx", mode: 0o755 });
      return "created";
    } catch (error) {
      if (isTaken(error)) {
        return "taken";
      }
      throw error;
    }
  }

  private async visited(visit: Visit): Promise<ToolFileEntry[]> {
    const entries = await this.entriesOf(visit.real);
    const found = await inBatches(entries, {
      size: FILE_READS_AT_ONCE,
      map: (entry) => this.foundAt(visit, entry),
    });
    return found.flat();
  }

  private async foundAt(visit: Visit, entry: Dirent): Promise<ToolFileEntry[]> {
    const path =
      visit.below === "" ? entry.name : `${visit.below}/${entry.name}`;
    if (!visit.keep(path)) {
      return [];
    }
    const at = join(visit.real, entry.name);
    if (visit.isClosed(path)) {
      return this.closedAt(at, { path, real: below(visit.root, at) });
    }
    const real = entry.isSymbolicLink() ? await this.realOf(at) : at;
    if (real === null) {
      return [];
    }
    if (!isWithin(visit.root, real)) {
      return [
        {
          path,
          real: path,
          version: `outside ${real}`,
          modifiedAt: NO_TIME,
          isOutside: true,
        },
      ];
    }
    const info = await this.statOf(real);
    if (info?.isDirectory() === true) {
      const above = [...visit.above, visit.real];
      return above.includes(real)
        ? []
        : this.visited({ ...visit, below: path, real, above });
    }
    return info?.isFile() === true
      ? [
          {
            path,
            real: below(visit.root, real),
            version: [
              info.dev,
              info.ino,
              info.size,
              info.mtimeNs,
              info.ctimeNs,
            ].join(":"),
            modifiedAt: info.mtime,
            isOutside: false,
          },
        ]
      : [];
  }

  private async closedAt(
    at: string,
    { path, real }: Pick<ToolFileEntry, "path" | "real">,
  ): Promise<ToolFileEntry[]> {
    const info = await this.statOf(at);
    return info?.isDirectory() === true
      ? [
          {
            path,
            real,
            version: CLOSED_FOLDER_VERSION,
            modifiedAt: NO_TIME,
            isOutside: false,
          },
        ]
      : [];
  }

  private async contentOf(
    folder: string,
    { path, as }: ToolFileAsk,
  ): Promise<ToolFileContent | null> {
    try {
      const bytes = await this.bytesAt(join(folder, path), as);
      if (bytes === "no-shebang") {
        return null;
      }
      if (bytes === "too-big") {
        return await this.hidden({ folder, path }, "too-big");
      }
      const content = strictUtf8(bytes);
      return content === null || content.includes("\0")
        ? await this.hidden({ folder, path }, "not-text")
        : { kind: "text", content };
    } catch (error) {
      if (!isNotThere(error)) {
        this.logger.warn("a file of a tools folder could not be read", {
          path,
          err: error,
        });
      }
      return { kind: "hidden", why: "unreadable", sha256: null };
    }
  }

  private async bytesAt(
    path: string,
    as: ToolFileAsk["as"],
  ): Promise<ReadBytes> {
    const handle = await open(path, constants.O_RDONLY | constants.O_NONBLOCK);
    try {
      if (as === "maybe-script" && !(await startsAsScript(handle))) {
        return "no-shebang";
      }
      if ((await handle.stat()).size > SCRIPT_MAX_BYTES) {
        return "too-big";
      }
      const bytes = await handle.readFile();
      return bytes.length > SCRIPT_MAX_BYTES
        ? "too-big"
        : new Uint8Array(bytes);
    } finally {
      await handle.close();
    }
  }

  private async hidden(
    { folder, path }: ToolFileInput,
    why: "not-text" | "too-big",
  ): Promise<ToolFileContent> {
    const read = await fileDigestAt({ root: folder, path });
    return {
      kind: "hidden",
      why,
      sha256: read.kind === "digest" ? read.sha256 : null,
    };
  }

  private async entriesOf(folder: string): Promise<Dirent[]> {
    try {
      return await readdir(folder, { withFileTypes: true });
    } catch (error) {
      if (!isNotThere(error)) {
        this.logger.warn("a tools folder could not be read", {
          path: folder,
          err: error,
        });
      }
      return [];
    }
  }

  private async realOf(path: string): Promise<string | null> {
    try {
      return await realpath(path);
    } catch {
      return null;
    }
  }

  private async statOf(path: string): Promise<BigIntStats | null> {
    try {
      return await stat(path, { bigint: true });
    } catch {
      return null;
    }
  }
}
