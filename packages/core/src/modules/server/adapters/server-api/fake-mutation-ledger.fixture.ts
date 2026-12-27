import type {
  PokeListener,
  PokeWatch,
  PullResult,
  PullWindow,
  PushAnswer,
  PushBatch,
  PushedMutation,
  SyncChange,
  SyncMutation,
  SyncTable,
} from "@repo/core/modules/server/adapters/server-api/server-api.port";
import { z } from "zod";

const keyedSchema = z.looseObject({ key: z.string() });

const labelChangeSchema = z.object({
  set: z.array(keyedSchema),
  remove: z.array(z.string()),
});

const PARENT_NOT_FOUND = "SYNC.PARENT_NOT_FOUND";

const NOT_OWNER = "SYNC.NOT_OWNER";

const BLOB_NOT_FOUND = "SYNC.BLOB_NOT_FOUND";

interface Client {
  owner: string;
  lastMutationId: number;
  refusals: Map<number, string>;
}

interface Organisation {
  reached: number;
  journal: Map<string, SyncChange>;
  watchers: Set<PokeListener>;
}

export interface FakeWrite {
  orgId: string | null;
  owner: string;
  batch: PushBatch;
}

export type FakeBlobCheck = (orgId: string | null, hash: string) => boolean;

export type FakeAccess = { orgId: string | null } | { refused: boolean };

const TABLES: Record<SyncMutation["name"], SyncTable> = {
  "task.save": "task",
  "commentThread.save": "comment_thread",
  "commentThread.resolve": "comment_thread",
  "comment.save": "comment",
  "document.save": "document",
  "taskActivity.save": "task_activity",
  "automation.save": "automation_copy",
  "task.label": "task",
  "labelName.save": "label_name",
};

interface Written {
  mutation: SyncMutation;
  owner: string;
}

const PARENTS: Partial<
  Record<SyncMutation["name"], { table: SyncTable; key: string }>
> = {
  "commentThread.save": { table: "task", key: "taskId" },
  "comment.save": { table: "comment_thread", key: "threadId" },
  "document.save": { table: "task", key: "taskId" },
  "taskActivity.save": { table: "task", key: "id" },
  "task.label": { table: "task", key: "id" },
};

const ATTACHED_BY_OWNER: ReadonlySet<SyncMutation["name"]> = new Set([
  "document.save",
  "taskActivity.save",
]);

function isSeenBy(row: SyncChange["row"], owner: string): boolean {
  return row.owner === owner || row.visibility === "organization";
}

function idOf(mutation: SyncMutation): string {
  const id = mutation.args.id;
  return typeof id === "string" ? id : "";
}

export class FakeMutationLedger {
  public readonly labelManagers = new Set<string>();
  private readonly clients = new Map<string, Client>();
  private readonly organisations = new Map<string | null, Organisation>();

  public takeSequence(orgId: string): number {
    const organisation = this.organisationOf(orgId);
    organisation.reached += 1;
    return organisation.reached;
  }

  public reachedBy(orgId: string): number {
    return this.organisationOf(orgId).reached;
  }

  public announce(orgId: string): void {
    const { reached, watchers } = this.organisationOf(orgId);
    for (const watcher of watchers) {
      watcher.poke(reached);
    }
  }

  public constructor(private readonly hasBlob: FakeBlobCheck = () => true) {}

  public push({ orgId, owner, batch }: FakeWrite): PushAnswer {
    const organisation = this.organisationOf(orgId);
    const client = this.clientOf(batch.clientId, owner);
    const results: PushedMutation[] = [];
    for (const mutation of batch.mutations) {
      if (mutation.id > client.lastMutationId + 1) {
        return {
          kind: "out-of-order",
          lastMutationId: client.lastMutationId,
        };
      }
      results.push(
        mutation.id <= client.lastMutationId
          ? this.seen(client, mutation.id)
          : this.transact(orgId, { client, mutation }),
      );
    }
    return {
      kind: "pushed",
      lastMutationId: client.lastMutationId,
      results,
      reached: organisation.reached,
    };
  }

  public pull(orgId: string | null, window: PullWindow): PullResult {
    const { reached, journal } = this.organisationOf(orgId);
    const changes = [...journal.values()]
      .filter(({ seq }) => seq > window.after)
      .toSorted((a, b) => a.seq - b.seq)
      .slice(0, window.limit);
    const last = changes.at(-1);
    return changes.length === window.limit && last !== undefined
      ? {
          changes,
          cursor: last.seq,
          reached,
          more: true,
          directory: null,
          storage: null,
        }
      : {
          changes,
          cursor: reached,
          reached,
          more: false,
          directory: null,
          storage: null,
        };
  }

  public rowsOf(orgId: string | null, table: SyncTable): SyncChange["row"][] {
    return [...this.organisationOf(orgId).journal.values()]
      .filter((change) => change.table === table)
      .map(({ row }) => row);
  }

  public watch(access: Promise<FakeAccess>, listener: PokeListener): PokeWatch {
    let closed = false;
    let watched: Organisation | null = null;
    void access.then((granted) => {
      if (closed) {
        return;
      }
      if ("refused" in granted) {
        listener.closed(granted.refused ? "signed-out" : "unreachable", null);
        return;
      }
      watched = this.organisationOf(granted.orgId);
      watched.watchers.add(listener);
      listener.poke(watched.reached);
    });
    return {
      close: () => {
        closed = true;
        watched?.watchers.delete(listener);
      },
    };
  }

  private seen(client: Client, id: number): PushedMutation {
    const code = client.refusals.get(id) ?? null;
    return {
      id,
      outcome: code === null ? "already-applied" : "refused",
      code,
    };
  }

