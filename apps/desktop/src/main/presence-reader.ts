import type { HostPresence } from "@repo/host/host-protocol";
import type { Logger } from "@repo/logging/logger";
import type { PowerMonitor } from "electron";

import type { HostSupervisor } from "./host-supervisor.js";

const IDLE_THRESHOLD_S = 60;
const SECOND_MS = 1000;

type PresenceHost = Pick<
  HostSupervisor,
  "onLookPresence" | "onReady" | "presenceSeen"
>;

export type PresenceReaderOptions = {
  monitor: Pick<PowerMonitor, "getSystemIdleState" | "getSystemIdleTime">;
  logger: Pick<Logger, "warn">;
};

export class PresenceReader {
  public constructor(private readonly options: PresenceReaderOptions) {}

  public listen(host: PresenceHost): void {
    host.onReady(() => {
      this.look();
    });
    host.onLookPresence((requestId) => {
      host.presenceSeen(requestId, this.look());
    });
  }

  public look(): HostPresence | null {
    const { monitor, logger } = this.options;
    try {
      const state = monitor.getSystemIdleState(IDLE_THRESHOLD_S);
      const idleMs = monitor.getSystemIdleTime() * SECOND_MS;
      return state === "unknown"
        ? null
        : { isLocked: state === "locked", idleMs };
    } catch (error) {
      logger.warn("whether the user is at this computer could not be read", {
        err: error,
      });
      return null;
    }
  }
}
