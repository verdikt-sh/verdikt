import type { LogFields, Logger } from "@repo/logging/logger";
import type { Logger as UpdaterLogger } from "electron-updater";

export type DownloaderLogger = Pick<
  Logger,
  "debug" | "info" | "warn" | "error"
>;

function logged(value: unknown): [string, LogFields] {
  if (value instanceof Error) {
    return [value.message, { err: value }];
  }
  if (typeof value === "string") {
    return [value, {}];
  }
  try {
    return [String(value), {}];
  } catch {
    return ["[UNREADABLE]", {}];
  }
}

export function updaterLogger(logger: DownloaderLogger): UpdaterLogger {
  return {
    debug: (message: unknown) => {
      logger.debug(...logged(message));
    },
    info: (message?: unknown) => {
      logger.info(...logged(message));
    },
    warn: (message?: unknown) => {
      logger.warn(...logged(message));
    },
    error: (message?: unknown) => {
      logger.error(...logged(message));
    },
  };
}
