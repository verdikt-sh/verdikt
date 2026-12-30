import { randomUUID } from "node:crypto";
import { mkdir } from "node:fs/promises";

import { lineAnswer } from "@repo/core/libs/process/line-answer";
import {
  answerIdIn,
  hookArgumentsOf,
  hookTrustIn,
  settingsIn,
  listedModelsIn,
  listedSkillsIn,
  needsSignIn,
} from "@repo/core/modules/codex/adapters/codex-cli/codex-cli.mapper";
import type {
  CodexCliPort,
  CodexHook,
  CodexHookTrust,
  CodexPrinted,
  CodexPrintRequest,
  CodexSettings,
  CodexListedModel,
  CodexSkill,
} from "@repo/core/modules/codex/adapters/codex-cli/codex-cli.port";
import { printArgumentsOf } from "@repo/core/modules/codex/adapters/codex-cli/codex-print.constants";
import type { LoggerPort } from "@repo/core/modules/logging/adapters/logger/logger.port";
import type {
  Dialogue,
  ProcessOwner,
  ProcessService,
  RunOutput,
} from "@repo/core/modules/process/process.service";
import type { ShellEnvironmentService } from "@repo/core/modules/shell-environment/shell-environment.service";

const LOCAL_GIT_ONLY = { GIT_ALLOW_PROTOCOL: "file" };

export interface NodeCodexCliOptions {
  home: string;
  printFolder: string;
  processes: Pick<ProcessService, "run" | "openDialogue" | "reap">;
  shell: Pick<ShellEnvironmentService, "agentEnvironment">;
  logger: Pick<LoggerPort, "warn">;
}

interface CodexRun {
  id: string;
  args: string[];
  timeoutMs: number;
  maxBytes: number;
  env: Record<string, string>;
}

interface CodexQuestion<T> {
  id: string;
  args: string[];
  env: Record<string, string>;
  method: string;
  params: Record<string, unknown>;
  read: (line: string) => T | null;
}

const MODELS_TIMEOUT_MS = 10_000;
const SIGN_IN_TIMEOUT_MS = 5000;
const ANSWER_TIMEOUT_MS = 20_000;
const SHORT_OUTPUT_BYTES = 64 * 1024;
const MODELS_OUTPUT_BYTES = 8 * 1024 * 1024;
const PRINT_OUTPUT_BYTES = 1024 * 1024;
const ANSWER_OUTPUT_BYTES = 1024 * 1024;

const NOT_SIGNED_IN = "Not logged in";

const QUESTION_ID = 2;

function ownerOf(id: string): ProcessOwner {
  return { kind: "agent", id: `codex-${id}` };
}

export class NodeCodexCliAdapter implements CodexCliPort {
  public constructor(private readonly options: NodeCodexCliOptions) {}

  public async listedModels(
    executable: string,
  ): Promise<readonly CodexListedModel[] | null> {
    const ran = await this.run(executable, {
      id: "models",
      args: ["debug", "models", "--bundled"],
      timeoutMs: MODELS_TIMEOUT_MS,
      maxBytes: MODELS_OUTPUT_BYTES,
      env: await this.ownHome(),
    });
    return ran?.exit.code === 0 ? listedModelsIn(textOf(ran.output)) : null;
  }

  public async isSignedIn(executable: string): Promise<boolean | null> {
    const ran = await this.run(executable, {
      id: "sign-in",
      args: ["login", "status"],
      timeoutMs: SIGN_IN_TIMEOUT_MS,
      maxBytes: SHORT_OUTPUT_BYTES,
      env: {},
    });
    if (ran === null) {
      return null;
    }
    if (ran.exit.code === 0) {
      return true;
    }
    const said = `${textOf(ran.output)}${textOf(ran.stderr)}`;
    return said.includes(NOT_SIGNED_IN)
      ? !(await this.needsSignIn(executable))
      : null;
  }

  public async trustOf(
    executable: string,
    hooks: readonly CodexHook[],
  ): Promise<readonly CodexHookTrust[] | null> {
    return this.answered(executable, {
      id: "trust",
      args: hookArgumentsOf(hooks),
      env: await this.ownHome(),
      method: "hooks/list",
      params: { cwds: [this.options.home] },
      read: (line) => hookTrustIn(line, hooks),
    });
  }

