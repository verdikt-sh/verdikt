import type { LoggerPort } from "@repo/core/modules/logging/adapters/logger/logger.port";
import { answerOf } from "@repo/core/modules/server/adapters/server-api/http-server-answer.mapper";
import type {
  LoadHoursStored,
  LoadHourUpload,
  ServerAnswer,
  ServerLoadPort,
  SessionKey,
} from "@repo/core/modules/server/adapters/server-api/server-api.port";
import type { ServerHttpClient } from "@repo/core/modules/server/adapters/server-api/server-http.client";
import { z } from "zod";

const storedSchema = z.object({ stored: z.number().int().min(0) });

export class HttpServerLoadClient implements ServerLoadPort {
  public constructor(
    private readonly http: ServerHttpClient,
    private readonly logger: Pick<LoggerPort, "warn">,
  ) {}

  public async putHours(
    key: SessionKey,
    rows: readonly LoadHourUpload[],
  ): Promise<ServerAnswer<LoadHoursStored>> {
    const outcome = await this.http.call({
      key,
      send: (client, options) =>
        client.load.putHours({ rows: [...rows] }, options),
      schemaOf: () => storedSchema,
    });
    return answerOf(
      {
        procedure: "load.putHours",
        outcome,
        refusals: [],
        toValue: (stored) => stored,
      },
      this.logger,
    );
  }

  public async share(
    key: SessionKey,
    shares: boolean,
  ): Promise<ServerAnswer<null>> {
    const outcome = await this.http.call({
      key,
      send: (client, options) => client.load.share({ shares }, options),
      schemaOf: () => z.object({}),
    });
    return answerOf(
      {
        procedure: "load.share",
        outcome,
        refusals: [],
        toValue: () => null,
      },
      this.logger,
    );
  }
}
