import { open, readdir } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";

import {
  FLOW_FILE_MAX_BYTES,
  type FlowDiskPort,
  type FlowText,
} from "@repo/core/modules/flow/adapters/flow-disk/flow-disk.port";
import { flowFileOf } from "@repo/core/modules/flow/adapters/flow-disk/flow-disk.schema";
import { FlowFileNameVO } from "@repo/core/modules/flow/domain/flow-file-name/flow-file-name.vo";
import type { FlowFile } from "@repo/core/modules/flow/domain/flow/flow.types";
import type { LoggerPort } from "@repo/core/modules/logging/adapters/logger/logger.port";

const NOT_THERE = new Set(["ENOENT", "ENOTDIR"]);

function codeOf(error: unknown): string | null {
  const code: unknown =
    error instanceof Error ? Reflect.get(error, "code") : null;
  return typeof code === "string" ? code : null;
}

interface Named {
  name: string;
  file: string;
}

function namedOf(entry: string): Named | null {
  const name = new FlowFileNameVO({ file: entry }).flowName();
  return name === null ? null : { name, file: entry };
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
    const named = await this.namedIn(flowsFolder);
    const read = await Promise.all(
      named.map((entry) => this.fileOf(join(flowsFolder, entry.file), entry)),
    );
    return read.filter((file) => file !== null);
  }

  public parsed({ file, text }: FlowText): FlowFile | null {
    const named = namedOf(file);
    return named === null ? null : flowFileOf(named, text);
  }

  private async namedIn(flowsFolder: string): Promise<Named[]> {
    try {
      const entries = await readdir(flowsFolder);
      return entries.map(namedOf).filter((entry) => entry !== null);
    } catch (error) {
      if (!isNotThere(error)) {
        this.warn("flows folder unreadable", { path: flowsFolder, error });
      }
      return [];
    }
  }

  private async fileOf(path: string, named: Named): Promise<FlowFile | null> {
    try {
      return flowFileOf(named, await readStart(path));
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
