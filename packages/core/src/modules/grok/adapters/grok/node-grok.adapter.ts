import {
  mkdir,
  readdir,
  readFile,
  realpath,
  rm,
  stat,
  writeFile,
} from "node:fs/promises";
import { dirname, join } from "node:path";

import { isMissing } from "@repo/core/libs/fs/fs-errors";
import { lineAnswer } from "@repo/core/libs/process/line-answer";
import {
  PRINT_ARGS,
  PRINT_ENV,
  TRUST_EVERY_FOLDER,
} from "@repo/core/modules/grok/adapters/grok/grok-print.constants";
import {
  answerIdIn,
  folderIn,
  foldersOf,
  type GrokFolder,
  listedModelsIn,
  listedSkillsIn,
  pluginFilesOf,
  printedTextIn,
} from "@repo/core/modules/grok/adapters/grok/grok.mapper";
import type {
  GrokConversationAsked,
  GrokConversationPlace,
  GrokFolderAsked,
  GrokHook,
  GrokListedModel,
  GrokPort,
  GrokPrintRequest,
  GrokServersFolder,
  GrokSkill,
} from "@repo/core/modules/grok/adapters/grok/grok.port";
import {
  aboutFilesOf,
  insideProjectOf,
} from "@repo/core/modules/grok/domain/grok-agent/grok-conversation.catalog";
import type { LoggerPort } from "@repo/core/modules/logging/adapters/logger/logger.port";
import type {
  Dialogue,
  ProcessOwner,
  ProcessService,
} from "@repo/core/modules/process/process.service";
import type { ShellEnvironmentService } from "@repo/core/modules/shell-environment/shell-environment.service";

export interface NodeGrokOptions {
  pluginFolder: string;
  printFolder: string;
  processes: Pick<ProcessService, "run" | "openDialogue" | "reap">;
  shell: Pick<ShellEnvironmentService, "agentEnvironment">;
  logger: Pick<LoggerPort, "warn">;
}

interface GrokRun {
  id: string;
  args: string[];
  cwd: string;
  timeoutMs: number;
  maxBytes: number;
  env: Readonly<Record<string, string>>;
}

const VERSION_TIMEOUT_MS = 5000;
const SIGN_IN_TIMEOUT_MS = 5000;
const MODELS_TIMEOUT_MS = 10_000;
const TRUST_TIMEOUT_MS = 3000;
const DELETE_TIMEOUT_MS = 30_000;
const INSPECT_OUTPUT_BYTES = 8 * 1024 * 1024;
const PRINT_OUTPUT_BYTES = 1024 * 1024;
const SKILLS_TIMEOUT_MS = 10_000;
const SHORT_OUTPUT_BYTES = 64 * 1024;
const MODELS_OUTPUT_BYTES = 8 * 1024 * 1024;

const SIGNED_IN = "Logged in";
const NOT_SIGNED_IN = "Not logged in";

const SERVERS_FILE = ".mcp.json";
const SERVERS_KEPT_MS = 30 * 24 * 60 * 60 * 1000;
const REPOSITORY_FOLDERS = [".git/objects", ".git/refs"];
const REPOSITORY_HEAD = "ref: refs/heads/main\n";

const QUESTION_ID = 1;

const INITIALIZE = {
  jsonrpc: "2.0",
  id: QUESTION_ID,
  method: "initialize",
  params: {
    protocolVersion: 1,
    clientCapabilities: {},
    clientInfo: { name: "verdikt", version: "1" },
  },
};

function ownerOf(id: string): ProcessOwner {
  return { kind: "agent", id: `grok-${id}` };
}

async function readIfThere(path: string): Promise<string | null> {
  try {
    return await readFile(path, "utf8");
  } catch (error) {
    if (isMissing(error)) {
      return null;
    }
    throw error;
  }
}

export class NodeGrokAdapter implements GrokPort {
  public constructor(private readonly options: NodeGrokOptions) {}

  public async stamp(executable: string): Promise<string | null> {
    try {
      const { dev, ino, size, mtimeMs } = await stat(executable);
      return [dev, ino, size, mtimeMs].join(":");
    } catch {
      return null;
    }
  }

  public printedVersion(executable: string): Promise<string | null> {
    return this.printedBy(executable, {
      id: "version",
      env: {},
      args: ["--version"],
      timeoutMs: VERSION_TIMEOUT_MS,
    });
  }

