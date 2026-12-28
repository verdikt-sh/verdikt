import { versionedJson } from "@repo/core/libs/json/versioned-json";
import { writtenWithOf } from "@repo/core/libs/text/written-with";
import { VISIBILITY } from "@repo/db/synced-table/synced-table";
import {
  type RemoteLabel,
  SYNC_MUTATION_NAMES,
  type SyncedChange,
  type SyncedTableName,
  commentAnchorSchema,
} from "@repo/server-contract/sync.contract";
import type { Insertable, Selectable } from "kysely";
import { z } from "zod";

import type { SyncTables } from "~/sync/database/sync.tables";
import type { Mutation } from "~/sync/domain/mutation/mutation";
import type { TaskLabelMutation } from "~/sync/domain/mutation/task-label.mutation";

const ANCHOR = versionedJson(commentAnchorSchema);

const AUTOMATION_INPUTS = versionedJson(
  z.object({
    values: z.record(z.string(), z.string()),
    secrets: z.array(z.string()),
  }),
);

const AUTOMATION_AGENT = versionedJson(
  z.object({
    id: z.string(),
    model: z.string(),
    effort: z.string(),
    permissionMode: z.string(),
    fastMode: z.boolean(),
  }),
);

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
    }
  | {
      table: "automation_copy";
      key: RowKey;
      fields: RowFields<"automation_copy">;
    }
  | { table: "label_name"; key: RowKey; fields: RowFields<"label_name"> };

export interface SyncedResolution {
  table: "comment_thread";
  key: RowKey;
  resolution: {
    resolved_at: Date | null;
    resolved_by: string | null;
    updated_at: Date;
  };
}

export interface SyncedLabels {
  table: "task";
  key: RowKey;
  set: Insertable<SyncTables["member_task_label"]>[];
  remove: readonly string[];
}

export type SyncedWrite =
  | { kind: "upsert"; upsert: SyncedUpsert }
  | { kind: "resolve"; resolution: SyncedResolution }
  | { kind: "label"; labels: SyncedLabels };

export type StoredTaskLabel = Selectable<SyncTables["member_task_label"]>;

export type SyncedRow =
  | {
      table: "task";
      row: Selectable<SyncTables["task"]>;
      labels: readonly StoredTaskLabel[];
    }
  | { table: "label_name"; row: Selectable<SyncTables["label_name"]> }
  | { table: "comment_thread"; row: Selectable<SyncTables["comment_thread"]> }
  | { table: "comment"; row: Selectable<SyncTables["comment"]> }
  | { table: "document"; row: Selectable<SyncTables["document"]> }
  | { table: "task_activity"; row: Selectable<SyncTables["task_activity"]> }
  | {
      table: "automation_copy";
      row: Selectable<SyncTables["automation_copy"]>;
    };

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

function toRemoteLabel(row: StoredTaskLabel): RemoteLabel {
  return {
    key: row.key,
    value: row.value,
    originKind: row.origin_kind,
    originName: row.origin_name,
    setBy: row.set_by,
    setAt: row.set_at.toISOString(),
  };
}

export function writtenRow(
  write: SyncedWrite,
): Pick<SyncedUpsert, "table" | "key"> {
  switch (write.kind) {
    case "upsert":
      return write.upsert;
    case "resolve":
      return write.resolution;
    case "label":
      return write.labels;
    default:
      throw new TypeError("No row for an unknown write", {
        cause: write satisfies never,
      });
  }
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
    if (mutation.name === SYNC_MUTATION_NAMES.TASK_LABEL) {
      return { kind: "label", labels: this.toLabels(mutation, key) };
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
            labels: synced.labels.map(toRemoteLabel),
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
            ...(row.written_with === null
              ? {}
              : { writtenWith: row.written_with }),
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
      case "automation_copy": {
        const { row } = synced;
        const { values, secrets } = AUTOMATION_INPUTS.parse(row.inputs);
        return {
          seq,
          table: "automation_copy",
          row: {
            ...syncedArgs(row),
            name: row.name,
            flowLevel: row.flow_level,
            flowName: row.flow_name,
            repoName: row.repo_name,
            repoRemote: row.repo_remote,
            launchText: row.launch_text,
            inputs: values,
            secretInputs: secrets,
            ...(row.agent === null
              ? {}
              : { agent: AUTOMATION_AGENT.parse(row.agent) }),
            cron: row.cron,
            enabled: row.enabled,
            deviceId: row.device_id,
            takeOvers: row.take_overs,
          },
        };
      }
      case "label_name": {
        const { row } = synced;
        return {
          seq,
          table: "label_name",
          row: {
            ...syncedArgs(row),
            key: row.key,
            value: row.value,
            toKey: row.to_key,
            toValue: row.to_value,
            hiddenBefore: iso(row.hidden_before),
          },
        };
      }
      default:
        throw new TypeError("No change for a row of an unknown table", {
          cause: synced satisfies never,
        });
    }
  }

  private toLabels({ args }: TaskLabelMutation, key: RowKey): SyncedLabels {
    return {
      table: "task",
      key,
      remove: args.remove,
      set: args.set.map((label) => ({
        task_id: key.id,
        key: label.key,
        org_id: key.org_id,
        value: label.value,
        origin_kind: label.originKind,
        origin_name: label.originName,
        set_by: key.owner,
        set_at: instant(label.setAt),
      })),
    };
  }

  private toUpsert(
    mutation: Exclude<
      Mutation,
      {
        name:
          | typeof SYNC_MUTATION_NAMES.COMMENT_THREAD_RESOLVE
          | typeof SYNC_MUTATION_NAMES.TASK_LABEL;
      }
    >,
    key: RowKey,
  ): SyncedUpsert {
    const { args } = mutation;
    const stamps = {
      created_at: instant(args.createdAt),
      updated_at: instant(args.updatedAt),
      deleted_at: instantOrNull(args.deletedAt),
    };
    if (mutation.name === SYNC_MUTATION_NAMES.AUTOMATION_SAVE) {
      return {
        table: "automation_copy",
        key,
        fields: {
          ...stamps,
          visibility: VISIBILITY.PRIVATE,
          name: mutation.args.name,
          flow_level: mutation.args.flowLevel,
          flow_name: mutation.args.flowName,
          repo_name: mutation.args.repoName,
          repo_remote: mutation.args.repoRemote,
          launch_text: mutation.args.launchText,
          inputs: AUTOMATION_INPUTS.stringify({
            values: mutation.args.inputs,
            secrets: mutation.args.secretInputs,
          }),
          agent:
            mutation.args.agent === undefined || mutation.args.agent === null
              ? null
              : AUTOMATION_AGENT.stringify(mutation.args.agent),
          cron: mutation.args.cron,
          enabled: mutation.args.enabled,
          device_id: mutation.args.deviceId,
          take_overs: mutation.args.takeOvers,
        },
      };
    }
    const synced = { ...stamps, visibility: mutation.args.visibility };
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
    if (mutation.name === SYNC_MUTATION_NAMES.LABEL_NAME_SAVE) {
      return {
        table: "label_name",
        key,
        fields: {
          ...synced,
          visibility: VISIBILITY.ORGANIZATION,
          key: mutation.args.key,
          value: mutation.args.value,
          to_key: mutation.args.toKey,
          to_value: mutation.args.toValue,
          hidden_before: instantOrNull(mutation.args.hiddenBefore),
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
        written_with: writtenWithOf(mutation.args.writtenWith),
      },
    };
  }
}
