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
}

export interface ServerMembership {
  organisationId: string;
  memberId: string;
}

export interface ServerSession extends ServerIdentity {
  origin: string;
  host: string;
  token: string;
}

export type ServerLink = "unchecked" | "reachable" | "unreachable";

export interface ServerConnection {
  orgId: string;
  session: ServerSession;
  link: ServerLink;
  incompatibility: ServerIncompatibility | null;
}
