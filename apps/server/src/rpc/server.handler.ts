import type { IncomingMessage, ServerResponse } from "node:http";

import type { CommandBus, QueryBus } from "@nestjs/cqrs";
import type { AnyContractRouter } from "@orpc/contract";
import { OpenAPIHandler } from "@orpc/openapi/node";
import { StandardOpenAPIMatcher } from "@orpc/openapi/standard";
import { ORPCError, type Router, onError } from "@orpc/server";
import { ResponseHeadersPlugin } from "@orpc/server/plugins";
import type { StandardHandlerInterceptorOptions } from "@orpc/server/standard";
import type { LoggingService } from "@repo/core/modules/logging/logging.service";
import { SERVER_API_PREFIX } from "@repo/server-contract/index";

import { ClientAddress } from "~/access/client-address";
import { ProcedureDeclaration } from "~/access/procedure-declaration";
import type { ViewerResolver } from "~/access/viewer";
import {
  type AccessDecider,
  Admission,
  type MigrationGate,
} from "~/rpc/admission";
import { AnswerCompression } from "~/rpc/answer-compression";
import { RequestBodyLimit } from "~/rpc/request-body-limit";
import type { ServerContext } from "~/rpc/server.context";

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

type HandlerContext = ServerContext & { bodyLimit: RequestBodyLimit };

export class ServerRpcHandler {
  private readonly handler: OpenAPIHandler<HandlerContext>;

  private readonly procedures = new StandardOpenAPIMatcher();

  private readonly compression = new AnswerCompression();

  public constructor(private readonly options: ServerRpcHandlerOptions) {
    this.procedures.init(options.router);
    this.handler = new OpenAPIHandler<HandlerContext>(options.router, {
      plugins: [new ResponseHeadersPlugin()],
      interceptors: [
        onError((error) => {
          if (!(error instanceof ORPCError) || error.status >= 500) {
            options.logger.error("server procedure failed", { err: error });
          }
        }),
        async (call) => {
          const procedure = await this.admitBeforeReading(call);
          const answer = await call.next();
          if (!answer.matched || procedure === null) {
            return answer;
          }
          return {
            ...answer,
            response: await this.compression.apply({
              procedure,
              acceptEncoding: call.context.headers.get("accept-encoding"),
              response: answer.response,
            }),
          };
        },
      ],
    });
  }

  public async handle(
    request: IncomingMessage,
    response: ServerResponse,
  ): Promise<boolean> {
    const { queryBus, commandBus, migrations, access, viewers, rateLimiter } =
      this.options;
    const bodyLimit = new RequestBodyLimit(request, response);
    try {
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
          admission: new Admission(),
          bodyLimit,
        },
      });
      return matched;
    } finally {
      bodyLimit.release();
    }
  }

  private async admitBeforeReading({
    request,
    context,
    prefix,
  }: StandardHandlerInterceptorOptions<HandlerContext>): Promise<
    readonly string[] | null
  > {
    const pathname =
      prefix === undefined
        ? request.url.pathname
        : request.url.pathname.replace(prefix, "");
    const match = await this.procedures.match(
      request.method,
      `/${pathname.replace(/^\/|\/$/gu, "")}`,
    );
    if (match === undefined) {
      return null;
    }
    const declaration = new ProcedureDeclaration(match.procedure);
    try {
      await context.admission.admit(context, match.procedure);
    } catch (refusal) {
      context.bodyLimit.leaveUnread();
      throw await declaration.asDeclared(refusal);
    }
    context.bodyLimit.limitTo(declaration.bodyLimitBytes);
    return match.path;
  }
}
