import type {
  ServerAnswer,
  SessionKey,
} from "@repo/core/modules/server/adapters/server-api/server-api.port";
import type { ServerSession } from "@repo/core/modules/server/domain/server/server.types";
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

export interface OrganisationCall<Value, Refusal extends string> {
  orgId: string;
  send: (session: SessionKey) => Promise<ServerAnswer<Value, Refusal>>;
  refusals: Refusals<Value, Refusal>;
}