  public listedSkills(
    executable: string,
    folder: string,
  ): Promise<readonly CodexSkill[] | null> {
    return this.answered(executable, {
      id: "skills",
      args: [],
      env: this.options.shell.agentEnvironment(LOCAL_GIT_ONLY),
      method: "skills/list",
      params: { cwds: [folder], forceReload: true },
      read: listedSkillsIn,
    });
  }

  public ownSettings(executable: string): Promise<CodexSettings | null> {
    return this.answered(executable, {
      id: "settings",
      args: [],
      env: this.options.shell.agentEnvironment({}),
      method: "config/read",
      params: { includeLayers: false },
      read: settingsIn,
    });
  }

  public async printed(
    executable: string,
    { prompt, timeoutMs, maxBytes, env, signal, ...asked }: CodexPrintRequest,
  ): Promise<CodexPrinted> {
    if (signal?.aborted === true) {
      return { kind: "stopped" };
    }
    const { printFolder, processes, shell, logger } = this.options;
    try {
      await mkdir(printFolder, { recursive: true });
      const { exit, output } = await processes.run({
        owner: ownerOf(`print-${randomUUID()}`),
        command: executable,
        args: printArgumentsOf(asked),
        cwd: printFolder,
        env: shell.agentEnvironment(env),
        input: new TextEncoder().encode(prompt),
        maxBytes: PRINT_OUTPUT_BYTES,
        timeoutMs,
        ...(signal === null ? {} : { signal }),
      });
      const text = exit.code === 0 ? textOf(output).trim() : "";
      if (text !== "" && Buffer.byteLength(text) <= maxBytes) {
        return { kind: "answered", text };
      }
      logger.warn("the codex print ended without an answer", {
        code: exit.code,
        signal: exit.signal,
        error: exit.error,
      });
      return { kind: exit.signal === null ? "refused" : "stopped" };
    } catch (error) {
      logger.warn("the codex print could not start", { err: error });
      return { kind: "stopped" };
    }
  }

  private async needsSignIn(executable: string): Promise<boolean> {
    const needs = await this.answered(executable, {
      id: "account",
      args: [],
      env: this.options.shell.agentEnvironment({}),
      method: "account/read",
      params: { refreshToken: false },
      read: needsSignIn,
    });
    return needs ?? true;
  }

  private async answered<T>(
    executable: string,
    { id, args, env, method, params, read }: CodexQuestion<T>,
  ): Promise<T | null> {
    const reading = lineAnswer({
      isAnswer: (line) => answerIdIn(line) === QUESTION_ID,
      read,
      maxBytes: ANSWER_OUTPUT_BYTES,
    });
    let dialogue: Dialogue;
    try {
      await mkdir(this.options.home, { recursive: true });
      dialogue = await this.options.processes.openDialogue({
        owner: ownerOf(id),
        command: executable,
        args: [...args, "app-server"],
        cwd: this.options.home,
        env,
        timeoutMs: ANSWER_TIMEOUT_MS,
        onOutput: (piece) => {
          reading.take(piece);
        },
      });
    } catch (error) {
      this.options.logger.warn("a question to Codex could not start", {
        question: id,
        err: error,
      });
      return null;
    }
    dialogue.write(this.requests(method, params));
    const answer = await Promise.race([
      reading.settled,
      dialogue.exited.then(() => null),
    ]);
    dialogue.end();
    void this.options.processes.reap(dialogue.id);
    if (answer === null) {
      this.options.logger.warn("a question to Codex got no answer", {
        question: id,
      });
    }
    return answer;
  }

  private requests(method: string, params: Record<string, unknown>): string {
    return [
      {
        id: 1,
        method: "initialize",
        params: { clientInfo: { name: "verdikt", version: "1" } },
      },
      { method: "initialized" },
      { id: QUESTION_ID, method, params },
    ]
      .map((request) => `${JSON.stringify(request)}\n`)
      .join("");
  }

  private async run(
    executable: string,
    { id, env, ...run }: CodexRun,
  ): Promise<RunOutput | null> {
    try {
      return await this.options.processes.run({
        owner: ownerOf(id),
        command: executable,
        cwd: "/",
        env: this.options.shell.agentEnvironment(env),
        ...run,
      });
    } catch (error) {
      this.options.logger.warn("a codex command could not run", {
        command: id,
        err: error,
      });
      return null;
    }
  }

  private async ownHome(): Promise<Record<string, string>> {
    await mkdir(this.options.home, { recursive: true });
    return { CODEX_HOME: this.options.home };
  }
}

function textOf(output: Uint8Array): string {
  return new TextDecoder().decode(output);
}
