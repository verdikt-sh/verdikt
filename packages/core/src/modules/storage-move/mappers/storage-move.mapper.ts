import type { PersistenceMapper } from "@repo/core/libs/ddd/mapper.interface";
import { ArgumentInvalidException } from "@repo/core/libs/exceptions/exception";
import { versionedJson } from "@repo/core/libs/json/versioned-json";
import { MOVE_REASONS } from "@repo/core/modules/storage-move/domain/storage-move/reason-facts.catalog";
import { StorageMoveAggregate } from "@repo/core/modules/storage-move/domain/storage-move/storage-move.aggregate";
import type {
  MovedKind,
  ProvenFile,
  StorageMoveState,
} from "@repo/core/modules/storage-move/domain/storage-move/storage-move.types";
import type { StorageMoveTable } from "@repo/db/sqlite/tables/storage-move.table";
import type { Selectable } from "kysely";
import { z } from "zod";

type StoredMove = Selectable<StorageMoveTable>;

const KINDS: readonly MovedKind[] = ["conversations", "archived-documents"];

const STATES: readonly StorageMoveState[] = [
  "staying",
  "waiting",
  "leaving",
  "moved",
];

const proof = versionedJson(
  z.object({
    copyId: z.string(),
    contents: z.string(),
    bytes: z.number(),
    files: z.number(),
    isMasked: z.boolean(),
  }),
);

const provenFiles = versionedJson(
  z.array(
    z.object({
      path: z.string().nullable(),
      bytes: z.number(),
      hash: z.string(),
      sentHash: z.string(),
      isDatabase: z.boolean(),
      source: z.object({ size: z.number(), mtimeMs: z.number() }),
    }),
  ),
);

function knownIn<Value extends string>(
  values: readonly Value[],
  stored: string,
): Value {
  const known = values.find((value) => value === stored);
  if (known === undefined) {
    throw new ArgumentInvalidException(`no storage move knows ${stored}`);
  }
  return known;
}

export class StorageMoveMapper implements PersistenceMapper<
  StorageMoveAggregate,
  StoredMove
> {
  public toDomain(row: StoredMove): StorageMoveAggregate {
    return new StorageMoveAggregate({
      id: row.id,
      props: {
        kind: knownIn(KINDS, row.kind),
        itemId: row.item_id,
        orgId: row.org_id,
        taskId: row.task_id,
        name: row.name,
        bytes: row.bytes,
        state: knownIn(STATES, row.state),
        reason: row.reason === null ? null : knownIn(MOVE_REASONS, row.reason),
        proof: row.proof_json === null ? null : proof.parse(row.proof_json),
        rolledBackAt: row.rolled_back_at,
        leavesAt: row.leaves_at,
        movedAt: row.moved_at,
        toldCopyId: row.told_copy_id,
        agentFiles: knownIn(["kept", "removed"] as const, row.agent_files),
        isLost: row.is_lost,
        lookedAt: row.looked_at,
      },
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    });
  }

  public filesToPersistence(files: readonly ProvenFile[]): string {
    return provenFiles.stringify([...files]);
  }

  public filesToDomain(stored: string): readonly ProvenFile[] {
    return provenFiles.parse(stored);
  }

  public toPersistence(move: StorageMoveAggregate): StoredMove {
    return {
      id: move.id,
      kind: move.kind,
      item_id: move.itemId,
      org_id: move.orgId,
      task_id: move.taskId,
      name: move.name,
      bytes: move.bytes,
      state: move.state,
      reason: move.reason,
      proof_json: move.proof === null ? null : proof.stringify(move.proof),
      rolled_back_at: move.rolledBackAt,
      leaves_at: move.leavesAt,
      moved_at: move.movedAt,
      told_copy_id: move.toldCopyId,
      agent_files: move.agentFiles,
      is_lost: move.isLost,
      looked_at: move.lookedAt,
      created_at: move.createdAt,
      updated_at: move.updatedAt,
    };
  }
}
