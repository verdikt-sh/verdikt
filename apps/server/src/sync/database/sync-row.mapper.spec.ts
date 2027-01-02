import { DEFAULT_DOCUMENT_SETTINGS } from "@repo/server-contract/document-path";
import { describe, expect, it } from "vitest";

import { SyncRowMapper } from "~/sync/database/sync-row.mapper";
import { MutationRegistry } from "~/sync/domain/mutation/mutation";

const ORGANIZATION_ID = "01970000-0000-7000-8000-0000000000aa";

const OWNER = "member-1";

const TASK_ID = "01970000-0000-7000-8000-000000000001";

const THREAD_ID = "01970000-0000-7000-8000-000000000002";

const COMMENT_ID = "01970000-0000-7000-8000-000000000003";

const CREATED_AT = "2026-11-01T10:00:00.000Z";

const UPDATED_AT = "2026-11-02T10:00:00.000Z";

const DELETED_AT = "2026-11-03T10:00:00.000Z";

const synced = {
  visibility: "organization",
  createdAt: CREATED_AT,
  updatedAt: UPDATED_AT,
  deletedAt: null,
};

const syncedRow = {
  org_id: ORGANIZATION_ID,
  owner: OWNER,
  visibility: "organization" as const,
  created_at: new Date(CREATED_AT),
  updated_at: new Date(UPDATED_AT),
  deleted_at: null,
};

const taskArgs = {
  ...synced,
  id: TASK_ID,
  title: "Fix the login",
  repoName: "verdikt",
  repoRemote: "github.com/verdikt-sh/verdikt",
  branch: null,
  position: 1.5,
  state: "archived",
  pinned: true,
  archivedAt: DELETED_AT,
  archivedDocuments: 2,
};

const taskRow = {
  ...syncedRow,
  id: TASK_ID,
  sync_seq: "7",
  title: "Fix the login",
  repo_name: "verdikt",
  repo_remote: "github.com/verdikt-sh/verdikt",
  branch: null,
  position: 1.5,
  state: "archived",
  pinned: true,
  archived_at: new Date(DELETED_AT),
  archived_documents: 2,
};

const anchor = {
  unit: "code",
  exact: "const plan = 1;",
  prefix: "// ",
  suffix: null,
};

const threadArgs = {
  ...synced,
  id: THREAD_ID,
  taskId: TASK_ID,
  path: "docs/plan.md",
  anchor,
  resolvedAt: UPDATED_AT,
  resolvedBy: OWNER,
};

const threadRow = {
  ...syncedRow,
  id: THREAD_ID,
  sync_seq: "8",
  task_id: TASK_ID,
  path: "docs/plan.md",
  anchor_json: JSON.stringify({ v: 1, value: anchor }),
  resolved_at: new Date(UPDATED_AT),
  resolved_by: OWNER,
};

const commentArgs = {
  writtenWith: "Claude",
  ...synced,
  id: COMMENT_ID,
  deletedAt: DELETED_AT,
  threadId: THREAD_ID,
  body: "Looks good",
  editedAt: null,
};

const commentRow = {
  written_with: "Claude",
  ...syncedRow,
  id: COMMENT_ID,
  sync_seq: "9",
  deleted_at: new Date(DELETED_AT),
  thread_id: THREAD_ID,
  body: "Looks good",
  edited_at: null,
};

