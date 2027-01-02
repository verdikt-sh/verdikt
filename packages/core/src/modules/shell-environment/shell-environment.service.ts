import { isAbsolute, join } from "node:path";

import {
  Inject,
  Injectable,
  type OnApplicationBootstrap,
} from "@nestjs/common";
import {
  knownPaths,
  mergePaths,
  movesConfig,
  withoutAgentSession,
} from "@repo/core/libs/process/shell-environment";
import type { HostPlatform } from "@repo/core/modules/config/config.config";
import { CoreConfigService } from "@repo/core/modules/config/config.service";
import { LoggingService } from "@repo/core/modules/logging/logging.service";
import {
  SHELL_ENVIRONMENT_PORT,
  type ShellEnvironmentPort,
  type ShellReadFailureReason,
  type ShellReadMode,
} from "@repo/core/modules/shell-environment/adapters/shell-environment/shell-environment.port";

export interface ShellReadAttempt {
  mode: ShellReadMode;
  reason: ShellReadFailureReason;
  detail: string;
  stderr: string;
}

export interface ShellEnvironmentState {
  status: "skipped" | "reading" | "ready" | "failed";
  source: "launch" | "shell";
  attempts: ShellReadAttempt[];
}

export interface TerminalEnvironment {
  path: string;
  home: string;
  shell: string;
}

export const LAST_RESORT_SHELLS: Record<HostPlatform, string> = {
  darwin: "/bin/zsh",
  linux: "/bin/sh",
};

const READ_MODES: ShellReadMode[] = ["interactive", "login"];
const READ_TIMEOUT_MS = 30_000;

const CLAUDE_CODE_FOLDER = ".claude";
const CLAUDE_CODE_SETTINGS_FILE = ".claude.json";

export interface ClaudeCodeFolder {
  folder: string;
  settingsFile: string;
}

@Injectable()
export class ShellEnvironmentService implements OnApplicationBootstrap {
  private snapshot: Record<string, string> | null = null;
  private current: ShellEnvironmentState = {
    status: "reading",
    source: "launch",
    attempts: [],
  };
  private started = false;
  private stopped = false;
  private reading: Promise<void> | null = null;
  private readonly abort = new AbortController();
  private readEarly = false;
  private outdated = false;
  private readonly outdatedListeners: (() => void)[] = [];

  public constructor(
    @Inject(SHELL_ENVIRONMENT_PORT)
    private readonly port: ShellEnvironmentPort,
    private readonly config: CoreConfigService,
    private readonly logger: LoggingService,
  ) {}

  public onApplicationBootstrap(): void {
    this.begin();
  }

  public state(): ShellEnvironmentState {
    this.begin();
    return this.current;
  }

  public async whenUsable(): Promise<void> {
    this.begin();
    if (this.snapshot === null) {
      await this.reading;
    }
  }

  public earlyEnvironment(): Record<string, string> | null {
    this.begin();
    if (this.snapshot !== null || this.reading === null || this.stopped) {
      return null;
    }
    this.readEarly = true;
    return this.agentEnvironment({});
  }

  public onEarlyReadsOutdated(listener: () => void): void {
    this.outdatedListeners.push(listener);
    if (this.outdated) {
      listener();
    }
  }

  public async retry(): Promise<ShellEnvironmentState> {
    this.begin();
    if (this.current.status !== "skipped" && !this.stopped) {
      await this.read();
    }
    return this.current;
  }

  public async stop(): Promise<void> {
    this.stopped = true;
    this.abort.abort();
    await this.reading;
  }

  public agentEnvironment(
    extra: Record<string, string>,
  ): Record<string, string> {
    this.begin();
    const { launchEnv, home } = this.port.context();
    if (this.current.status === "skipped") {
      return { ...withoutAgentSession(launchEnv), ...extra };
    }
    const shell = this.snapshot ?? {};
    return {
      ...withoutAgentSession({ ...launchEnv, ...shell }),
      PATH: mergePaths(shell.PATH, launchEnv.PATH, knownPaths(home)),
      ...extra,
    };
  }

