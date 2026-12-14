import type { NestExpressApplication } from "@nestjs/platform-express";
import type { LoggingService } from "@repo/core/modules/logging/logging.service";
import { vi } from "vitest";

export interface Running {
  app: NestExpressApplication;
  baseUrl: string;
}

export interface Opened extends Running {
  startUp: () => Promise<void>;
  logger: LoggingService;
}

export async function openServer(): Promise<Opened> {
  vi.resetModules();
  const { createApp } = await import("~/app.factory");
  const { StartupService } = await import("~/startup/startup.service");
  const { LoggingService: Logging } =
    await import("@repo/core/modules/logging/logging.service");
  const app = await createApp();
  await app.listen(0, "127.0.0.1");
  return {
    app,
    baseUrl: await app.getUrl(),
    startUp: () => app.get(StartupService).run(),
    logger: app.get(Logging),
  };
}

export async function startServer(): Promise<Running> {
  const { app, baseUrl, startUp } = await openServer();
  await startUp();
  return { app, baseUrl };
}
