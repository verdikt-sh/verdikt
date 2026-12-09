import type {
  ProcessUsage,
  ProcessUsagePort,
} from "@repo/core/modules/load/adapters/process-usage/process-usage.port";

export class FakeProcessUsageAdapter implements ProcessUsagePort {
  public readonly reads: (readonly number[])[] = [];
  private readonly usage = new Map<number, ProcessUsage>();
  private readonly cwds = new Map<number, string>();
  private readonly containers = new Map<number, string>();
  private gate: Promise<void> | null = null;

  public hold(): () => void {
    const { promise, resolve } = Promise.withResolvers<undefined>();
    this.gate = promise;
    return () => {
      this.gate = null;
      resolve(undefined);
    };
  }

  public set(usage: ProcessUsage): void {
    this.usage.set(usage.pid, usage);
  }

  public setCwd(pid: number, cwd: string): void {
    this.cwds.set(pid, cwd);
  }

  public setContainer(pid: number, id: string): void {
    this.containers.set(pid, id);
  }

  public remove(pid: number): void {
    this.usage.delete(pid);
    this.cwds.delete(pid);
    this.containers.delete(pid);
  }

  public async read(pids: readonly number[]): Promise<ProcessUsage[]> {
    this.reads.push(pids);
    await this.gate;
    return pids.flatMap((pid) => {
      const usage = this.usage.get(pid);
      return usage === undefined ? [] : [{ ...usage }];
    });
  }

  public cwd(pid: number): Promise<string | null> {
    return Promise.resolve(this.cwds.get(pid) ?? null);
  }

  public container(pid: number): Promise<string | null> {
    return Promise.resolve(this.containers.get(pid) ?? null);
  }
}
