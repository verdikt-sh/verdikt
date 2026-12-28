import type { SyncOutboxEntry } from "@repo/core/libs/sync/sync-outbox";
import type {
  SyncedName,
  UnsentKind,
} from "@repo/core/modules/sync/domain/unsent-write/unsent-write.types";

export const UNSENT_SUBJECTS = Symbol("UNSENT_SUBJECTS");

export interface UnsentParent {
  name: SyncedName;
  rowId: string;
}

export interface UnsentSubject {
  kind: UnsentKind;
  taskId: string | null;
  title: string;
  path: string | null;
  threadId: string | null;
  copies: boolean;
}

export interface UnsentSubjectPort {
  parentOf(entry: SyncOutboxEntry): UnsentParent | null;
  describe(
    entries: readonly SyncOutboxEntry[],
  ): Promise<ReadonlyMap<string, UnsentSubject>>;
  textOf(entry: SyncOutboxEntry): Promise<string | null>;
}

export type UnsentSubjects = Readonly<Record<SyncedName, UnsentSubjectPort>>;
