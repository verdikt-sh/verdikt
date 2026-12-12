import type { IncomingMessage, ServerResponse } from "node:http";

import type { CommandBus, QueryBus } from "@nestjs/cqrs";
import type { AnyContractRouter } from "@orpc/contract";
import { OpenAPIHandler } from "@orpc/openapi/node";
import { ORPCError, type Router, onError } from "@orpc/server";
import { BodyLimitPlugin } from "@orpc/server/node";
import { ResponseHeadersPlugin } from "@orpc/server/plugins";
import type { LoggingService } from "@repo/core/modules/logging/logging.service";
import { DOCUMENT_UPLOAD_CEILING_BYTES } from "@repo/server-contract/document-path";
import { SERVER_API_PREFIX } from "@repo/server-contract/index";

import { ClientAddress } from "~/access/client-address";
import type { ViewerResolver } from "~/access/viewer";
import type {
  AccessDecider,
  MigrationGate,
  ServerContext,
} from "~/rpc/server.context";

export interface ServerRpcHandlerOptions {
  router: Router<AnyContractRouter, ServerContext>;
  queryBus: QueryBus;
  commandBus: CommandBus;
  migrations: MigrationGate;
  access: AccessDecider;
  viewers: ViewerResolver;
  rateLimiter: ServerContext["rateLimiter"];
  logger: LoggingService;
}

const COOKIE_HEADER = "cookie";

function headersOf(request: IncomingMessage): Headers {
  const headers = new Headers();
  for (const [name, value] of Object.entries(request.headers)) {
    if (name === COOKIE_HEADER) {
      continue;
    }
    for (const entry of Array.isArray(value) ? value : [value]) {
      if (entry !== undefined) {
        headers.append(name, entry);
      }
    }
  }
  return headers;
}

export class ServerRpcHandler {
  private readonly handler: OpenAPIHandler<ServerContext>;

  public constructor(private readonly options: ServerRpcHandlerOptions) {
    this.handler = new OpenAPIHandler(options.router, {
      plugins: [
        new ResponseHeadersPlugin(),
        new BodyLimitPlugin({ maxBodySize: DOCUMENT_UPLOAD_CEILING_BYTES }),
      ],
      interceptors: [
        onError((error) => {
          if (!(error instanceof ORPCError) || error.status >= 500) {
            options.logger.error("server procedure failed", { err: error });
          }
        }),
      ],
    });
  }

  public async handle(
    request: IncomingMessage,
    response: ServerResponse,
  ): Promise<boolean> {
    const { queryBus, commandBus, migrations, access, viewers, rateLimiter } =
      this.options;
    const { matched } = await this.handler.handle(request, response, {
      prefix: SERVER_API_PREFIX,
      context: {
        queryBus,
        commandBus,
        migrations,
        access,
        viewers,
        rateLimiter,
        headers: headersOf(request),
        clientIp: ClientAddress.of(request),
      },
    });
    return matched;
  }
}
