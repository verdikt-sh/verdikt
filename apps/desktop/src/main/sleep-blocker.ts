import type { Logger } from "@repo/logging/logger";
import type { PowerSaveBlocker } from "electron";

import type { HostSupervisor } from "./host-supervisor.js";

const KEEPS_RUNNING = "prevent-app-suspension";

export type SleepBlockerOptions = {
  blocker: Pick<PowerSaveBlocker, "start" | "stop">;
  logger: Pick<Logger, "info">;
};

export class SleepBlocker {
  private held: number | null = null;

  public constructor(private readonly options: SleepBlockerOptions) {}

  public listen(
    host: Pick<HostSupervisor, "onExit" | "onKeepAwake" | "onLost">,
  ): void {
    host.onKeepAwake((isAwake) => {
      if (isAwake) {
        this.hold();
      } else {
        this.release();
      }
    });
    host.onExit(() => {
      this.release();
    });
    host.onLost(() => {
      this.release();
    });
  }

  public hold(): void {
    if (this.held !== null) {
      return;
    }
    this.held = this.options.blocker.start(KEEPS_RUNNING);
    this.options.logger.info("the computer is kept awake");
  }

  public release(): void {
    if (this.held === null) {
      return;
    }
    const { held } = this;
    this.held = null;
    this.options.blocker.stop(held);
    this.options.logger.info("the computer may sleep again");
  }
}
