import {
  link,
  mkdir,
  open,
  readdir,
  readFile,
  unlink,
  writeFile,
} from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";

import { ArgumentInvalidException } from "@repo/core/libs/exceptions/exception";
import {
  FLOW_FILE_MAX_BYTES,
  type FlowDiskPort,
  NEW_FLOW_NAME,
  NEW_FLOW_TEXT,
} from "@repo/core/modules/flow/adapters/flow-disk/flow-disk.port";
import {
  editedText,
  flowFileOf,
} from "@repo/core/modules/flow/adapters/flow-disk/flow-disk.schema";
import { FLOW_FILE_EXTENSION } from "@repo/core/modules/flow/domain/flow/flow.catalog";
import { FlowNameTakenException } from "@repo/core/modules/flow/domain/flow/flow.exceptions";
import type {
  FlowDocumentEdit,
  FlowFile,
  FlowFileRef,
} from "@repo/core/modules/flow/domain/flow/flow.types";
import type { LoggerPort } from "@repo/core/modules/logging/adapters/logger/logger.port";

const NOT_THERE = new Set(["ENOENT", "ENOTDIR"]);

function codeOf(error: unknown): string | null {
  const code: unknown =
    error instanceof Error ? Reflect.get(error, "code") : null;
  return typeof code === "string" ? code : null;
}

function pathOf({ folder, name }: FlowFileRef): string {
  return join(folder, `${name}${FLOW_FILE_EXTENSION}`);
}

function isNotThere(error: unknown): boolean {
  const code = codeOf(error);
  return code !== null && NOT_THERE.has(code);
}

async function readStart(path: string): Promise<string> {
  const handle = await open(path, "r");
  try {
    const buffer = Buffer.alloc(FLOW_FILE_MAX_BYTES);
    const { bytesRead } = await handle.read(buffer, 0, FLOW_FILE_MAX_BYTES, 0);
    return buffer.subarray(0, bytesRead).toString("utf8");
  } finally {
    await handle.close();
  }
}

export class FsFlowDiskAdapter implements FlowDiskPort {
  public constructor(private readonly logger: Pick<LoggerPort, "warn">) {}

  public home(): string {
    return homedir();
  }

  public async files(flowsFolder: string): Promise<FlowFile[]> {
    const names = await this.namesIn(flowsFolder);
    const read = await Promise.all(
      names.map((name) =>
        this.fileOf(pathOf({ folder: flowsFolder, name }), name),
      ),
    );
    return read.filter((file) => file !== null);
  }

  public async write(file: FlowFileRef, edit: FlowDocumentEdit): Promise<void> {
    const path = pathOf(file);
    const text = await readFile(path, "utf8");
    if (Buffer.byteLength(text) > FLOW_FILE_MAX_BYTES) {
      throw new ArgumentInvalidException("the flow file is too large to edit", {
        metadata: { path },
      });
    }
    await writeFile(path, editedText(text, edit));
  }

  public async rename(file: FlowFileRef, name: string): Promise<void> {
    const to = pathOf({ folder: file.folder, name });
    try {
      await link(pathOf(file), to);
    } catch (error) {
      if (codeOf(error) === "EEXIST") {
        throw new FlowNameTakenException("another flow has this name", {
          metadata: { path: to },
        });
      }
      throw error;
    }
    await unlink(pathOf(file));
  }

  public async create(flowsFolder: string): Promise<string> {
    await mkdir(flowsFolder, { recursive: true });
    for (let rank = 1; ; rank += 1) {
      const name = rank === 1 ? NEW_FLOW_NAME : `${NEW_FLOW_NAME}-${rank}`;
      try {
        await writeFile(pathOf({ folder: flowsFolder, name }), NEW_FLOW_TEXT, {
          flag: "wx",
        });
        return name;
      } catch (error) {
        if (codeOf(error) !== "EEXIST") {
          throw error;
        }
      }
    }
  }

  private async namesIn(flowsFolder: string): Promise<string[]> {
    try {
      const entries = await readdir(flowsFolder);
      return entries
        .filter((entry) => entry.endsWith(FLOW_FILE_EXTENSION))
        .map((entry) => entry.slice(0, -FLOW_FILE_EXTENSION.length))
        .filter((name) => name !== "");
    } catch (error) {
      if (!isNotThere(error)) {
        this.warn("flows folder unreadable", { path: flowsFolder, error });
      }
      return [];
    }
  }

  private async fileOf(path: string, name: string): Promise<FlowFile | null> {
    try {
      return flowFileOf(name, await readStart(path));
    } catch (error) {
      if (!isNotThere(error)) {
        this.warn("flow file unreadable", { path, error });
      }
      return null;
    }
  }

  private warn(
    message: string,
    { path, error }: { path: string; error: unknown },
  ): void {
    this.logger.warn(message, { path, code: codeOf(error) });
  }
}
