import type {
  PullResult,
  PullWindow,
  PushAnswer,
  PushBatch,
} from "@repo/core/modules/server/adapters/server-api/server-api.port";
import type {
  HttpOutcome,
  HttpSessionKey,
  ServerHttpClient,
} from "@repo/core/modules/server/adapters/server-api/server-http.client";
import { z } from "zod";

const OUT_OF_ORDER = "SYNC.MUTATION_OUT_OF_ORDER";

const outOfOrderSchema = z.object({ lastMutationId: z.number().int() });

export class HttpServerSyncClient {
  public constructor(private readonly http: ServerHttpClient) {}

  public async push(
    key: HttpSessionKey,
    batch: PushBatch,
  ): Promise<HttpOutcome<PushAnswer>> {
    const outcome = await this.http.push(key, {
      clientId: batch.clientId,
      mutations: batch.mutations.map(({ id, name, args }) => ({
        id,
        name,
        args: { ...args },
      })),
    });
    if (outcome.kind === "error" && outcome.code === OUT_OF_ORDER) {
      const known = outOfOrderSchema.safeParse(outcome.data);
      if (known.success) {
        return {
          kind: "answered",
          value: {
            kind: "out-of-order",
            lastMutationId: known.data.lastMutationId,
          },
        };
      }
    }
    if (outcome.kind !== "answered") {
      return outcome;
    }
    const { lastMutationId, results, reached } = outcome.value;
    return {
      kind: "answered",
      value: {
        kind: "pushed",
        lastMutationId,
        reached,
        results: results.map(({ id, status, code }) => ({
          id,
          outcome: status,
          code,
        })),
      },
    };
  }

  public pull(
    key: HttpSessionKey,
    window: PullWindow,
  ): Promise<HttpOutcome<PullResult>> {
    return this.http.pull(key, window);
  }
}
