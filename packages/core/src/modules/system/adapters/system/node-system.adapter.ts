import { readFile } from "node:fs/promises";
import {
  availableParallelism,
  cpus,
  homedir,
  hostname,
  release,
  totalmem,
  userInfo,
} from "node:os";

import type { HostPlatform } from "@repo/core/modules/config/config.config";
import type {
  SystemMachine,
  SystemOwner,
  SystemPort,
  SystemProcess,
} from "@repo/core/modules/system/adapters/system/system.port";

const OS_NAME: Record<
  HostPlatform,
  { file: string; name: RegExp; prefix: string }
> = {
  darwin: {
    file: "/System/Library/CoreServices/SystemVersion.plist",
    name: /<key>ProductVersion<\/key>\s*<string>([^<]+)<\/string>/u,
    prefix: "macOS ",
  },
  linux: {
    file: "/etc/os-release",
    name: /^PRETTY_NAME="?([^"\n]+)"?$/mu,
    prefix: "",
  },
};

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

  public async describeOwner(): Promise<SystemOwner> {
    return {
      home: homedir(),
      user: userInfo().username,
      deviceName: hostname().replace(/\.local$/u, ""),
      osName: await this.osName(),
    };
  }

  public elapsedMs(): number {
    return Math.round(performance.now() * 10) / 10;
  }

  private async osName(): Promise<string> {
    const { file, name, prefix } = OS_NAME[this.platform];
    const found = await readFile(file, "utf8")
      .then((text) => name.exec(text)?.[1] ?? null)
      .catch(() => null);
    return found === null
      ? `${this.platform} ${release()}`
      : `${prefix}${found}`;
  }
}
