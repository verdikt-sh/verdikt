import type { Flow } from "@repo/core/modules/flow/domain/flow/flow.types";

export interface LocalFileChange {
  path: string;
  change: "changed" | "new" | "deleted";
  discarded: boolean;
}

export type ListedLocalFile = Pick<LocalFileChange, "path" | "change">;

export interface LocalFlow {
  flow: Flow;
  files: LocalFileChange[];
}

export interface CheckedOutLocalFlow extends LocalFlow {
  branch: string | null;
  outdated: boolean;
}
