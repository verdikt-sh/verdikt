export type UpdateWay = "none" | "compose" | "cloud-run";

type UpdateState = "updating" | "failed" | "done";

export type UpdateFailure =
  | "image-missing"
  | "not-ready"
  | "stopped"
  | "interrupted"
  | "unknown";

export interface UpdateRun {
  version: string;
  state: UpdateState;
  startedAt: Date | null;
  failure: UpdateFailure | null;
}

export type HostRefusal =
  | "running"
  | "not-allowed"
  | "pinned"
  | "other-image"
  | "host-unreachable";

export type UpdateRefusal = "not-offered" | "version-refused" | HostRefusal;
