import { userInfo } from "node:os";

import type { HostPlatform } from "@repo/core/modules/config/config.config";
import type { LoggerPort } from "@repo/core/modules/logging/adapters/logger/logger.port";
import type { ProcessService } from "@repo/core/modules/process/process.service";
import type { AccountNamePort } from "@repo/core/modules/server/adapters/account-name/account-name.port";

const ID = "/usr/bin/id";
const READ_TIMEOUT_MS = 1000;
const ID_READS_FULL_NAME: Record<HostPlatform, boolean> = {
  darwin: true,
  linux: false,
};

export interface CliAccountNameOptions {
  processes: Pick<ProcessService, "readOutput">;
  logger: Pick<LoggerPort, "warn">;
  userName?: () => string;
  timeoutMs?: number;
  platform: HostPlatform;
}

export class CliAccountNameAdapter implements AccountNamePort {
  public constructor(private readonly options: CliAccountNameOptions) {}

  public async read(): Promise<string | null> {
    return (await this.readFullName()) ?? this.readUserName();
  }

  private async readFullName(): Promise<string | null> {
    if (!ID_READS_FULL_NAME[this.options.platform]) {
      return null;
    }
    try {
      const { exit, output } = await this.options.processes.readOutput({
        owner: { kind: "account-name", id: "full-name" },
        command: ID,
        args: ["-F"],
        cwd: "/",
        timeoutMs: this.options.timeoutMs ?? READ_TIMEOUT_MS,
      });
      const name = output.trim();
      if (exit.code === 0 && name !== "") {
        return name;
      }
      this.options.logger.warn("the account name could not be read", {
        code: exit.code,
        signal: exit.signal,
      });
      return null;
    } catch (error) {
      this.options.logger.warn("the account name could not be read", {
        err: error,
      });
      return null;
    }
  }

  private readUserName(): string | null {
    try {
      const name = (this.options.userName ?? (() => userInfo().username))();
      return name.trim() === "" ? null : name.trim();
    } catch (error) {
      this.options.logger.warn("the user name could not be read", {
        err: error,
      });
      return null;
    }
  }
}
