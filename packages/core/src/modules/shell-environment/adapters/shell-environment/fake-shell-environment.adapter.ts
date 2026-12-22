import type {
  ShellContext,
  ShellEnvironmentPort,
  ShellReadInput,
  ShellReadResult,
} from "@repo/core/modules/shell-environment/adapters/shell-environment/shell-environment.port";

const STOPPED: ShellReadResult = {
  ok: false,
  reason: "stopped",
  detail: "",
  stderr: "",
};

export class FakeShellEnvironmentAdapter implements ShellEnvironmentPort {
  public readonly reads: ShellReadInput[] = [];
  public readonly results: (ShellReadResult | Promise<ShellReadResult>)[] = [];
  public launchEnv: Record<string, string> = { PATH: "/usr/bin" };
  public readonly runnables = new Set<string>();

  public context(): ShellContext {
    return { launchEnv: this.launchEnv, home: "/home/fake" };
  }

  public read(input: ShellReadInput): Promise<ShellReadResult> {
    this.reads.push(input);
    if (input.signal.aborted) {
      return Promise.resolve(STOPPED);
    }
    const next = this.results.shift() ?? {
      ok: true,
      env: { PATH: "/fake/bin" },
    };
    const stopped = new Promise<ShellReadResult>((resolve) => {
      input.signal.addEventListener("abort", () => resolve(STOPPED));
    });
    return Promise.race([Promise.resolve(next), stopped]);
  }

  public runnable(path: string): Promise<boolean> {
    return Promise.resolve(this.runnables.has(path));
  }
}