  public async isSignedIn(executable: string): Promise<boolean | null> {
    const said = await this.printedBy(executable, {
      id: "sign-in",
      env: {},
      args: ["whoami"],
      timeoutMs: SIGN_IN_TIMEOUT_MS,
    });
    if (said === null) {
      return null;
    }
    if (said.includes(NOT_SIGNED_IN)) {
      return false;
    }
    return said.includes(SIGNED_IN) ? true : null;
  }

  public async listedModels(
    executable: string,
  ): Promise<readonly GrokListedModel[] | null> {
    const reading = lineAnswer({
      isAnswer: (line) => answerIdIn(line) === QUESTION_ID,
      read: listedModelsIn,
      maxBytes: MODELS_OUTPUT_BYTES,
    });
    let dialogue: Dialogue;
    try {
      dialogue = await this.options.processes.openDialogue({
        owner: ownerOf("models"),
        command: executable,
        args: ["agent", "--no-leader", "stdio"],
        cwd: "/",
        env: this.options.shell.agentEnvironment({}),
        timeoutMs: MODELS_TIMEOUT_MS,
        onOutput: (piece) => {
          reading.take(piece);
        },
      });
    } catch (error) {
      this.options.logger.warn("a question to Grok could not start", {
        question: "models",
        err: error,
      });
      return null;
    }
    dialogue.write(`${JSON.stringify(INITIALIZE)}\n`);
    const answer = await Promise.race([
      reading.settled,
      dialogue.exited.then(() => null),
    ]);
    dialogue.end();
    void this.options.processes.reap(dialogue.id);
    if (answer === null) {
      this.options.logger.warn("a question to Grok got no answer", {
        question: "models",
      });
    }
    return answer;
  }

  public async isTrusted(
    executable: string,
    asked: GrokFolderAsked,
  ): Promise<boolean | null> {
    const found = await this.folderAsSeen(executable, asked);
    return found?.trusted ?? null;
  }

  public async realFolder(folder: string): Promise<string> {
    try {
      return await realpath(folder);
    } catch {
      return folder;
    }
  }

  public async keepServers({
    root,
    name,
    config,
  }: GrokServersFolder): Promise<string> {
    for (const folder of REPOSITORY_FOLDERS) {
      await mkdir(join(root, folder), { recursive: true });
    }
    await writeFile(join(root, ".git/HEAD"), REPOSITORY_HEAD);
    await this.dropOldServers(root);
    const folder = join(root, name);
    await mkdir(folder, { recursive: true });
    await writeFile(join(folder, SERVERS_FILE), config, { mode: 0o600 });
    return this.realFolder(folder);
  }

  public async conversationPlace(
    home: string,
    conversationId: string,
  ): Promise<GrokConversationPlace | null> {
    const files = aboutFilesOf(home, conversationId);
    const [about, sandbox] = await Promise.all([
      readIfThere(files.about),
      readIfThere(files.sandbox),
    ]);
    const [folder, ...addedFolders] =
      (about === null ? null : foldersOf(about)) ?? [];
    return folder === undefined
      ? null
      : { folder, addedFolders, sandbox: sandbox?.trim() ?? null };
  }

  public async skipsInstructions(
    executable: string,
    { folder, env }: GrokFolderAsked,
  ): Promise<boolean> {
    const found = await this.folderAsSeen(executable, { folder, env });
    if (found === null || found.trusted) {
      return false;
    }
    const trusted = await this.folderAsSeen(executable, {
      folder,
      env: { ...env, ...TRUST_EVERY_FOLDER },
    });
    return trusted?.hasInstructions ?? false;
  }

  public async printed(
    executable: string,
    {
      conversationId,
      prompt,
      env,
      timeoutMs,
      maxBytes,
      signal,
    }: GrokPrintRequest,
  ): Promise<string | null> {
    if (signal?.aborted === true) {
      return null;
    }
    const { printFolder } = this.options;
    try {
      await mkdir(printFolder, { recursive: true });
      const { exit, output } = await this.options.processes.run({
        owner: ownerOf(`print-${conversationId}`),
        command: executable,
        args: ["--session-id", conversationId, ...PRINT_ARGS],
        cwd: printFolder,
        env: this.options.shell.agentEnvironment({ ...env, ...PRINT_ENV }),
        input: new TextEncoder().encode(prompt),
        maxBytes: PRINT_OUTPUT_BYTES,
        timeoutMs,
        ...(signal === null ? {} : { signal }),
      });
      const text =
        exit.code === 0
          ? printedTextIn(new TextDecoder().decode(output))
          : null;
      if (text !== null && Buffer.byteLength(text) <= maxBytes) {
        return text;
      }
      this.options.logger.warn("the grok print ended without an answer", {
        code: exit.code,
        signal: exit.signal,
        error: exit.error,
      });
    } catch (error) {
      this.options.logger.warn("the grok print could not start", {
        err: error,
      });
    }
    return null;
  }