  public async terminal(): Promise<TerminalEnvironment> {
    await this.whenUsable();
    const { launchEnv, home } = this.port.context();
    return {
      path: this.snapshot?.PATH ?? launchEnv.PATH ?? "",
      home,
      shell: this.loginShell(),
    };
  }

  public agentHome(): string {
    return this.agentEnvironment({}).HOME ?? this.port.context().home;
  }

  public claudeCodeFolder(home: string = this.agentHome()): ClaudeCodeFolder {
    const configured = this.agentEnvironment({}).CLAUDE_CONFIG_DIR ?? "";
    if (configured !== "") {
      return {
        folder: configured,
        settingsFile: join(configured, CLAUDE_CODE_SETTINGS_FILE),
      };
    }
    return {
      folder: join(home, CLAUDE_CODE_FOLDER),
      settingsFile: join(home, CLAUDE_CODE_SETTINGS_FILE),
    };
  }

  public async missing(commands: readonly string[]): Promise<string[]> {
    const found = await Promise.all(
      [...new Set(commands)].map(async (command) =>
        (await this.locate(command)) === null ? command : null,
      ),
    );
    return found.filter((command) => command !== null);
  }

  public async locate(command: string): Promise<string | null> {
    const reading = this.state().status === "reading";
    const found = await this.search(command);
    if (found !== null || !reading) {
      return found;
    }
    await this.whenUsable();
    return this.search(command);
  }

  public loginShell(): string {
    return (
      this.agentEnvironment({}).SHELL ??
      LAST_RESORT_SHELLS[this.config.getHostPlatform()]
    );
  }

  private async search(command: string): Promise<string | null> {
    const candidates = (this.agentEnvironment({}).PATH ?? "")
      .split(":")
      .filter((folder) => isAbsolute(folder))
      .map((folder) => join(folder, command));
    const runnable = await Promise.all(
      candidates.map((candidate) => this.port.runnable(candidate)),
    );
    return candidates[runnable.indexOf(true)] ?? null;
  }

  private begin(): void {
    if (this.started) {
      return;
    }
    this.started = true;
    if (this.config.getShellEnvironmentMode() === "skip") {
      this.current = { status: "skipped", source: "launch", attempts: [] };
      return;
    }
    void this.read();
  }

  private tellIfOutdated(shell: Record<string, string>): void {
    const { launchEnv, home } = this.port.context();
    if (
      this.outdated ||
      !this.readEarly ||
      !movesConfig(launchEnv, { shell, home })
    ) {
      return;
    }
    this.outdated = true;
    for (const listener of this.outdatedListeners) {
      listener();
    }
  }

  private read(): Promise<void> {
    this.reading ??= this.runAttempts().finally(() => {
      this.reading = null;
    });
    return this.reading;
  }

  private async runAttempts(): Promise<void> {
    this.current = { ...this.current, status: "reading" };
    const attempts: ShellReadAttempt[] = [];
    for (const mode of READ_MODES) {
      const result = await this.port.read({
        mode,
        timeoutMs: READ_TIMEOUT_MS,
        signal: this.abort.signal,
      });
      if (result.ok) {
        this.snapshot = result.env;
        this.current = { status: "ready", source: "shell", attempts };
        this.logger.info("shell environment read", {
          mode,
          variables: Object.keys(result.env).length,
        });
        this.tellIfOutdated(result.env);
        return;
      }
      const { reason, detail, stderr } = result;
      attempts.push({ mode, reason, detail, stderr });
      this.logger.warn("shell environment read failed", {
        mode,
        reason,
        detail,
      });
      if (reason === "stopped") {
        break;
      }
    }
    this.current = { ...this.current, status: "failed", attempts };
  }
}
