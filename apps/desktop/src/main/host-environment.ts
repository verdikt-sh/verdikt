import { join } from "node:path";
import { isatty } from "node:tty";

import { HOST_ENV } from "@repo/host/host-protocol";
import type { App } from "electron";

import { shellEnvironmentMode } from "./shell-environment-mode.js";

export type HostEnvironmentOptions = {
  app: Pick<App, "getPath" | "getVersion">;
  dev: boolean;
  channel: string;
  commandClient: string;
};

const STREAMS = [0, 1, 2];

export function hostEnvironment({
  app,
  dev,
  channel,
  commandClient,
}: HostEnvironmentOptions): Record<string, string> {
  return {
    [HOST_ENV.nodeEnv]: dev ? "development" : "production",
    [HOST_ENV.databasePath]: join(app.getPath("userData"), "app.db"),
    [HOST_ENV.compileCacheDir]: join(app.getPath("userData"), "compile-cache"),
    [HOST_ENV.version]: app.getVersion(),
    [HOST_ENV.channel]: channel,
    [HOST_ENV.logsDir]: app.getPath("logs"),
    [HOST_ENV.agentCommandExecutable]: process.execPath,
    [HOST_ENV.commandClient]: commandClient,
    [HOST_ENV.shellEnvironment]: shellEnvironmentMode({
      requested: process.env[HOST_ENV.shellEnvironment],
      platform: process.platform,
      fromTerminal: STREAMS.some((stream) => isatty(stream)),
    }),
  };
}
