import { mkdir, open, readdir, unlink, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { dirname, join } from "node:path";

import { isNotThere } from "@repo/core/libs/fs/fs-errors";
import {
  readScriptFile,
  fileDigestAt,
  isReplaceableFileAt,
  scriptPresenceAt,
} from "@repo/core/libs/fs/script-file";
import {
  ABSENT_DIGEST,
  FLOW_FILE_MAX_BYTES,
  type FlowDiskPort,
  type FlowText,
  type NewFileInput,
  type ScriptAtInput,
  type ScriptBytes,
  type ScriptFound,
} from "@repo/core/modules/flow/adapters/flow-disk/flow-disk.port";
import {
  flowFileOf,
  stepTextsOf,
} from "@repo/core/modules/flow/adapters/flow-disk/flow-disk.schema";
import { FlowFileNameVO } from "@repo/core/modules/flow/domain/flow-file-name/flow-file-name.vo";
import type { FlowFile } from "@repo/core/modules/flow/domain/flow/flow.types";
import type { LoggerPort } from "@repo/core/modules/logging/adapters/logger/logger.port";

const SHEBANG = "#!";
const FILE_MODE = 0o666;
const PROGRAM_MODE = 0o777;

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

function readableKindOf<K extends string>(kind: K | "unreadable"): K | "other" {
  return kind === "unreadable" ? "other" : kind;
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

  public stepTexts({ text }: FlowText): string[] {
    return stepTextsOf(text);
  }

  public async scriptAt({ place, path }: ScriptAtInput): Promise<ScriptFound> {
    return {
      kind: readableKindOf(await scriptPresenceAt({ root: place, path })),
    };
  }

  public readScript({ place, path }: ScriptAtInput): Promise<ScriptBytes> {
    return readScriptFile({ root: place, path });
  }

  public async digestOf({
    place,
    path,
  }: ScriptAtInput): Promise<string | null> {
    const read = await fileDigestAt({ root: place, path });
    if (read.kind === "digest") {
      return read.target === null
        ? read.sha256
        : `${read.sha256} ${read.target}`;
    }
    return read.kind === "missing" ? ABSENT_DIGEST : null;
  }

  public canReplace({ place, path }: ScriptAtInput): Promise<boolean> {
    return isReplaceableFileAt({ root: place, path });
  }

  public async removeFile({ place, path }: ScriptAtInput): Promise<boolean> {
    if ((await scriptPresenceAt({ root: place, path })) !== "file") {
      return false;
    }
    try {
      await unlink(join(place, path));
      return true;
    } catch (error) {
      this.warn("a flow file could not be removed", { path, error });
      return false;
    }
  }

  public async makeFolder(path: string): Promise<boolean> {
    try {
      await mkdir(path, { recursive: true });
      return true;
    } catch (error) {
      this.warn("the folder of the flows could not be created", {
        path,
        error,
      });
      return false;
    }
  }

  public async createFile({
    place,
    path,
    text = "",
  }: NewFileInput): Promise<boolean> {
    const at = join(place, path);
    try {
      await mkdir(dirname(at), { recursive: true });
      await writeFile(at, text, {
        flag: "wx",
        mode: text.startsWith(SHEBANG) ? PROGRAM_MODE : FILE_MODE,
      });
      return true;
    } catch (error) {
      if (codeOf(error) !== "EEXIST") {
        this.warn("a flow file could not be created", { path, error });
      }
      return false;
    }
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
