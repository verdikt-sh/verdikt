import { versionedJson } from "@repo/core/libs/json/versioned-json";
import {
  SYNC_MUTATION_NAMES,
  type SyncedChange,
  type SyncedTableName,
  commentAnchorSchema,
} from "@repo/server-contract/sync.contract";
import type { Insertable, Selectable } from "kysely";

import type { SyncTables } from "~/sync/database/sync.tables";
import type { Mutation } from "~/sync/domain/mutation/mutation";

const ANCHOR = versionedJson(commentAnchorSchema);

export const PRUNED_ANCHOR = ANCHOR.stringify({
  unit: "block",
  exact: "…",
  prefix: null,
  suffix: null,
});

export interface RowStamp {
  organizationId: string;
  owner: string;
}

export interface RowKey {
  id: string;
  org_id: string;
  owner: string;
}

type RowFields<Table extends SyncedTableName> = Omit<
  Insertable<SyncTables[Table]>,
  keyof RowKey | "sync_seq"
> & { updated_at: Date };

export type SyncedUpsert =
  | { table: "task"; key: RowKey; fields: RowFields<"task"> }
  | {
      table: "comment_thread";
      key: RowKey;
      fields: RowFields<"comment_thread">;
    }
  | { table: "comment"; key: RowKey; fields: RowFields<"comment"> }
  | { table: "document"; key: RowKey; fields: RowFields<"document"> }
  | {
      table: "task_activity";
      key: RowKey;
      fields: RowFields<"task_activity">;
    };

export interface SyncedResolution {
  table: "comment_thread";
  key: RowKey;
  resolution: {
    resolved_at: Date | null;
    resolved_by: string | null;
    updated_at: Date;
  };
}

export type SyncedWrite =
  | { kind: "upsert"; upsert: SyncedUpsert }
  | { kind: "resolve"; resolution: SyncedResolution };

export type SyncedRow =
  | { table: "task"; row: Selectable<SyncTables["task"]> }
  | { table: "comment_thread"; row: Selectable<SyncTables["comment_thread"]> }
  | { table: "comment"; row: Selectable<SyncTables["comment"]> }
  | { table: "document"; row: Selectable<SyncTables["document"]> }
  | { table: "task_activity"; row: Selectable<SyncTables["task_activity"]> };

function instant(text: string): Date {
  return new Date(text);
}

function instantOrNull(text: string | null): Date | null {
  return text === null ? null : instant(text);
}

function iso(date: Date | null): string | null {
  return date === null ? null : date.toISOString();
}

function syncedArgs(row: Selectable<SyncTables[SyncedTableName]>) {
  return {
    id: row.id,
    owner: row.owner,
    visibility: row.visibility,
    createdAt: row.created_at.toISOString(),
    updatedAt: row.updated_at.toISOString(),
    deletedAt: iso(row.deleted_at),
  };
}

export class SyncRowMapper {
  public toWrite(mutation: Mutation, stamp: RowStamp): SyncedWrite {
    const key = {
      id: mutation.args.id,
      org_id: stamp.organizationId,
      owner: stamp.owner,
    };
    if (mutation.name === SYNC_MUTATION_NAMES.COMMENT_THREAD_RESOLVE) {
      const { resolvedAt, updatedAt } = mutation.args;
      return {
        kind: "resolve",
        resolution: {
          table: "comment_thread",
          key,
          resolution: {
            resolved_at: instantOrNull(resolvedAt),
            resolved_by: resolvedAt === null ? null : stamp.owner,
            updated_at: instant(updatedAt),
          },
        },
      };
    }
    return { kind: "upsert", upsert: this.toUpsert(mutation, key) };
  }

