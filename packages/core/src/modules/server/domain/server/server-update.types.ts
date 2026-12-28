import type { ForbiddenRefusal } from "@repo/core/modules/server/domain/server/server-answer.types";
import type {
  ServerAnswer,
  SessionKey,
} from "@repo/core/modules/server/domain/server/server.types";

export type ServerUpdateWay = "none" | "compose" | "cloud-run";

export type ServerUpdateFailure =
  | "image-missing"
  | "not-ready"
  | "stopped"
  | "interrupted"
  | "unknown";

export interface ServerUpdateRun {
  version: string;
  digest: string | null;
  state: "updating" | "failed" | "done";
  startedAt: string | null;
  failure: ServerUpdateFailure | null;
}

export interface ServerUpdateStatus {
  version: string;
  way: ServerUpdateWay;
  run: ServerUpdateRun | null;
  appVersions: { version: string | null; devices: number }[];
}

export interface ServerGlance {
  version: string | null;
  isIncompatible: boolean;
  status: ServerUpdateStatus | "not-offered" | "unread";
}

export type StartServerUpdateRefusal =
  | "forbidden"
  | "not-offered"
  | "version-refused"
  | "running"
  | "not-allowed"
  | "pinned"
  | "other-image"
  | "host-unreachable"
  | "release-unread";

export interface ServerUpdatesPort {
  read(
    session: SessionKey,
  ): Promise<ServerAnswer<ServerUpdateStatus, ForbiddenRefusal>>;
  start(
    session: SessionKey,
    version: string,
  ): Promise<ServerAnswer<null, StartServerUpdateRefusal>>;
}
