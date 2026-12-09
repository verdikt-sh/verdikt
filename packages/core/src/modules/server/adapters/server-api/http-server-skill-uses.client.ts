import type {
  HttpOutcome,
  HttpSessionKey,
  ServerHttpClient,
} from "@repo/core/modules/server/adapters/server-api/server-http.client";
import type { SharedSkillUse } from "@repo/server-contract/shared-skill-use";
import { z } from "zod";

const storedSchema = z.object({ stored: z.number().int().min(0) });

export class HttpServerSkillUsesClient {
  public constructor(private readonly http: ServerHttpClient) {}

  public append(
    key: HttpSessionKey,
    uses: readonly SharedSkillUse[],
  ): Promise<HttpOutcome<{ stored: number }>> {
    return this.http.call({
      key,
      send: (client, options) =>
        client.skillUses.append({ uses: [...uses] }, options),
      schemaOf: () => storedSchema,
    });
  }
}
