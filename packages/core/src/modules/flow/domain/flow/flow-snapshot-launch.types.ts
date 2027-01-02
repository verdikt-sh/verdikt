import type { AgentName } from "@repo/core/modules/session/domain/session/agent.catalog";
import type {
  SessionEffort,
  SessionPermissionMode,
} from "@repo/core/modules/session/domain/session/session.types";

export interface ServerCode {
  server: string;
  path: string;
  fingerprint: string;
}

export interface FlowSnapshotLaunch {
  agent: AgentName | null;
  model: string | null;
  effort: SessionEffort | null;
  serverCode: ServerCode[];
  permissionMode: SessionPermissionMode;
  permissionCap: SessionPermissionMode | null;
  fastMode: boolean;
}
