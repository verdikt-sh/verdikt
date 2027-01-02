import type {
  MeasuredKindName,
  StoredSize,
} from "~/storage/domain/stored-kind";

export const STORAGE_SNAPSHOT_REPOSITORY = Symbol(
  "STORAGE_SNAPSHOT_REPOSITORY",
);

export interface StorageSnapshot extends StoredSize {
  day: string;
  kind: MeasuredKindName;
  heldBytes: number | null;
}

export interface TakenSnapshot extends StorageSnapshot {
  organizationId: string;
}

export interface SnapshotsSince {
  organizationId: string;
  day: string;
}

export interface StorageSnapshotRepositoryPort {
  save(snapshot: TakenSnapshot): Promise<void>;
  since(since: SnapshotsSince): Promise<StorageSnapshot[]>;
}