describe("a synced row, from the pushed arguments to the pulled change", () => {
  const rows = new SyncRowMapper();
  const registry = new MutationRegistry(DEFAULT_DOCUMENT_SETTINGS);
  const stamp = { organizationId: ORGANIZATION_ID, owner: OWNER };

  function written(name: string, args: Record<string, unknown>) {
    const { mutation } = registry.read(name, args);
    if (mutation === null) {
      throw new Error(`${name} does not read its own arguments`);
    }
    const write = rows.toWrite(mutation, stamp);
    if (write.kind !== "upsert") {
      throw new Error(`${name} is not written whole`);
    }
    const { upsert } = write;
    return { table: upsert.table, ...upsert.key, ...upsert.fields };
  }

  it("resolves a thread by its id, the member who pushes it as the resolver, and reopens it with no resolver", () => {
    const resolveAt = "2026-11-03T10:00:00.000Z";
    const read = (resolvedAt: string | null) => {
      const { mutation } = registry.read("commentThread.resolve", {
        id: THREAD_ID,
        resolvedAt,
        updatedAt: resolveAt,
      });
      if (mutation === null) {
        throw new Error("commentThread.resolve does not read its arguments");
      }
      return rows.toWrite(mutation, stamp);
    };

    expect(read(resolveAt)).toEqual({
      kind: "resolve",
      resolution: {
        table: "comment_thread",
        key: { id: THREAD_ID, org_id: ORGANIZATION_ID, owner: OWNER },
        resolution: {
          resolved_at: new Date(resolveAt),
          resolved_by: OWNER,
          updated_at: new Date(resolveAt),
        },
      },
    });
    expect(read(null)).toMatchObject({
      resolution: {
        resolution: { resolved_at: null, resolved_by: null },
      },
    });
  });

  it("writes a task as its row and gives it back as the same arguments with its owner", () => {
    expect(written("task.save", taskArgs)).toEqual({
      table: "task",
      ...taskRow,
      sync_seq: undefined,
    });
    expect(rows.toChange({ table: "task", row: taskRow, labels: [] })).toEqual({
      seq: 7,
      table: "task",
      row: { ...taskArgs, owner: OWNER, labels: [] },
    });
  });

  it("gives a task with its labels, each with the member who set it", () => {
    const { mutation } = registry.read("task.label", {
      id: TASK_ID,
      updatedAt: UPDATED_AT,
      set: [
        {
          key: "client",
          value: "Acme",
          originKind: "flow",
          originName: "ship",
          setAt: CREATED_AT,
        },
      ],
      remove: ["project"],
    });
    if (mutation === null) {
      throw new Error("task.label does not read its own arguments");
    }
    const label = {
      task_id: TASK_ID,
      key: "client",
      org_id: ORGANIZATION_ID,
      value: "Acme",
      origin_kind: "flow",
      origin_name: "ship",
      set_by: OWNER,
      set_at: new Date(CREATED_AT),
    };

    expect(rows.toWrite(mutation, stamp)).toEqual({
      kind: "label",
      labels: {
        table: "task",
        key: { id: TASK_ID, org_id: ORGANIZATION_ID, owner: OWNER },
        set: [label],
        remove: ["project"],
      },
    });
    expect(
      rows.toChange({ table: "task", row: taskRow, labels: [label] }).row
        .labels,
    ).toEqual([
      {
        key: "client",
        value: "Acme",
        originKind: "flow",
        originName: "ship",
        setBy: OWNER,
        setAt: CREATED_AT,
      },
    ]);
  });

  it("writes a label name for the whole organization, whatever its visibility says, and gives it back", () => {
    const id = "01970000-0000-7000-8000-000000000004";
    const args = {
      ...synced,
      id,
      key: "client",
      value: "acme",
      toKey: null,
      toValue: "Acme",
      hiddenBefore: CREATED_AT,
    };
    const row = {
      ...syncedRow,
      id,
      key: "client",
      value: "acme",
      to_key: null,
      to_value: "Acme",
      hidden_before: new Date(CREATED_AT),
    };

    expect(
      written("labelName.save", { ...args, visibility: "private" }),
    ).toEqual({ table: "label_name", ...row });
    expect(
      rows.toChange({ table: "label_name", row: { ...row, sync_seq: "12" } }),
    ).toEqual({
      seq: 12,
      table: "label_name",
      row: { ...args, owner: OWNER },
    });
  });

  it("writes a thread with its versioned anchor and gives the anchor back as it was pushed", () => {
    expect(written("commentThread.save", threadArgs)).toEqual({
      table: "comment_thread",
      ...threadRow,
      sync_seq: undefined,
    });
    expect(
      rows.toChange({
        table: "comment_thread",
        row: { ...threadRow, pruned_through: null },
      }),
    ).toEqual({
      seq: 8,
      table: "comment_thread",
      row: { ...threadArgs, owner: OWNER },
    });
  });

  it("writes a deleted comment and gives it back with the time it was deleted", () => {
    expect(written("comment.save", commentArgs)).toEqual({
      table: "comment",
      ...commentRow,
      sync_seq: undefined,
    });
    expect(
      rows.toChange({
        table: "comment",
        row: { ...commentRow, pruned_through: null },
      }),
    ).toEqual({
      seq: 9,
      table: "comment",
      row: { ...commentArgs, owner: OWNER },
    });
  });

  it("writes a document as its row and gives it back as the same arguments with its owner", () => {
    const args = {
      ...synced,
      id: "01970000-0000-7000-8000-000000000004",
      taskId: TASK_ID,
      path: ".verdikt/tasks/a/plan.md",
      contentHash: "a".repeat(64),
      size: 10,
    };
    const row = {
      ...syncedRow,
      id: args.id,
      sync_seq: "10",
      task_id: TASK_ID,
      path: args.path,
      content_hash: args.contentHash,
      size: 10,
    };

    expect(written("document.save", args)).toEqual({
      table: "document",
      ...row,
      sync_seq: undefined,
    });
    expect(
      rows.toChange({
        table: "document",
        row: { ...row, pruned_through: null },
      }),
    ).toEqual({ seq: 10, table: "document", row: { ...args, owner: OWNER } });
  });

  it("writes an automation as a private row, its secret inputs by name only, and gives it back as the same arguments with its owner", () => {
    const args = {
      id: "01970000-0000-7000-8000-000000000005",
      createdAt: CREATED_AT,
      updatedAt: UPDATED_AT,
      deletedAt: null,
      name: "Client report",
      flowLevel: "project",
      flowName: "report",
      repoName: "website",
      repoRemote: null,
      launchText: "last week",
      inputs: { client: "acme" },
      secretInputs: ["token"],
      cron: "0 8 * * *",
      enabled: true,
      agent: {
        id: "codex",
        model: "gpt-5",
        effort: "high",
        permissionMode: "ask",
        fastMode: false,
      },
      trigger: { kind: "tool", tool: { level: "personal", name: "ready" } },
      deviceId: "device-1",
      takeOvers: 2,
    };
    const row = {
      ...syncedRow,
      visibility: "private" as const,
      id: args.id,
      sync_seq: "11",
      name: args.name,
      flow_level: args.flowLevel,
      flow_name: args.flowName,
      repo_name: args.repoName,
      repo_remote: null,
      launch_text: args.launchText,
      inputs: JSON.stringify({
        v: 1,
        value: { values: args.inputs, secrets: args.secretInputs },
      }),
      agent: JSON.stringify({ v: 1, value: args.agent }),
      cron: args.cron,
      trigger: JSON.stringify({ v: 1, value: args.trigger }),
      enabled: true,
      device_id: args.deviceId,
      take_overs: 2,
    };

    expect(written("automation.save", args)).toEqual({
      table: "automation_copy",
      ...row,
      sync_seq: undefined,
    });
    expect(rows.toChange({ table: "automation_copy", row })).toEqual({
      seq: 11,
      table: "automation_copy",
      row: { ...args, visibility: "private", owner: OWNER },
    });

    expect(
      rows.toChange({
        table: "automation_copy",
        row: { ...row, trigger: null },
      }).row,
    ).toHaveProperty("trigger", null);
    expect(
      written("automation.save", { ...args, trigger: null }),
    ).toHaveProperty("trigger", null);
    const { trigger: _trigger, ...older } = args;
    expect(written("automation.save", older)).not.toHaveProperty("trigger");
  });

  it("writes no remote for a task an older app saves without one", () => {
    const { repoRemote: _repoRemote, ...older } = taskArgs;

    expect(written("task.save", older)).toMatchObject({ repo_remote: null });
  });
});