  public toChange(synced: SyncedRow): SyncedChange {
    const seq = Number(synced.row.sync_seq);
    switch (synced.table) {
      case "task": {
        const { row } = synced;
        return {
          seq,
          table: "task",
          row: {
            ...syncedArgs(row),
            title: row.title,
            repoName: row.repo_name,
            repoRemote: row.repo_remote,
            branch: row.branch,
            position: row.position,
            state: row.state,
            pinned: row.pinned,
            archivedAt: iso(row.archived_at),
            archivedDocuments: row.archived_documents,
          },
        };
      }
      case "comment_thread": {
        const { row } = synced;
        return {
          seq,
          table: "comment_thread",
          row: {
            ...syncedArgs(row),
            taskId: row.task_id,
            path: row.path,
            anchor: ANCHOR.parse(row.anchor_json),
            resolvedAt: iso(row.resolved_at),
            resolvedBy: row.resolved_by,
          },
        };
      }
      case "comment": {
        const { row } = synced;
        return {
          seq,
          table: "comment",
          row: {
            ...syncedArgs(row),
            threadId: row.thread_id,
            body: row.body,
            editedAt: iso(row.edited_at),
          },
        };
      }
      case "document": {
        const { row } = synced;
        return {
          seq,
          table: "document",
          row: {
            ...syncedArgs(row),
            taskId: row.task_id,
            path: row.path,
            contentHash: row.content_hash,
            size: row.size,
          },
        };
      }
      case "task_activity": {
        const { row } = synced;
        return {
          seq,
          table: "task_activity",
          row: {
            ...syncedArgs(row),
            flowName: row.flow_name,
            personal: row.personal,
            runStatus: row.run_status,
            stepName: row.step_name,
            stepRound: row.step_round,
            stepIndex: row.step_index,
            stepCount: row.step_count,
            sessions: row.sessions,
            working: row.working,
            needsInput: row.needs_input,
            failed: row.failed,
          },
        };
      }
      default:
        throw new TypeError("No change for a row of an unknown table", {
          cause: synced satisfies never,
        });
    }
  }

  private toUpsert(
    mutation: Exclude<
      Mutation,
      { name: typeof SYNC_MUTATION_NAMES.COMMENT_THREAD_RESOLVE }
    >,
    key: RowKey,
  ): SyncedUpsert {
    const { args } = mutation;
    const synced = {
      visibility: args.visibility,
      created_at: instant(args.createdAt),
      updated_at: instant(args.updatedAt),
      deleted_at: instantOrNull(args.deletedAt),
    };
    if (mutation.name === SYNC_MUTATION_NAMES.TASK_SAVE) {
      return {
        table: "task",
        key,
        fields: {
          ...synced,
          title: mutation.args.title,
          repo_name: mutation.args.repoName,
          repo_remote: mutation.args.repoRemote ?? null,
          branch: mutation.args.branch,
          position: mutation.args.position,
          state: mutation.args.state,
          pinned: mutation.args.pinned,
          archived_at: instantOrNull(mutation.args.archivedAt),
          archived_documents: mutation.args.archivedDocuments,
        },
      };
    }
    if (mutation.name === SYNC_MUTATION_NAMES.COMMENT_THREAD_SAVE) {
      return {
        table: "comment_thread",
        key,
        fields: {
          ...synced,
          task_id: mutation.args.taskId,
          path: mutation.args.path,
          anchor_json: ANCHOR.stringify(mutation.args.anchor),
          resolved_at: instantOrNull(mutation.args.resolvedAt),
          resolved_by: mutation.args.resolvedBy,
        },
      };
    }
    if (mutation.name === SYNC_MUTATION_NAMES.DOCUMENT_SAVE) {
      return {
        table: "document",
        key,
        fields: {
          ...synced,
          task_id: mutation.args.taskId,
          path: mutation.args.path,
          content_hash: mutation.args.contentHash,
          size: mutation.args.size,
        },
      };
    }
    if (mutation.name === SYNC_MUTATION_NAMES.TASK_ACTIVITY_SAVE) {
      return {
        table: "task_activity",
        key,
        fields: {
          ...synced,
          flow_name: mutation.args.flowName,
          personal: mutation.args.personal,
          run_status: mutation.args.runStatus,
          step_name: mutation.args.stepName,
          step_round: mutation.args.stepRound,
          step_index: mutation.args.stepIndex,
          step_count: mutation.args.stepCount,
          sessions: mutation.args.sessions,
          working: mutation.args.working,
          needs_input: mutation.args.needsInput,
          failed: mutation.args.failed,
        },
      };
    }
    return {
      table: "comment",
      key,
      fields: {
        ...synced,
        thread_id: mutation.args.threadId,
        body: mutation.args.body,
        edited_at: instantOrNull(mutation.args.editedAt),
      },
    };
  }
}
