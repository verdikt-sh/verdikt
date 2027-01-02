import { ORPCError } from "@orpc/server";
import type {
  ServerAnswer,
  SessionKey,
} from "@repo/core/modules/server/adapters/server-api/server-api.port";

export interface StubContext {
  token: string | null;
  origin: string;
}

type Failure = Exclude<ServerAnswer<unknown, string>, { ok: true }>;

function failed(failure: Failure): never {
  if (failure.failure === "unauthorized") {
    throw new ORPCError("AUTH.UNAUTHORIZED", { status: 401 });
  }
  if (failure.failure !== "refused") {
    throw new ORPCError("SERVER.MIGRATING", {
      status: 503,
      data: { retryAfterSeconds: 2 },
    });
  }
  if (failure.reason === "busy") {
    throw new ORPCError("SERVER.RATE_LIMITED", {
      status: 429,
      data: { retryAfterSeconds: 2 },
    });
  }
  throw new ORPCError("STUB.REFUSED", { status: 400 });
}

export function valueOf<Value>(answer: ServerAnswer<Value, string>): Value {
  if (!answer.ok) {
    failed(answer);
  }
  return answer.value;
}

export function refusedAs(
  answer: ServerAnswer<unknown, string>,
  reason: string,
): boolean {
  return !answer.ok && answer.failure === "refused" && answer.reason === reason;
}

type Refusing = Partial<Record<string, () => Error>>;

export function refusedOr<Value>(
  answer: ServerAnswer<Value, string>,
  refusals: Refusing,
): Value {
  const refusal =
    !answer.ok && answer.failure === "refused"
      ? (refusals[answer.reason] ?? null)
      : null;
  if (refusal !== null) {
    throw refusal();
  }
  return valueOf(answer);
}

export function keyOf(context: StubContext): SessionKey {
  return { origin: context.origin, token: context.token ?? "" };
}

export function notCalled(): never {
  throw new ORPCError("STUB.NOT_CALLED", { status: 501 });
}
