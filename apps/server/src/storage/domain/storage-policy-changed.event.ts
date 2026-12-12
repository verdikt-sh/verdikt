import type { StoredKindName } from "~/storage/domain/stored-kind";

export class StoragePolicyChangedEvent {
  public constructor(public readonly kind: StoredKindName) {}
}
