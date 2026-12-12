export const DIAGNOSTIC_FILE_PORT = Symbol("DIAGNOSTIC_FILE_PORT");

export type DiagnosticLog = "main" | "host";

export interface DiagnosticFilePort {
  tail(log: DiagnosticLog): Promise<readonly string[]>;
  projectEnvironmentNames(worktreePath: string): Promise<readonly string[]>;
}
