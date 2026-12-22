export const SHELL_ENVIRONMENT_PORT = Symbol("SHELL_ENVIRONMENT_PORT");

export type ShellReadMode = "interactive" | "login";

export type ShellReadFailureReason =
  | "spawn-failed"
  | "timed-out"
  | "exited-without-output"
  | "output-too-large"
  | "no-path"
  | "stopped";

export type ShellReadResult =
  | { ok: true; env: Record<string, string> }
  | {
      ok: false;
      reason: ShellReadFailureReason;
      detail: string;
      stderr: string;
    };

export interface ShellContext {
  launchEnv: Record<string, string>;
  home: string;
}

export interface ShellReadInput {
  mode: ShellReadMode;
  timeoutMs: number;
  signal: AbortSignal;
}

export interface ShellEnvironmentPort {
  context(): ShellContext;
  read(input: ShellReadInput): Promise<ShellReadResult>;
  runnable(path: string): Promise<boolean>;
}
