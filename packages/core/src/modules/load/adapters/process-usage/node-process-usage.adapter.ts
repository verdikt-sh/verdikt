import type { OnModuleInit } from "@nestjs/common";
import type { HostPlatform } from "@repo/core/modules/config/config.config";
import { LibprocProcessUsageClient } from "@repo/core/modules/load/adapters/process-usage/libproc-process-usage.client";
import type {
  ProcessUsage,
  ProcessUsagePort,
} from "@repo/core/modules/load/adapters/process-usage/process-usage.port";
import { ProcfsProcessUsageClient } from "@repo/core/modules/load/adapters/process-usage/procfs-process-usage.client";
import { parsePsUsage } from "@repo/core/modules/load/adapters/process-usage/ps-process-usage.mapper";
import type { LoggerPort } from "@repo/core/modules/logging/adapters/logger/logger.port";
import type { ProcessService } from "@repo/core/modules/process/process.service";

export interface NativeProcessUsage {
  load(): Promise<void>;
  read(pids: readonly number[]): ProcessUsage[] | Promise<ProcessUsage[]>;
  cwd(pid: number): string | null | Promise<string | null>;
  container(pid: number): string | null | Promise<string | null>;
}

const PS = "/bin/ps";
const PS_TIMEOUT_MS = 5000;

const NATIVE_USAGE: Record<HostPlatform, () => NativeProcessUsage> = {
  darwin: () => new LibprocProcessUsageClient(),
  linux: () => new ProcfsProcessUsageClient(),
};

export interface NodeProcessUsageOptions {
  platform: HostPlatform;
  logger: Pick<LoggerPort, "warn">;
  processes: Pick<ProcessService, "readOutput">;
  native?: () => NativeProcessUsage;
}

export class NodeProcessUsageAdapter implements ProcessUsagePort, OnModuleInit {
  private native: NativeProcessUsage | null = null;

  public constructor(private readonly options: NodeProcessUsageOptions) {}

  public async onModuleInit(): Promise<void> {
    const client = (
      this.options.native ?? NATIVE_USAGE[this.options.platform]
    )();
    try {
      await client.load();
      await selfTest(client);
      this.native = client;
    } catch (error) {
      this.options.logger.warn("process usage falls back to ps", {
        reason: error instanceof Error ? error.message : String(error),
      });
    }
  }

  public async read(pids: readonly number[]): Promise<ProcessUsage[]> {
    return this.native === null
      ? this.readWithPs(pids)
      : await this.native.read(pids);
  }

  public async cwd(pid: number): Promise<string | null> {
    return this.native === null ? null : await this.native.cwd(pid);
  }

  public async container(pid: number): Promise<string | null> {
    return this.native === null ? null : await this.native.container(pid);
  }

  private async readWithPs(pids: readonly number[]): Promise<ProcessUsage[]> {
    if (pids.length === 0) {
      return [];
    }
    const { output } = await this.options.processes.readOutput({
      owner: { kind: "load", id: "ps" },
      command: PS,
      args: ["-o", "pid=,time=,rss=", "-p", pids.join(",")],
      cwd: "/",
      timeoutMs: PS_TIMEOUT_MS,
    });
    return parsePsUsage(output);
  }
}

async function selfTest(client: NativeProcessUsage): Promise<void> {
  const [own] = await client.read([process.pid]);
  if (own === undefined || own.cpuNs <= 0 || own.memoryBytes <= 0) {
    throw new Error("the native reader cannot read its own process");
  }
  if ((await client.cwd(process.pid)) !== process.cwd()) {
    throw new Error("the native reader cannot read its own working directory");
  }
}
