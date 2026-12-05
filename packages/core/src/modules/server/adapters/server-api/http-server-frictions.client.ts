import type {
  FrictionsStored,
  FrictionUpload,
} from "@repo/core/modules/server/adapters/server-api/server-api.port";
import type {
  HttpOutcome,
  HttpSessionKey,
  ServerHttpClient,
} from "@repo/core/modules/server/adapters/server-api/server-http.client";
import { z } from "zod";

const storedSchema = z.object({ stored: z.number().int().min(0) }).loose();

export class HttpServerFrictionsClient {
  public constructor(private readonly http: ServerHttpClient) {}

  public report(
    key: HttpSessionKey,
    frictions: readonly FrictionUpload[],
  ): Promise<HttpOutcome<FrictionsStored>> {
    return this.http.call({
      key,
      send: (client, options) =>
        client.frictions.report({ frictions: [...frictions] }, options),
      schemaOf: () => storedSchema,
    });
  }
}
