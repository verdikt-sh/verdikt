import type { LoggerPort } from "@repo/core/modules/logging/adapters/logger/logger.port";
import { answerOf } from "@repo/core/modules/server/adapters/server-api/http-server-answer.mapper";
import {
  FORBIDDEN_REFUSALS,
  START_SERVER_UPDATE_REFUSALS,
} from "@repo/core/modules/server/adapters/server-api/http-server-api.constants";
import type {
  ForbiddenRefusal,
  ServerAnswer,
  SessionKey,
} from "@repo/core/modules/server/adapters/server-api/server-api.port";
import type { ServerHttpClient } from "@repo/core/modules/server/adapters/server-api/server-http.client";
import type {
  ServerUpdatesPort,
  ServerUpdateStatus,
  StartServerUpdateRefusal,
} from "@repo/core/modules/server/domain/server/server-update.types";
import { serverUpdateSchema } from "@repo/server-contract/server-update.contract";
import { z } from "zod";

export class HttpServerUpdatesClient implements ServerUpdatesPort {
  public constructor(
    private readonly http: ServerHttpClient,
    private readonly logger: Pick<LoggerPort, "warn">,
  ) {}

  public async read(
    key: SessionKey,
  ): Promise<ServerAnswer<ServerUpdateStatus, ForbiddenRefusal>> {
    const outcome = await this.http.call({
      key,
      send: (client, options) => client.serverUpdate.read(undefined, options),
      schemaOf: () => serverUpdateSchema,
    });
    return answerOf(
      {
        procedure: "serverUpdate.read",
        outcome,
        refusals: FORBIDDEN_REFUSALS,
        toValue: (status) => status,
      },
      this.logger,
    );
  }

  public async start(
    key: SessionKey,
    version: string,
  ): Promise<ServerAnswer<null, StartServerUpdateRefusal>> {
    const outcome = await this.http.call({
      key,
      send: (client, options) =>
        client.serverUpdate.start({ version }, options),
      schemaOf: () => z.object({}),
    });
    return answerOf(
      {
        procedure: "serverUpdate.start",
        outcome,
        refusals: START_SERVER_UPDATE_REFUSALS,
        toValue: () => null,
      },
      this.logger,
    );
  }
}
