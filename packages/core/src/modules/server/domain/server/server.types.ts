import type { DocumentSettings } from "@repo/core/libs/document-kind/document-kind";
import type { ServerRole } from "@repo/core/modules/server/domain/server/server.catalog";

export interface ProtocolFloor {
  protocol: number;
  release: string;
}

export interface ServerCompatibility {
  release: string;
  protocol: number;
  appFloor: ProtocolFloor;
  features: string[];
}

export interface AppCompatibility {
  release: string;
  protocol: number;
  serverFloor: ProtocolFloor;
}

export interface ServerIncompatibility {
  outdated: "app" | "server";
  version: string;
  neededVersion: string;
}

export interface ServerIdentity {
  organisation: string;
  organisationId: string | null;
  pluginRepository: string | null;
  memberId: string | null;
  email: string;
  role: ServerRole;
  documents: DocumentSettings | null;
}

export interface ServerMembership {
  organisationId: string;
  memberId: string;
}

export interface OrganisationHolder {
  orgId: string;
  organisation: string;
  name: string | null;
  email: string | null;
}

export interface ServerSession extends ServerIdentity {
  origin: string;
  host: string;
  token: string;
}

export type ServerLink = "unchecked" | "reachable" | "unreachable";

export type ServerSessionState = "signed-in" | "signed-out" | "unreadable";
export interface ServerConnection {
  orgId: string;
  session: ServerSession;
  link: ServerLink;
  incompatibility: ServerIncompatibility | null;
}

export type CommonRefusal = "busy";

export type ServerAnswer<Value, Refusal extends string = never> =
  | { ok: true; value: Value }
  | { ok: false; failure: "unreachable" | "unauthorized" }
  | { ok: false; failure: "refused"; reason: Refusal }
  | {
      ok: false;
      failure: "refused";
      reason: CommonRefusal;
      retryAfterMs: number | null;
    };

export type SessionKey = { origin: string; token: string };
