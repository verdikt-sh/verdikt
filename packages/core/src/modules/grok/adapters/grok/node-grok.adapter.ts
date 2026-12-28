import { mkdir, readdir, readFile, stat, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";

import { isMissing } from "@repo/core/libs/fs/fs-errors";
import { lineAnswer } from "@repo/core/libs/process/line-answer";
import {
  answerIdIn,
  listedModelsIn,
  listedSkillsIn,
  pluginFilesOf,
} from "@repo/core/modules/grok/adapters/grok/grok.mapper";
import type {
  GrokHook,
  GrokListedModel,
  GrokPort,
  GrokSkill,
} from "@repo/core/modules/grok/adapters/grok/grok.port";
import {
  GROK_PROJECTS_FOLDER,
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
}

const VERSION_TIMEOUT_MS = 5000;
const SIGN_IN_TIMEOUT_MS = 5000;
const MODELS_TIMEOUT_MS = 10_000;
const SKILLS_TIMEOUT_MS = 10_000;
const SHORT_OUTPUT_BYTES = 64 * 1024;
const MODELS_OUTPUT_BYTES = 8 * 1024 * 1024;
const SKILLS_OUTPUT_BYTES = 8 * 1024 * 1024;

const SIGNED_IN = "Logged in";
const NOT_SIGNED_IN = "Not logged in";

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
    return this.printed(executable, {
      id: "version",
      args: ["--version"],
      timeoutMs: VERSION_TIMEOUT_MS,
    });
  }

  public async isSignedIn(executable: string): Promise<boolean | null> {
    const said = await this.printed(executable, {
      id: "sign-in",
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

  public async listedSkills(
    executable: string,
    folder: string,
  ): Promise<readonly GrokSkill[] | null> {
    const ran = await this.ran(executable, {
      id: "skills",
      args: ["inspect", "--json"],
      cwd: folder,
      timeoutMs: SKILLS_TIMEOUT_MS,
      maxBytes: SKILLS_OUTPUT_BYTES,
    });
    return ran === null ? null : listedSkillsIn(ran.output);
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
    home: string,
    conversationId: string,
  ): Promise<readonly string[] | null> {
    const projects = join(home, GROK_PROJECTS_FOLDER);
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

  private async printed(
    executable: string,
    run: Pick<GrokRun, "id" | "args" | "timeoutMs">,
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
    { id, ...run }: GrokRun,
  ): Promise<{ output: string; stderr: string } | null> {
    try {
      const { exit, output, stderr } = await this.options.processes.run({
        owner: ownerOf(id),
        command: executable,
        env: this.options.shell.agentEnvironment({}),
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
