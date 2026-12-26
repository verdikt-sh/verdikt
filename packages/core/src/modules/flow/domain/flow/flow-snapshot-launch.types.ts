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
  model: string | null;
  effort: SessionEffort | null;
  serverCode: ServerCode[];
  permissionMode: SessionPermissionMode;
  fastMode: boolean;
}
