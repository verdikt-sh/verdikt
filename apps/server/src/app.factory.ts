import type { INestApplicationContext } from "@nestjs/common";
import { NestFactory } from "@nestjs/core";
import type { NestExpressApplication } from "@nestjs/platform-express";
import { CoreConfigService } from "@repo/core/modules/config/config.service";
import { LoggingService } from "@repo/core/modules/logging/logging.service";
import { serverContract } from "@repo/server-contract/index";
import { POKE_PING_INTERVAL_MS } from "@repo/server-contract/sync-poke";

import { AccessService } from "~/access/access.service";
import { AppModule, STDERR, STDOUT } from "~/app.module";
import { SignInMiddleware } from "~/auth/sign-in.middleware";
import { HttpLoggerMiddleware } from "~/http-logging/http-logger.middleware";
import { UntrustedProxyMiddleware } from "~/http-logging/untrusted-proxy.middleware";
import { RpcMiddleware } from "~/rpc/rpc.middleware";
import { PokeUpgradeMiddleware } from "~/sync/poke/poke-upgrade.middleware";
import { SyncService } from "~/sync/sync.service";

export interface CreateAppOptions {
  pokePingIntervalMs?: number;
}

export async function createApp(
  options: CreateAppOptions = {},
): Promise<NestExpressApplication> {
  const app = await NestFactory.create<NestExpressApplication>(
    AppModule.forRoot({ logTo: STDOUT }),
    {
      bufferLogs: true,
      forceCloseConnections: true,
    },
  );

  app.useLogger(app.get(LoggingService).nestLogger());
  app.flushLogs();
  app.enableShutdownHooks();
  app.set("trust proxy", app.get(CoreConfigService).getTrustedProxies());
  app.get(AccessService).assertDeclared(serverContract);

  const httpLogger = app.get(HttpLoggerMiddleware);
  const untrustedProxy = app.get(UntrustedProxyMiddleware);
  const signIn = app.get(SignInMiddleware);
  const rpc = app.get(RpcMiddleware);
  const pokeUpgrade = app.get(PokeUpgradeMiddleware);
  app.use(httpLogger.use.bind(httpLogger));
  app.use(untrustedProxy.use.bind(untrustedProxy));
  app.use(pokeUpgrade.use.bind(pokeUpgrade));
  app.use(signIn.use.bind(signIn));
  app.use(rpc.use.bind(rpc));
  app.get(SyncService).attachPoke({
    server: app.getHttpServer(),
    pingIntervalMs: options.pokePingIntervalMs ?? POKE_PING_INTERVAL_MS,
  });

  return app;
}

export async function createCli(): Promise<INestApplicationContext> {
  const app = await NestFactory.createApplicationContext(
    AppModule.forRoot({ logTo: STDERR }),
    { logger: false, abortOnError: false },
  );
  app.useLogger(app.get(LoggingService).nestLogger());
  return app;
}
