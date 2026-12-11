import type {
  DiagnosticFilePort,
  DiagnosticLog,
} from "@repo/core/modules/problem-report/adapters/diagnostic-file/diagnostic-file.port";

export class FakeDiagnosticFileAdapter implements DiagnosticFilePort {
  public readonly logs = new Map<DiagnosticLog, readonly string[]>();
  public readonly environments = new Map<string, readonly string[]>();

  public tail(log: DiagnosticLog): Promise<readonly string[]> {
    return Promise.resolve(this.logs.get(log) ?? []);
  }

  public projectEnvironmentNames(
    worktreePath: string,
  ): Promise<readonly string[]> {
    return Promise.resolve(this.environments.get(worktreePath) ?? []);
  }
}
