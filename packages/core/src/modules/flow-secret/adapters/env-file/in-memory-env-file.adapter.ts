import type {
  EnvFilePort,
  EnvFileRead,
} from "@repo/core/modules/flow-secret/adapters/env-file/env-file.port";

export class InMemoryEnvFileAdapter implements EnvFilePort {
  private readonly files = new Map<string, EnvFileRead>();

  public put(repoRoot: string, values: Record<string, string>): void {
    this.files.set(repoRoot, {
      state: "read",
      values: new Map(Object.entries(values)),
    });
  }

  public breakAt(repoRoot: string): void {
    this.files.set(repoRoot, { state: "unreadable" });
  }

  public read(repoRoot: string): Promise<EnvFileRead> {
    return Promise.resolve(this.files.get(repoRoot) ?? { state: "absent" });
  }
}
