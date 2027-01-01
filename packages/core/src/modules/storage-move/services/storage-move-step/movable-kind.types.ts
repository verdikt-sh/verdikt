import type { NotBackReason } from "@repo/core/modules/device-storage/device-storage.service";
import type { SendingAnswer } from "@repo/core/modules/storage-move/domain/storage-move/reason-facts.catalog";
import type {
  AgentFilesLeft,
  MovableItem,
  StorageMoveAggregate,
} from "@repo/core/modules/storage-move/domain/storage-move/storage-move.aggregate";
import type {
  MovedKind,
  MoveReason,
  ProofOutcome,
  ProvenFile,
  ServerCopyProof,
  StandingFacts,
} from "@repo/core/modules/storage-move/domain/storage-move/storage-move.types";
import type { ArchivedTaskFacts } from "@repo/core/modules/storage-move/services/archived-tasks/archived-tasks.service";

export interface ItemFacts extends Omit<StandingFacts, "leavesAt"> {
  now: Date;
}

export interface KnownItem {
  item: MovableItem;
  facts: ItemFacts;
}

export type ProvenFiles = readonly ProvenFile[] | null;

export interface TakeAwayInput {
  moveId: string;
  item: MovableItem;
  proof: ServerCopyProof;
  confirm: (agentFiles: AgentFilesLeft) => Promise<MoveReason | null>;
}

export interface ItemSending {
  send(item: MovableItem, how: SendingAnswer): Promise<void>;
}

export interface MovableKind {
  readonly kind: MovedKind;
  readonly sending: ItemSending | null;
  facts(item: MovableItem): Promise<ItemFacts>;
  prove(item: MovableItem): Promise<ProofOutcome>;
  takeAway(input: TakeAwayInput): Promise<MoveReason | null>;
  putBack(
    move: StorageMoveAggregate,
    files: ProvenFiles,
  ): Promise<"gone" | "here">;
  finish(moveId: string): Promise<void>;
}

export interface ArchivedMovable {
  item: MovableItem;
  archivedAt: Date;
  isPersonal: boolean;
}

export function archivedMovable(
  task: ArchivedTaskFacts | undefined,
  held: Pick<MovableItem, "kind" | "itemId" | "bytes"> & {
    name: string | null;
  },
): ArchivedMovable[] {
  if (task === undefined) {
    return [];
  }
  const { orgId, taskId, title, archivedAt, isPersonal } = task;
  return [
    {
      item: { ...held, orgId, taskId, name: held.name ?? title },
      archivedAt,
      isPersonal,
    },
  ];
}

export function refused(reason: MoveReason): ProofOutcome {
  return { kind: "refused", reason };
}

export type BroughtBack =
  | "back"
  | "partly"
  | Exclude<NotBackReason, "failed" | "signed-out">;

export interface Brought {
  brought: BroughtBack;
  lost: readonly string[];
}

export function broughtOf(brought: BroughtBack): Brought {
  return { brought, lost: [] };
}

export function broughtWithout(lost: readonly string[]): Brought {
  return { brought: lost.length === 0 ? "back" : "partly", lost };
}

export interface SendableItems extends ItemSending {
  offers(orgId: string): Promise<boolean>;
  sentWhole(): Promise<ReadonlySet<string>>;
  mayHideSecrets(itemIds: readonly string[]): Promise<boolean>;
}

export interface AgentFilesBeside {
  canLetGo(move: StorageMoveAggregate, files: ProvenFiles): Promise<boolean>;
  holdAll(move: StorageMoveAggregate, files: ProvenFiles): Promise<boolean>;
}

export interface MovableItems extends MovableKind {
  readonly sending: SendableItems | null;
  readonly agentFiles: AgentFilesBeside | null;
  archived(): Promise<ArchivedMovable[]>;
  factsOfAll(items: readonly MovableItem[]): Promise<KnownItem[]>;
  here(itemIds: readonly string[]): Promise<ReadonlySet<string>>;
  bringBack(move: StorageMoveAggregate, files: ProvenFiles): Promise<Brought>;
  heldByServer(
    orgId: string,
    moves: readonly StorageMoveAggregate[],
  ): Promise<ReadonlySet<string> | null>;
}
