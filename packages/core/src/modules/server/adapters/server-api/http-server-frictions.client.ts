import type { LoggerPort } from "@repo/core/modules/logging/adapters/logger/logger.port";
import { answerOf } from "@repo/core/modules/server/adapters/server-api/http-server-answer.mapper";
import { PUT_FRICTIONS_REFUSALS } from "@repo/core/modules/server/adapters/server-api/http-server-api.constants";
import type {
  FrictionsStored,
  FrictionUpload,
  PutFrictionsRefusal,
  ServerAnswer,
  ServerFrictionsPort,
  SessionKey,
} from "@repo/core/modules/server/adapters/server-api/server-api.port";
import type { ServerHttpClient } from "@repo/core/modules/server/adapters/server-api/server-http.client";
import { z } from "zod";

const storedSchema = z.object({ stored: z.number().int().min(0) }).loose();

export class HttpServerFrictionsClient implements ServerFrictionsPort {
  public constructor(
    private readonly http: ServerHttpClient,
    private readonly logger: Pick<LoggerPort, "warn">,
  ) {}

  public async report(
    key: SessionKey,
    frictions: readonly FrictionUpload[],
  ): Promise<ServerAnswer<FrictionsStored, PutFrictionsRefusal>> {
    const outcome = await this.http.call({
      key,
      send: (client, options) =>
        client.frictions.report({ frictions: [...frictions] }, options),
      schemaOf: () => storedSchema,
    });
    return answerOf(
      {
        procedure: "frictions.report",
        outcome,
        refusals: PUT_FRICTIONS_REFUSALS,
        toValue: ({ stored }) => ({ stored }),
      },
      this.logger,
    );
  }
}
