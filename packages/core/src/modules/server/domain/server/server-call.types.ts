import type { ServerAnswer } from "@repo/core/modules/server/domain/server/server-answer.types";
import type {
  ServerCallOptions,
  ServerSession,
  SessionKey,
} from "@repo/core/modules/server/domain/server/server.types";
import type { Refusals } from "@repo/core/modules/server/domain/services/server-answer/server-answer.domain-service";

export interface OriginCall<Value, Refusal extends string> {
  origin: string;
  send: (origin: string) => Promise<ServerAnswer<Value, Refusal>>;
  refusals: Refusals<Value, Refusal>;
}

export interface ConnectInput {
  server: string;
  email: string;
  password: string;
}

export interface Turn {
  orgId: string;
  session: ServerSession;
  generation: number;
}

export interface OrganisationCallOptions extends ServerCallOptions {
  tellsFailures?: boolean;
}

export interface OrganisationCall<
  Value,
  Refusal extends string,
> extends OrganisationCallOptions {
  orgId: string;
  send: (session: SessionKey) => Promise<ServerAnswer<Value, Refusal>>;
  refusals: Refusals<Value, Refusal>;
}

export interface PortCall<Port, Value, Refusal extends string = never> {
  orgId: string;
  send: (
    port: Port,
    session: SessionKey,
  ) => Promise<ServerAnswer<Value, Refusal>>;
}

export function keyOf({ origin, token }: ServerSession): SessionKey {
  return { origin, token };
}
