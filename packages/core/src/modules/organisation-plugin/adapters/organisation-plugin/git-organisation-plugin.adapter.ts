import { randomUUID } from "node:crypto";
import { constants } from "node:fs";
import {
  access,
  mkdir,
  readdir,
  readFile,
  rename,
  rm,
  stat,
} from "node:fs/promises";
import { basename, dirname, isAbsolute, join } from "node:path";

import type { LoggerPort } from "@repo/core/modules/logging/adapters/logger/logger.port";
import type {
  OrganisationPluginPort,
  PluginCloneInput,
} from "@repo/core/modules/organisation-plugin/adapters/organisation-plugin/organisation-plugin.port";
import type {
  ProcessService,
  RunOutput,
} from "@repo/core/modules/process/process.service";
import type { ShellEnvironmentService } from "@repo/core/modules/shell-environment/shell-environment.service";
import { z } from "zod";

export type GitProtocol = "https" | "ssh" | "file";

export interface GitOrganisationPluginAdapterOptions {
  processes: Pick<ProcessService, "run">;
  shell: Pick<ShellEnvironmentService, "agentEnvironment" | "whenUsable">;
  logger: Pick<LoggerPort, "warn">;
  origin: string;
  protocols: readonly GitProtocol[];
}

interface GitRun {
  cwd: string;
  args: string[];
}

const FETCH_TIMEOUT_MS = 120_000;
const MAX_BYTES = 1024 * 1024;
const PLUGIN_MANIFEST = join(".claude-plugin", "plugin.json");
const NAMESPACE = /^[\w.-]{1,64}$/u;
const SAFE_CONFIG = [
  "-c",
  "core.hooksPath=/dev/null",
  "-c",
  "core.fsmonitor=false",
  "-c",
  "safe.bareRepository=explicit",
  "-c",
  "protocol.allow=never",
];

const manifestSchema = z.looseObject({ name: z.string() });

function succeeded(ran: RunOutput): boolean {
  return ran.exit.code === 0 && !ran.truncated && !ran.timedOut;
}

async function isRunnableFile(path: string): Promise<boolean> {
  try {
    const [found] = await Promise.all([
      stat(path),
      access(path, constants.X_OK),
    ]);
    return found.isFile();
  } catch {
    return false;
  }
}

async function isFolder(path: string): Promise<boolean> {
  try {
    return (await stat(path)).isDirectory();
  } catch {
    return false;
  }
}

async function manifestName(folder: string): Promise<string | null> {
  try {
    const parsed = manifestSchema.safeParse(
      JSON.parse(await readFile(join(folder, PLUGIN_MANIFEST), "utf8")),
    );
    return parsed.success && NAMESPACE.test(parsed.data.name)
      ? parsed.data.name
      : null;
  } catch {
    return null;
  }
}

export class GitOrganisationPluginAdapter implements OrganisationPluginPort {
  public constructor(
    private readonly options: GitOrganisationPluginAdapterOptions,
  ) {}

  public async clone({
    repository,
    folder,
  }: PluginCloneInput): Promise<boolean> {
    const parent = dirname(folder);
    const partial = join(parent, `.${basename(folder)}-${randomUUID()}`);
    await mkdir(parent, { recursive: true });
    const cloned = await this.git(
      {
        cwd: parent,
        args: [
          "clone",
          "--quiet",
          "--depth",
          "1",
          "--no-recurse-submodules",
          "--",
          this.urlOf(repository),
          partial,
        ],
      },
      "clone",
    );
    if (!cloned) {
      await rm(partial, { recursive: true, force: true });
      return false;
    }
    await rm(folder, { recursive: true, force: true });
    await rename(partial, folder);
    return true;
  }

  public async update({
    repository,
    folder,
  }: PluginCloneInput): Promise<boolean> {
    if (!(await isFolder(join(folder, ".git")))) {
      return false;
    }
    return (
      (await this.git(
        {
          cwd: folder,
          args: ["remote", "set-url", "origin", this.urlOf(repository)],
        },
        "remote",
      )) &&
      (await this.git(
        {
          cwd: folder,
          args: ["fetch", "--quiet", "--depth", "1", "--no-tags", "origin"],
        },
        "fetch",
      )) &&
      (await this.git(
        { cwd: folder, args: ["reset", "--quiet", "--hard", "FETCH_HEAD"] },
        "reset",
      )) &&
      (await this.git({ cwd: folder, args: ["clean", "-ffdxq"] }, "clean"))
    );
  }

  public async namespace(folder: string): Promise<string | null> {
    if (!(await isFolder(join(folder, ".git")))) {
      return null;
    }
    return (await manifestName(folder)) ?? basename(folder);
  }

  public async folders(parent: string): Promise<string[]> {
    try {
      const entries = await readdir(parent, { withFileTypes: true });
      return entries
        .filter((entry) => entry.isDirectory() && !entry.name.startsWith("."))
        .map(({ name }) => name);
    } catch {
      return [];
    }
  }

  public async remove(folder: string): Promise<void> {
    await rm(folder, { recursive: true, force: true });
  }

  private async git(run: GitRun, step: string): Promise<boolean> {
    await this.options.shell.whenUsable();
    const inherited = this.options.shell.agentEnvironment({});
    const env = Object.fromEntries(
      Object.entries(inherited).filter(([name]) => !name.startsWith("GIT_")),
    );
    const command = await this.locate(env.PATH ?? "");
    if (command === null) {
      this.options.logger.warn(
        "no git on the PATH for the organisation plugin",
      );
      return false;
    }
    const ran = await this.options.processes.run({
      owner: { kind: "git", id: "organisation-plugin" },
      command,
      args: [...SAFE_CONFIG, ...this.allowed(), ...run.args],
      cwd: run.cwd,
      env: { ...env, GIT_TERMINAL_PROMPT: "0", LC_ALL: "C" },
      timeoutMs: FETCH_TIMEOUT_MS,
      maxBytes: MAX_BYTES,
    });
    if (!succeeded(ran)) {
      this.options.logger.warn(
        "git could not refresh the organisation plugin",
        {
          step,
          code: ran.exit.code,
          timedOut: ran.timedOut,
          stderr: new TextDecoder().decode(ran.stderr).trim().slice(0, 500),
        },
      );
    }
    return succeeded(ran);
  }

  private urlOf(repository: string): string {
    return `${this.options.origin}/${repository}`;
  }

  private allowed(): string[] {
    return this.options.protocols.flatMap((protocol) => [
      "-c",
      `protocol.${protocol}.allow=always`,
    ]);
  }

  private async locate(searchPath: string): Promise<string | null> {
    const candidates = searchPath
      .split(":")
      .filter((folder) => isAbsolute(folder))
      .map((folder) => join(folder, "git"));
    const runnable = await Promise.all(candidates.map(isRunnableFile));
    return candidates[runnable.indexOf(true)] ?? null;
  }
}
