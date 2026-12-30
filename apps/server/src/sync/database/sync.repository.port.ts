import type { SyncRefusalCode } from "@repo/server-contract/errors";
import type { SyncedChange } from "@repo/server-contract/sync.contract";

import type { Mutation } from "~/sync/domain/mutation/mutation";

export const SYNC_REPOSITORY = Symbol("SYNC_REPOSITORY");

export type Applied =
  | { status: "applied"; reached: number; prunedHash: string | null }
  | { status: "already-applied" }
  | { status: "refused"; code: SyncRefusalCode };

export interface ClientMutation {
  memberId: string;
  clientId: string;
  mutationId: number;
  at: Date;
}

export interface MutationToApply extends ClientMutation {
  organizationId: string;
  mutation: Mutation;
  keep: boolean;
  managesLabels: boolean;
  hasBlob(hash: string): Promise<boolean>;
}

export interface RefusalToRecord extends ClientMutation {
  code: SyncRefusalCode;
}

export interface ChangeWindow {
  memberId: string;
  organizationId: string;
  after: number;
  limit: number;
  largestBytes: number;
}

export interface ChangePage {
  changes: SyncedChange[];
  cursor: number;
  reached: number;
  more: boolean;
  directory: number;
  storage: number | null;
}

export interface SyncRepositoryPort {
  apply(toApply: MutationToApply): Promise<Applied>;
  recordRefusal(refusal: RefusalToRecord): Promise<Applied>;
  changesAfter(window: ChangeWindow): Promise<ChangePage>;
  lastMutationId(clientId: string): Promise<number>;
  reached(organizationId: string): Promise<number>;
  directoryChanged(organizationId: string): Promise<number>;
  storageChanged(organizationId: string): Promise<number>;
}
