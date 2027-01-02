import type { CommandBus, QueryBus } from "@nestjs/cqrs";
import type { ResponseHeadersPluginContext } from "@orpc/server/plugins";
import type { DatabaseService } from "@repo/core/modules/database/database.service";

import type { ViewerResolver } from "~/access/viewer";
import type { AccessDecider, Admission, MigrationGate } from "~/rpc/admission";
import type { RateLimiter } from "~/rpc/rate-limiter";

export type ServerContext = ResponseHeadersPluginContext & {
  queryBus: QueryBus;
  commandBus: CommandBus;
  migrations: MigrationGate;
  slowReads: Pick<DatabaseService, "inSlowLane">;
  access: AccessDecider;
  viewers: ViewerResolver;
  rateLimiter: Pick<RateLimiter, "take">;
  headers: Headers;
  clientIp: string;
  admission: Admission;
};
