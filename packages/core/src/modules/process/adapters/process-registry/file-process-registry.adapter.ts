import { mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";

import type {
  ProcessRegistryPort,
  ProcessRegistryRead,
  ProcessRegistryState,
} from "@repo/core/modules/process/adapters/process-registry/process-registry.port";
import { z } from "zod";

const REGISTRY_VERSION = 1;

const identitySchema = z.object({
  pid: z.number().int().positive(),
  startedAtSeconds: z.number().int(),
});

const ownerSchema = z.object({
  kind: z.enum([
    "session",
    "worktree",
    "terminal",
    "open-in",
    "claude-code",
    "agent",
    "server",
    "git",
    "worktree-files",
    "account-name",
    "problem-report",
    "load",
    "flow-step",
    "flow-suggest",
    "flow-refresh",
    "flow-notify",
    "flow-step-test",
    "tool-call",
    "mcp-server",
    "variant-clone",
    "stored-files",
    "lane-worktree",
    "claude-account",
    "agent-account",
  ]),
  id: z.string(),
});

const intentSchema = z.object({
  id: z.string().min(1),
  owner: ownerSchema,
  cwd: z.string(),
});

const registrySchema = z.object({
  version: z.literal(REGISTRY_VERSION),
  bootTimeSeconds: z.number().int(),
  processes: z.array(
    intentSchema.extend({
      tree: z.object({
        root: identitySchema,
        members: z.array(identitySchema),
      }),
    }),
  ),
  intents: z.array(intentSchema).default([]),
  suspects: z.array(
    identitySchema.extend({
      command: z.string().nullable(),
      cwd: z.string(),
    }),
  ),
});

export class FileProcessRegistryAdapter implements ProcessRegistryPort {
  public constructor(private readonly path: string) {}

  public read(): ProcessRegistryRead {
    let text: string;
    try {
      text = readFileSync(this.path, "utf8");
    } catch (error) {
      if (isMissingFile(error)) {
        return { state: null, problem: null };
      }
      this.setAside();
      return { state: null, problem: describe(error) };
    }
    try {
      const parsed = registrySchema.safeParse(JSON.parse(text));
      if (!parsed.success) {
        this.setAside();
        return { state: null, problem: parsed.error.message };
      }
      const { version: _version, ...state } = parsed.data;
      return { state, problem: null };
    } catch (error) {
      this.setAside();
      return { state: null, problem: describe(error) };
    }
  }

  public write(state: ProcessRegistryState): void {
    mkdirSync(dirname(this.path), { recursive: true });
    const temporary = `${this.path}.${process.pid}.tmp`;
    writeFileSync(
      temporary,
      JSON.stringify({ version: REGISTRY_VERSION, ...state }),
    );
    renameSync(temporary, this.path);
  }

  private setAside(): void {
    try {
      renameSync(this.path, `${this.path}.unreadable`);
    } catch {
      return;
    }
  }
}

function isMissingFile(error: unknown): boolean {
  return error instanceof Error && Reflect.get(error, "code") === "ENOENT";
}

function describe(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
