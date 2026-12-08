import { availableParallelism, cpus, release, totalmem } from "node:os";

import type { HostPlatform } from "@repo/core/modules/config/config.config";
import type {
  SystemMachine,
  SystemPort,
  SystemProcess,
} from "@repo/core/modules/system/adapters/system/system.port";

export class NodeSystemAdapter implements SystemPort {
  public constructor(private readonly platform: HostPlatform) {}

  public describeProcess(): SystemProcess {
    return {
      pid: process.pid,
      parentPid: process.ppid,
      platform: this.platform,
      startedAt: new Date(Math.round(performance.timeOrigin)).toISOString(),
    };
  }

  public describeMachine(): SystemMachine {
    return {
      chip: cpus()[0]?.model.trim() ?? "unknown",
      cores: availableParallelism(),
      memoryBytes: totalmem(),
      os: this.platform,
      osVersion: release(),
    };
  }

  public elapsedMs(): number {
    return Math.round(performance.now() * 10) / 10;
  }
}
