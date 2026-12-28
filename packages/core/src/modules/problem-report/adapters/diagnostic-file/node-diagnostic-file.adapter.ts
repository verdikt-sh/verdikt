import { open, readFile } from "node:fs/promises";
import { join } from "node:path";

import { isMissing } from "@repo/core/libs/fs/fs-errors";
import { AGENT_DESCRIPTIONS } from "@repo/core/modules/agent-provider/agent-provider.service";
import type {
  DiagnosticFilePort,
  DiagnosticLog,
} from "@repo/core/modules/problem-report/adapters/diagnostic-file/diagnostic-file.port";
import { z } from "zod";

const MAX_BYTES = 256 * 1024;
const PROJECT_SETTINGS = AGENT_DESCRIPTIONS.flatMap(
  ({ projectSettings }) => projectSettings,
);

const settingsSchema = z.object({
  env: z.record(z.string(), z.unknown()).default({}),
});

export interface NodeDiagnosticFileOptions {
  logsDir: string | null;
  maxBytes?: number;
}

interface Tail {
  text: string;
  cut: boolean;
  bytes: number;
}

const NOTHING: Tail = { text: "", cut: false, bytes: 0 };

export class NodeDiagnosticFileAdapter implements DiagnosticFilePort {
  private readonly logsDir: string | null;
  private readonly maxBytes: number;

  public constructor({
    logsDir,
    maxBytes = MAX_BYTES,
  }: NodeDiagnosticFileOptions) {
    this.logsDir = logsDir;
    this.maxBytes = maxBytes;
  }

  public async tail(log: DiagnosticLog): Promise<readonly string[]> {
    if (this.logsDir === null) {
      return [];
    }
    const current = await tailOf(
      join(this.logsDir, `${log}.log`),
      this.maxBytes,
    );
    const previous = await tailOf(
      join(this.logsDir, `${log}.1.log`),
      this.maxBytes - current.bytes,
    );
    return [...linesOf(previous), ...linesOf(current)];
  }

  public async projectEnvironmentNames(
    worktreePath: string,
  ): Promise<readonly string[]> {
    const names = await Promise.all(
      PROJECT_SETTINGS.map((file) =>
        environmentNamesOf(join(worktreePath, file)),
      ),
    );
    return [...new Set(names.flat())];
  }
}

async function tailOf(path: string, room: number): Promise<Tail> {
  if (room <= 0) {
    return NOTHING;
  }
  try {
    await using file = await open(path, "r");
    const { size } = await file.stat();
    const start = Math.max(0, size - room);
    const buffer = Buffer.alloc(size - start);
    const { bytesRead } = await file.read(buffer, 0, buffer.length, start);
    return {
      text: buffer.toString("utf8", 0, bytesRead),
      cut: start > 0,
      bytes: bytesRead,
    };
  } catch (error) {
    if (isMissing(error)) {
      return NOTHING;
    }
    throw error;
  }
}

function linesOf({ text, cut }: Tail): string[] {
  const lines = text.split("\n");
  return (cut ? lines.slice(1) : lines).filter((line) => line !== "");
}

async function environmentNamesOf(path: string): Promise<string[]> {
  try {
    const settings: unknown = JSON.parse(await readFile(path, "utf8"));
    return Object.keys(settingsSchema.parse(settings).env);
  } catch (error) {
    if (isMissing(error)) {
      return [];
    }
    throw error;
  }
}
