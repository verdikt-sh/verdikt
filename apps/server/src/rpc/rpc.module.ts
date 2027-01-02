import { Module } from "@nestjs/common";
import { CommandBus, QueryBus } from "@nestjs/cqrs";
import { ClockService } from "@repo/core/modules/clock/clock.service";
import { DatabaseService } from "@repo/core/modules/database/database.service";
import { LoggingService } from "@repo/core/modules/logging/logging.service";

import { AccessModule } from "~/access/access.module";
import { AccessService } from "~/access/access.service";
import { AuthModule } from "~/auth/auth.module";
import { AuthService } from "~/auth/auth.service";
import { LINK_RATE_LIMIT } from "~/rpc/rate-limit.middleware";
import { RateLimiter } from "~/rpc/rate-limiter";
import { RpcMiddleware } from "~/rpc/rpc.middleware";
import { ServerRpcHandler } from "~/rpc/server.handler";
import { serverRouter } from "~/rpc/server.router";

@Module({
  imports: [AccessModule, AuthModule],
  providers: [
    {
      provide: ServerRpcHandler,
      useFactory: (
        queryBus: QueryBus,
        commandBus: CommandBus,
        database: DatabaseService,
        access: AccessService,
        auth: AuthService,
        clock: ClockService,
        logger: LoggingService,
      ) =>
        new ServerRpcHandler({
          router: serverRouter,
          queryBus,
          commandBus,
          migrations: database,
          slowReads: database,
          access,
          viewers: auth,
          rateLimiter: new RateLimiter(LINK_RATE_LIMIT, () =>
            clock.now().getTime(),
          ),
          logger,
        }),
      inject: [
        QueryBus,
        CommandBus,
        DatabaseService,
        AccessService,
        AuthService,
        ClockService,
        LoggingService,
      ],
    },
    RpcMiddleware,
  ],
  exports: [RpcMiddleware],
})
export class RpcModule {}
