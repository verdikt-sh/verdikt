export const STORAGE_HOLD_REPOSITORY = Symbol("STORAGE_HOLD_REPOSITORY");

export interface StorageHold {
  mark: number;
  heldUntil: Date | null;
}

export interface HoldToOpen {
  organizationId: string;
  since: Date;
  until: Date;
  unlessHeldSince: Date | null;
}

export interface StorageHoldRepositoryPort {
  find(organizationId: string): Promise<StorageHold>;
  nextMark(organizationId: string): Promise<number>;
  raiseMark(organizationId: string, mark: number): Promise<void>;
  open(hold: HoldToOpen): Promise<boolean>;
}
