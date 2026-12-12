import type { Logger } from "@repo/logging/logger";
import { ACTIVITY_PREFIX } from "@repo/sdk/electron-bridge";
import type {
  WebContents,
  WebContentsConsoleMessageEventParams,
} from "electron";

export const RENDERER_MESSAGE_MAX_LENGTH = 2000;
export const RENDERER_MESSAGE_BURST = 20;
export const RENDERER_MESSAGE_WINDOW_MS = 10_000;
const ACTIVITY_NAME_MAX_LENGTH = 200;
const ERR_ABORTED = -3;

type ConsoleMessage = Pick<
  WebContentsConsoleMessageEventParams,
  "level" | "message" | "lineNumber" | "sourceId"
>;

const LEVELS = {
  debug: "debug",
  info: "info",
  warning: "warn",
  error: "error",
} as const satisfies Record<ConsoleMessage["level"], keyof Logger>;

export type RendererLogOptions = {
  logger: Logger;
  verbose: boolean;
  now: () => number;
};

type Activity = { kind: string; name: string };

function activityIn(message: string): Activity | null {
  if (!message.startsWith(ACTIVITY_PREFIX)) {
    return null;
  }
  try {
    const read: unknown = JSON.parse(message.slice(ACTIVITY_PREFIX.length));
    const kind: unknown = Reflect.get(Object(read), "kind");
    const name: unknown = Reflect.get(Object(read), "name");
    return typeof kind === "string" && typeof name === "string"
      ? { kind, name }
      : null;
  } catch {
    return null;
  }
}

class BurstLimit {
  private windowStart = Number.NEGATIVE_INFINITY;
  private count = 0;
  private dropped = 0;

  public constructor(private readonly options: RendererLogOptions) {}

  public admits(what: string): boolean {
    const { logger, now } = this.options;
    const time = now();
    if (time - this.windowStart >= RENDERER_MESSAGE_WINDOW_MS) {
      if (this.dropped > 0) {
        logger.warn(`${what} dropped`, { dropped: this.dropped });
      }
      this.windowStart = time;
      this.count = 0;
      this.dropped = 0;
    }
    if (this.count >= RENDERER_MESSAGE_BURST) {
      this.dropped += 1;
      return false;
    }
    this.count += 1;
    return true;
  }
}

class RendererConsole {
  private readonly messages: BurstLimit;
  private readonly activities: BurstLimit;

  public constructor(private readonly options: RendererLogOptions) {
    this.messages = new BurstLimit(options);
    this.activities = new BurstLimit(options);
  }

  public write({ level, message, lineNumber, sourceId }: ConsoleMessage): void {
    const { logger, verbose } = this.options;
    const activity = activityIn(message);
    if (activity !== null) {
      if (this.activities.admits("renderer activities")) {
        logger.info("activity", {
          kind: activity.kind,
          name: activity.name.slice(0, ACTIVITY_NAME_MAX_LENGTH),
        });
      }
      return;
    }
    if (!verbose && level !== "warning" && level !== "error") {
      return;
    }
    if (!this.messages.admits("renderer messages")) {
      return;
    }
    logger[LEVELS[level]](message.slice(0, RENDERER_MESSAGE_MAX_LENGTH), {
      source: sourceId,
      line: lineNumber,
    });
  }
}

export function captureRendererLogs(
  contents: WebContents,
  options: RendererLogOptions,
): void {
  const { logger } = options;
  const rendererConsole = new RendererConsole(options);
  contents.on("console-message", (details) => rendererConsole.write(details));
  contents.on("render-process-gone", (_event, { reason, exitCode }) => {
    logger.error("renderer process gone", { reason, exitCode });
  });
  contents.on("preload-error", (_event, preloadPath, error) => {
    logger.error("preload script failed", { preloadPath, err: error });
  });
  contents.on("unresponsive", () => logger.warn("renderer unresponsive"));
  contents.on("responsive", () => logger.info("renderer responsive again"));
  contents.on(
    "did-fail-load",
    (_event, errorCode, errorDescription, url, isMainFrame) => {
      if (errorCode === ERR_ABORTED) {
        return;
      }
      logger.error("page failed to load", {
        errorCode,
        errorDescription,
        url,
        isMainFrame,
      });
    },
  );
}
