import type { LoggerPort } from "@repo/core/modules/logging/adapters/logger/logger.port";

import type { UpdateWay } from "~/server-update/domain/server-update.types";
import { MIN_SECRET_LENGTH, UPDATER_PORT } from "~/updater/updater-protocol";

import { CloudRunServerUpdateAdapter } from "./cloud-run-server-update.adapter";
import { ComposeServerUpdateAdapter } from "./compose-server-update.adapter";
import { NoServerUpdateAdapter } from "./no-server-update.adapter";
import type { ServerUpdatePort } from "./server-update.port";

const CHOICE = "VERDIKT_UPDATES";
const UPDATER_SECRET = "VERDIKT_UPDATER_SECRET";
const CLOUD_RUN_SERVICE = "K_SERVICE";
const UPDATER_ORIGIN = `http://updater:${String(UPDATER_PORT)}`;

type ReadSetting = (name: string) => string | null;

type Logger = Pick<LoggerPort, "info" | "warn">;

interface UpdateWayEntry {
  settings: (read: ReadSetting) => Record<string, string>;
  open: (read: ReadSetting, logger: Logger) => ServerUpdatePort;
}

function secretIn(read: ReadSetting): string {
  const secret = read(UPDATER_SECRET);
  if (secret === null || secret.length < MIN_SECRET_LENGTH) {
    throw new Error(
      `${CHOICE} is compose: set ${UPDATER_SECRET} to a secret of ${String(MIN_SECRET_LENGTH)} characters or more, the same for the server and the updater.`,
    );
  }
  return secret;
}

function cloudRunServiceIn(read: ReadSetting): string {
  const service = read(CLOUD_RUN_SERVICE);
  if (service === null) {
    throw new Error(
      `${CHOICE} is cloud-run, but this server does not run on Cloud Run, which sets ${CLOUD_RUN_SERVICE}: unset ${CHOICE}.`,
    );
  }
  return service;
}

const WAYS: Readonly<Record<UpdateWay, UpdateWayEntry>> = {
  none: {
    settings: () => ({}),
    open: () => new NoServerUpdateAdapter(),
  },
  compose: {
    settings: (read) => ({ [UPDATER_SECRET]: secretIn(read) }),
    open: (read, logger) =>
      new ComposeServerUpdateAdapter({
        updaterOrigin: UPDATER_ORIGIN,
        secret: secretIn(read),
        logger,
      }),
  },
  "cloud-run": {
    settings: (read) => ({ [CLOUD_RUN_SERVICE]: cloudRunServiceIn(read) }),
    open: (read, logger) =>
      new CloudRunServerUpdateAdapter({
        service: cloudRunServiceIn(read),
        logger,
      }),
  },
};

function isWay(value: string): value is UpdateWay {
  return Object.hasOwn(WAYS, value);
}

export class UpdateWays {
  public constructor(private readonly read: ReadSetting) {}

  public validSettings(): Record<string, string> {
    const way = this.chosen();
    return { [CHOICE]: way, ...WAYS[way].settings(this.read) };
  }

  public open(logger: Logger): ServerUpdatePort {
    return WAYS[this.chosen()].open(this.read, logger);
  }

  private chosen(): UpdateWay {
    const way = this.read(CHOICE) ?? "none";
    if (!isWay(way)) {
      throw new Error(
        `${CHOICE} is ${way}, which is no way to update the server: set it to ${Object.keys(WAYS).join(", ")}, or leave it empty.`,
      );
    }
    return way;
  }
}
