import type { LoggerPort } from "@repo/core/modules/logging/adapters/logger/logger.port";
import {
  BUSY,
  MIGRATING,
  type RefusalRule,
  SERVER_ERROR_STATUS,
  UNAUTHORIZED_STATUS,
} from "@repo/core/modules/server/adapters/server-api/http-server-api.constants";
import type { ServerAnswer } from "@repo/core/modules/server/adapters/server-api/server-api.port";
import type { HttpOutcome } from "@repo/core/modules/server/adapters/server-api/server-http.client";
import { z } from "zod";

const retryLaterSchema = z.object({
  retryAfterSeconds: z.number().int().min(0),
});

const MS_PER_SECOND = 1_000;

const UNREACHABLE = { ok: false, failure: "unreachable" } as const;

const UNAUTHORIZED = { ok: false, failure: "unauthorized" } as const;

export interface Translation<Payload, Value, Refusal extends string> {
  procedure: string;
  outcome: HttpOutcome<Payload>;
  refusals: readonly RefusalRule<Refusal>[];
  toValue: (payload: Payload) => Value;
}

export function answerOf<Payload, Value, Refusal extends string = never>(
  {
    procedure,
    outcome,
    refusals,
    toValue,
  }: Translation<Payload, Value, Refusal>,
  logger: Pick<LoggerPort, "warn">,
): ServerAnswer<Value, Refusal> {
  if (outcome.kind === "answered") {
    return { ok: true, value: toValue(outcome.value) };
  }
  if (outcome.kind === "lost") {
    if (outcome.cause === "unreadable") {
      logger.warn("the server answered what the app cannot read", {
        procedure,
      });
    }
    return UNREACHABLE;
  }
  const { status, code, data } = outcome;
  const refusal =
    refusals.find(({ when }) => when === code || when === status) ?? null;
  if (refusal !== null) {
    if ("log" in refusal) {
      logger.warn("the server gave an answer the app does not expect", {
        procedure,
        status,
        code,
      });
    }
    return { ok: false, failure: "refused", reason: refusal.reason };
  }
  if (status === BUSY.when) {
    const retryLater = retryLaterSchema.safeParse(data);
    return {
      ok: false,
      failure: "refused",
      reason: BUSY.reason,
      retryAfterMs: retryLater.success
        ? retryLater.data.retryAfterSeconds * MS_PER_SECOND
        : null,
    };
  }
  if (status === UNAUTHORIZED_STATUS) {
    return UNAUTHORIZED;
  }
  if (status < SERVER_ERROR_STATUS || code !== MIGRATING) {
    logger.warn("the server gave an answer the app does not expect", {
      procedure,
      status,
      code,
    });
  }
  return UNREACHABLE;
}