  public async deleteConversation(
    executable: string,
    { conversationId, env }: GrokConversationAsked,
  ): Promise<void> {
    await this.printedBy(executable, {
      id: `delete-${conversationId}`,
      env,
      args: ["sessions", "delete", conversationId],
      timeoutMs: DELETE_TIMEOUT_MS,
    });
  }

  public async listedSkills(
    executable: string,
    folder: string,
  ): Promise<readonly GrokSkill[] | null> {
    const output = await this.inspected(executable, {
      id: "skills",
      cwd: folder,
      env: {},
      timeoutMs: SKILLS_TIMEOUT_MS,
    });
    return output === null ? null : listedSkillsIn(output);
  }

  public async keepHooks(hooks: readonly GrokHook[]): Promise<string> {
    const { pluginFolder } = this.options;
    for (const [path, content] of Object.entries(pluginFilesOf(hooks))) {
      const file = join(pluginFolder, path);
      if ((await readIfThere(file)) !== content) {
        await mkdir(dirname(file), { recursive: true });
        await writeFile(file, content, { mode: 0o600 });
      }
    }
    return pluginFolder;
  }

  public async conversationLines(
    projects: string,
    conversationId: string,
  ): Promise<readonly string[] | null> {
    for (const project of await this.foldersIn(projects)) {
      const text = await readIfThere(
        join(projects, project, ...insideProjectOf(conversationId)),
      );
      if (text !== null) {
        return text.split("\n").filter((line) => line !== "");
      }
    }
    return null;
  }

  private async dropOldServers(root: string): Promise<void> {
    const oldest = Date.now() - SERVERS_KEPT_MS;
    for (const name of await this.foldersIn(root)) {
      const file = join(root, name, SERVERS_FILE);
      const kept = await stat(file).catch(() => null);
      if (kept !== null && kept.mtimeMs < oldest) {
        await rm(join(root, name), { recursive: true, force: true });
      }
    }
  }

  private async foldersIn(folder: string): Promise<string[]> {
    try {
      const entries = await readdir(folder, { withFileTypes: true });
      return entries
        .filter((entry) => entry.isDirectory())
        .map(({ name }) => name);
    } catch (error) {
      if (isMissing(error)) {
        return [];
      }
      throw error;
    }
  }

  private async folderAsSeen(
    executable: string,
    { folder, env }: { folder: string; env: GrokRun["env"] },
  ): Promise<GrokFolder | null> {
    const output = await this.inspected(executable, {
      id: `inspect-${folder}`,
      cwd: folder,
      env,
      timeoutMs: TRUST_TIMEOUT_MS,
    });
    return output === null ? null : folderIn(output);
  }

  private async inspected(
    executable: string,
    run: Pick<GrokRun, "id" | "cwd" | "env" | "timeoutMs">,
  ): Promise<string | null> {
    const ran = await this.ran(executable, {
      ...run,
      args: ["inspect", "--json"],
      maxBytes: INSPECT_OUTPUT_BYTES,
    });
    return ran?.output ?? null;
  }

  private async printedBy(
    executable: string,
    run: Pick<GrokRun, "id" | "args" | "env" | "timeoutMs">,
  ): Promise<string | null> {
    const ran = await this.ran(executable, {
      ...run,
      cwd: "/",
      maxBytes: SHORT_OUTPUT_BYTES,
    });
    return ran === null ? null : `${ran.output}${ran.stderr}`.trim();
  }

  private async ran(
    executable: string,
    { id, env, ...run }: GrokRun,
  ): Promise<{ output: string; stderr: string } | null> {
    try {
      const { exit, output, stderr } = await this.options.processes.run({
        owner: ownerOf(id),
        command: executable,
        env: this.options.shell.agentEnvironment(env),
        ...run,
      });
      const decoder = new TextDecoder();
      return exit.code === 0
        ? { output: decoder.decode(output), stderr: decoder.decode(stderr) }
        : null;
    } catch (error) {
      this.options.logger.warn("a grok command could not run", {
        command: id,
        err: error,
      });
      return null;
    }
  }
}
