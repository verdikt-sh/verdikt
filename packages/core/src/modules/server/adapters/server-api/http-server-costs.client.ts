import type { LoggerPort } from "@repo/core/modules/logging/adapters/logger/logger.port";
import { answerOf } from "@repo/core/modules/server/adapters/server-api/http-server-answer.mapper";
import type {
  ServerAnswer,
  SessionKey,
} from "@repo/core/modules/server/adapters/server-api/server-api.port";
import type {
  HttpOutcome,
  ServerHttpClient,
} from "@repo/core/modules/server/adapters/server-api/server-http.client";
import type {
  AppendCostsInput,
  CostsAppended,
  CostsForgotten,
  ForgetCostsInput,
  PullCostsInput,
  PulledCosts,
  ServerCosts,
} from "@repo/core/modules/server/domain/server/server-costs.types";
import { z } from "zod";

const amountSchema = z.number().int().min(0);

const appendedSchema = z.object({
  slots: amountSchema,
  sessions: amountSchema,
});

const forgottenSchema = z.object({ tasks: amountSchema });

const slotSchema = z.object({
  id: z.string(),
  memberId: z.string(),
  slotAt: z.iso.datetime(),
  taskId: z.string(),
  sessionId: z.string(),
  runId: z.string().nullable(),
  stepSeq: amountSchema.nullable(),
  attempt: amountSchema.nullable(),
  flow: z.string().nullable(),
  flowPersonal: z.boolean(),
  step: z.string().nullable(),
  skill: z.string().nullable(),
  skillPersonal: z.boolean(),
  agent: z.string(),
  model: z.string(),
  inputTokens: amountSchema,
  cacheReadTokens: amountSchema,
  cacheWriteShortTokens: amountSchema,
  cacheWriteLongTokens: amountSchema,
  outputTokens: amountSchema,
  webSearches: amountSchema,
  replies: amountSchema,
  usdNanos: amountSchema,
  unpricedReplies: amountSchema,
});

const sessionSchema = z.object({
  sessionId: z.string(),
  memberId: z.string(),
  taskId: z.string(),
  agent: z.string(),
  title: z.string().nullable(),
  gaps: z.array(
    z.object({
      reason: z.string(),
      missing: z.enum(["all", "part"]).catch("part"),
      from: z.iso.datetime(),
      to: z.iso.datetime(),
    }),
  ),
});

const pulledSchema = z.object({
  who: z.enum(["me", "everyone"]).catch("me"),
  forgotten: z.array(z.object({ memberId: z.string(), taskId: z.string() })),
  slots: z.array(slotSchema),
  sessions: z.array(sessionSchema),
  cursor: amountSchema,
  more: z.boolean(),
});

export class HttpServerCostsClient implements ServerCosts {
  public constructor(
    private readonly http: ServerHttpClient,
    private readonly logger: Pick<LoggerPort, "warn">,
  ) {}

  public async append(
    key: SessionKey,
    costs: AppendCostsInput,
  ): Promise<ServerAnswer<CostsAppended>> {
    const outcome = await this.http.call({
      key,
      send: (client, options) => client.costs.append(costs, options),
      schemaOf: () => appendedSchema,
    });
    return this.answer("costs.append", outcome);
  }

  public async forget(
    key: SessionKey,
    costs: ForgetCostsInput,
  ): Promise<ServerAnswer<CostsForgotten>> {
    const outcome = await this.http.call({
      key,
      send: (client, options) => client.costs.forget(costs, options),
      schemaOf: () => forgottenSchema,
    });
    return this.answer("costs.forget", outcome);
  }

  public async pull(
    key: SessionKey,
    window: PullCostsInput,
  ): Promise<ServerAnswer<PulledCosts>> {
    const outcome = await this.http.call({
      key,
      send: (client, options) => client.costs.pull(window, options),
      schemaOf: () => pulledSchema,
    });
    return this.answer("costs.pull", outcome);
  }

  private answer<Value>(
    procedure: string,
    outcome: HttpOutcome<Value>,
  ): ServerAnswer<Value> {
    return answerOf(
      { procedure, outcome, refusals: [], toValue: (value) => value },
      this.logger,
    );
  }
}