  private transact(
    orgId: string | null,
    { client, mutation }: { client: Client; mutation: SyncMutation },
  ): PushedMutation {
    const organisation = this.organisationOf(orgId);
    const written = { mutation, owner: client.owner };
    const code =
      this.missingParent(organisation, written) ??
      this.missingBlob(orgId, mutation) ??
      this.anotherOwner(organisation, written);
    client.lastMutationId = mutation.id;
    if (code === null) {
      this.record(organisation, written);
    } else {
      client.refusals.set(mutation.id, code);
    }
    return {
      id: mutation.id,
      outcome: code === null ? "applied" : "refused",
      code,
    };
  }

  private record(
    organisation: Organisation,
    { mutation, owner }: Written,
  ): void {
    organisation.reached += 1;
    const table = TABLES[mutation.name];
    const key = `${table}:${idOf(mutation)}`;
    const row = this.written(organisation.journal.get(key), {
      mutation,
      owner,
    });
    organisation.journal.delete(key);
    organisation.journal.set(key, { seq: organisation.reached, table, row });
    for (const watcher of organisation.watchers) {
      watcher.poke(organisation.reached);
    }
  }

  private written(
    known: SyncChange | undefined,
    { mutation, owner }: Written,
  ): SyncChange["row"] {
    if (mutation.name === "commentThread.resolve") {
      return this.resolved(known, { mutation, owner });
    }
    if (mutation.name === "task.label") {
      return this.labelled(known, { mutation, owner });
    }
    if (mutation.name !== "task.save") {
      return { ...mutation.args, owner };
    }
    const isDeleted = (mutation.args.deletedAt ?? null) !== null;
    const labels = isDeleted ? [] : (known?.row.labels ?? []);
    return { ...mutation.args, owner, labels };
  }

  private labelled(
    task: SyncChange | undefined,
    { mutation, owner }: Written,
  ): SyncChange["row"] {
    const { set, remove } = labelChangeSchema.parse(mutation.args);
    const held = z
      .array(keyedSchema)
      .parse(task?.row.labels ?? [])
      .filter(({ key }) => !remove.includes(key));
    const taken = set.filter((label) => {
      const known = held.find(({ key }) => key === label.key);
      return (
        known === undefined ||
        label.originKind === "hand" ||
        (known.originKind === label.originKind &&
          known.originName === label.originName &&
          known.setBy === owner)
      );
    });
    const written = new Set(taken.map(({ key }) => key));
    return {
      ...task?.row,
      labels: [
        ...held.filter(({ key }) => !written.has(key)),
        ...taken.map((label) => ({ ...label, setBy: owner })),
      ],
    };
  }

  private resolved(
    thread: SyncChange | undefined,
    { mutation, owner }: Written,
  ): SyncChange["row"] {
    const { resolvedAt, updatedAt } = mutation.args;
    return {
      ...thread?.row,
      resolvedAt,
      resolvedBy: resolvedAt === null ? null : owner,
      updatedAt,
    };
  }

  private missingParent(
    { journal }: Organisation,
    { mutation, owner }: Written,
  ): string | null {
    if (mutation.name === "commentThread.resolve") {
      const thread = journal.get(`comment_thread:${idOf(mutation)}`)?.row;
      return thread !== undefined &&
        isSeenBy(thread, owner) &&
        (thread.deletedAt ?? null) === null
        ? null
        : PARENT_NOT_FOUND;
    }
    const parent = PARENTS[mutation.name];
    if (parent === undefined) {
      return null;
    }
    const row = journal.get(
      `${parent.table}:${String(mutation.args[parent.key])}`,
    )?.row;
    if (row === undefined || !isSeenBy(row, owner)) {
      return PARENT_NOT_FOUND;
    }
    if (mutation.name === "task.label") {
      if ((row.deletedAt ?? null) !== null) {
        return PARENT_NOT_FOUND;
      }
      return row.owner === owner || this.labelManagers.has(owner)
        ? null
        : NOT_OWNER;
    }
    return ATTACHED_BY_OWNER.has(mutation.name) && row.owner !== owner
      ? NOT_OWNER
      : null;
  }

  private anotherOwner(
    { journal }: Organisation,
    { mutation, owner }: Written,
  ): string | null {
    const row = journal.get(`${TABLES[mutation.name]}:${idOf(mutation)}`)?.row;
    return mutation.name === "commentThread.resolve" ||
      mutation.name === "task.label" ||
      mutation.name === "labelName.save" ||
      row === undefined ||
      row.owner === owner
      ? null
      : NOT_OWNER;
  }

  private missingBlob(
    orgId: string | null,
    { name, args }: SyncMutation,
  ): string | null {
    const live = name === "document.save" && args.deletedAt === null;
    return live &&
      !this.hasBlob(
        orgId,
        typeof args.contentHash === "string" ? args.contentHash : "",
      )
      ? BLOB_NOT_FOUND
      : null;
  }

  private clientOf(clientId: string, owner: string): Client {
    const known = this.clients.get(clientId);
    if (known !== undefined) {
      if (known.owner !== owner) {
        throw new Error("SYNC.CLIENT_NOT_YOURS");
      }
      return known;
    }
    const client: Client = { owner, lastMutationId: 0, refusals: new Map() };
    this.clients.set(clientId, client);
    return client;
  }

  private organisationOf(orgId: string | null): Organisation {
    const known = this.organisations.get(orgId);
    if (known !== undefined) {
      return known;
    }
    const organisation: Organisation = {
      reached: 0,
      journal: new Map(),
      watchers: new Set(),
    };
    this.organisations.set(orgId, organisation);
    return organisation;
  }
}
