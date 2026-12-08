import type { LoadHourUpload } from "@repo/core/modules/server/adapters/server-api/server-api.port";
import type {
  HttpOutcome,
  HttpSessionKey,
  ServerHttpClient,
} from "@repo/core/modules/server/adapters/server-api/server-http.client";
import { z } from "zod";

const storedSchema = z.object({ stored: z.number().int().min(0) });

export class HttpServerLoadClient {
  public constructor(private readonly http: ServerHttpClient) {}

  public putHours(
    key: HttpSessionKey,
    rows: readonly LoadHourUpload[],
  ): Promise<HttpOutcome<{ stored: number }>> {
    return this.http.call({
      key,
      send: (client, options) =>
        client.load.putHours({ rows: [...rows] }, options),
      schemaOf: () => storedSchema,
    });
  }
}
