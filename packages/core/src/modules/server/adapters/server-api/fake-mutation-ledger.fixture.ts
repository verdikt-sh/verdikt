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

const PARENT_NOT_FOUND = "SYNC.PARENT_NOT_FOUND";

const BLOB_NOT_FOUND = "SYNC.BLOB_NOT_FOUND";

interface Client {
  lastMutationId: number;
  refusals: Map<number, string>;
}

interface Organisation {
  tasks: Set<string>;
  threads: Set<string>;
  comments: Set<string>;
  documents: Set<string>;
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
};

function idOf(mutation: SyncMutation): string {
  const id = mutation.args.id;
  return typeof id === "string" ? id : "";
}

export class FakeMutationLedger {
  private readonly clients = new Map<string, Client>();
  private readonly organisations = new Map<string | null, Organisation>();

  public constructor(private readonly hasBlob: FakeBlobCheck = () => true) {}

  public push({ orgId, owner, batch }: FakeWrite): PushAnswer {
    const organisation = this.organisationOf(orgId);
    const client = this.clientOf(batch.clientId);
    const results: PushedMutation[] = [];
    for (const mutation of batch.mutations) {
      if (mutation.id <= client.lastMutationId) {
        const code = client.refusals.get(mutation.id) ?? null;
        results.push({
          id: mutation.id,
          outcome: code === null ? "already-applied" : "refused",
          code,
        });
        continue;
      }
      if (mutation.id !== client.lastMutationId + 1) {
        return {
          kind: "out-of-order",
          lastMutationId: client.lastMutationId,
        };
      }
      const code =
        this.missingBlob(orgId, mutation) ?? this.apply(organisation, mutation);
      client.lastMutationId = mutation.id;
      if (code === null) {
        this.record(organisation, { mutation, owner });
      } else {
        client.refusals.set(mutation.id, code);
      }
      results.push({
        id: mutation.id,
        outcome: code === null ? "applied" : "refused",
        code,
      });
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

  private record(
    organisation: Organisation,
    { mutation, owner }: { mutation: SyncMutation; owner: string },
  ): void {
    organisation.reached += 1;
    const table = TABLES[mutation.name];
    const key = `${table}:${idOf(mutation)}`;
    const row =
      mutation.name === "commentThread.resolve"
        ? this.resolved(organisation.journal.get(key), { mutation, owner })
        : { ...mutation.args, owner };
    organisation.journal.delete(key);
    organisation.journal.set(key, { seq: organisation.reached, table, row });
    for (const watcher of organisation.watchers) {
      watcher.poke(organisation.reached);
    }
  }

  private resolved(
    thread: SyncChange | undefined,
    { mutation, owner }: { mutation: SyncMutation; owner: string },
  ): SyncChange["row"] {
    const { resolvedAt, updatedAt } = mutation.args;
    return {
      ...thread?.row,
      resolvedAt,
      resolvedBy: resolvedAt === null ? null : owner,
      updatedAt,
    };
  }

  private apply(organisation: Organisation, mutation: SyncMutation) {
    const { args } = mutation;
    if (mutation.name === "task.save") {
      organisation.tasks.add(idOf(mutation));
      return null;
    }
    if (mutation.name === "taskActivity.save") {
      return organisation.tasks.has(idOf(mutation)) ? null : PARENT_NOT_FOUND;
    }
    if (mutation.name === "commentThread.resolve") {
      return organisation.threads.has(idOf(mutation)) ? null : PARENT_NOT_FOUND;
    }
    const [parents, parent, rows] =
      mutation.name === "comment.save"
        ? [organisation.threads, args.threadId, organisation.comments]
        : [
            organisation.tasks,
            args.taskId,
            this.childrenOf(organisation, mutation),
          ];
    if (typeof parent !== "string" || !parents.has(parent)) {
      return PARENT_NOT_FOUND;
    }
    rows.add(idOf(mutation));
    return null;
  }

  private childrenOf(
    organisation: Organisation,
    mutation: SyncMutation,
  ): Set<string> {
    return mutation.name === "document.save"
      ? organisation.documents
      : organisation.threads;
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

  private clientOf(clientId: string): Client {
    const known = this.clients.get(clientId);
    if (known !== undefined) {
      return known;
    }
    const client: Client = { lastMutationId: 0, refusals: new Map() };
    this.clients.set(clientId, client);
    return client;
  }

  private organisationOf(orgId: string | null): Organisation {
    const known = this.organisations.get(orgId);
    if (known !== undefined) {
      return known;
    }
    const organisation: Organisation = {
      tasks: new Set(),
      threads: new Set(),
      comments: new Set(),
      documents: new Set(),
      reached: 0,
      journal: new Map(),
      watchers: new Set(),
    };
    this.organisations.set(orgId, organisation);
    return organisation;
  }
}
