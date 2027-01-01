import type { RestoreStep } from "@repo/core/modules/archive/domain/restore-run/restore-run.types";

export interface RestoreConflict {
  paths: string[];
  commit: string;
}

export type RestoreEnd =
  | { outcome: "done"; path: string; shown: string }
  | { outcome: "failed"; step: RestoreStep }
  | { outcome: "none" };

export type AwaitRestoreResponseDto = RestoreEnd & {
  conflict: RestoreConflict | null;
  lostDocuments: string[];
};
