import {
  hashKey,
  type Mutation,
  partialMatchKey,
  type QueryClient,
  type QueryKey,
  useQueryClient,
} from "@tanstack/react-query";

import { useHostFeed } from "~/hooks/use-host-feed";
import { orpc } from "~/lib/host";
import { taskListQuery } from "~/lib/host-queries";
import { type UnsavedChange, unsavedChangesOf } from "~/lib/unsaved-changes";

type Module = Exclude<keyof typeof orpc, "key">;

type Pending = { mutation: Mutation; change: UnsavedChange };

const FIRST_ASK_AGAIN_MS = 100;

const STARTS_AND_ENDS: ReadonlySet<string> = new Set([
  "pending",
  "success",
  "error",
]);

const EVERYTHING: QueryKey = [];

const READ_AFTER: Partial<Record<string, readonly Module[]>> = {
  agentAccount: ["agentAccount"],
  checkpoint: ["checkpoint", "task", "document", "comment", "flow", "variant"],
  commandInstall: ["commandInstall"],
  comment: ["comment"],
  document: ["document", "comment"],
  export: ["export"],
  flow: ["flow", "task", "session", "script", "variant", "skill"],
  flowSecret: ["flowSecret", "flow"],
  insights: ["insights"],
  mcpServer: ["mcpServer", "script", "session", "flow"],
  notification: ["notification"],
  openIn: ["openIn"],
  problemReport: ["problemReport"],
  script: ["script", "flow", "task"],
  session: ["session", "task", "flow"],
  task: [
    "task",
    "taskPanel",
    "session",
    "flow",
    "script",
    "variant",
    "document",
    "comment",
    "team",
  ],
  taskPanel: ["taskPanel"],
  variant: ["variant", "flow", "task"],
};

function rereadAfter(written: readonly string[]): QueryKey[] {
  const read = written.map((module) => READ_AFTER[module]);
  return read.includes(undefined)
    ? [EVERYTHING]
    : [...new Set(read.flatMap((modules) => modules ?? []))].map((module) =>
        orpc[module].key(),
      );
}

function isUnder(queryKey: QueryKey, keys: readonly QueryKey[]): boolean {
  return keys.some((key) => partialMatchKey(queryKey, key));
}

function sharedKeys(
  keys: readonly QueryKey[],
  others: readonly QueryKey[],
): QueryKey[] {
  return [
    ...keys.filter((key) => isUnder(key, others)),
    ...others.filter((other) => isUnder(other, keys)),
  ];
}

function later(ms: number): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, ms);
  });
}

class OwedRereads {
  readonly #queryClient: QueryClient;
  readonly #signal: AbortSignal;
  readonly #changes = new WeakMap<Mutation, readonly UnsavedChange[]>();
  readonly #saved = new WeakSet<UnsavedChange>();
  readonly #asked = new WeakSet<UnsavedChange>();
  readonly #reading = new Set<readonly QueryKey[]>();
  #owed = new Map<string, QueryKey>();

  constructor(queryClient: QueryClient, signal: AbortSignal) {
    this.#queryClient = queryClient;
    this.#signal = signal;
    const mutations = queryClient.getMutationCache();
    const stop = mutations.subscribe((event) => {
      if (event.type === "updated" && STARTS_AND_ENDS.has(event.action.type)) {
        mutations
          .findAll({ predicate: (mutation) => mutation === event.mutation })
          .forEach((mutation) => {
            this.#oweWhatItCrossed(mutation);
          });
      }
      this.#readWhatCan();
    });
    signal.addEventListener("abort", stop, { once: true });
  }

  owe(queryKeys: readonly QueryKey[]): void {
    this.#add(queryKeys);
    this.#readWhatCan();
  }

  #add(queryKeys: readonly QueryKey[]): void {
    for (const queryKey of queryKeys) {
      this.#owed.set(hashKey(queryKey), queryKey);
    }
  }

  #oweWhatItCrossed(mutation: Mutation): void {
    if (mutation.meta?.unsavedChanges === undefined) {
      return;
    }
    const changed = this.#changesOf(mutation).map(({ queryKey }) => queryKey);
    for (const queryKeys of this.#reading) {
      this.#add(sharedKeys(queryKeys, changed));
    }
  }

  #readWhatCan(): void {
    if (this.#owed.size === 0 || this.#signal.aborted) {
      return;
    }
    const owed = [...this.#owed.values()];
    const unsaved = this.#unsaved();
    const held = unsaved.map(({ change }) => change.queryKey);
    this.#owed = new Map();
    this.#add(sharedKeys(owed, held));
    void this.#read(owed, held);
    for (const pending of unsaved) {
      if (sharedKeys(owed, [pending.change.queryKey]).length > 0) {
        void this.#readOnceSaved(pending);
      }
    }
  }

  async #read(
    owed: readonly QueryKey[],
    held: readonly QueryKey[],
  ): Promise<void> {
    if (owed.every((queryKey) => isUnder(queryKey, held))) {
      return;
    }
    this.#reading.add(owed);
    await this.#queryClient.invalidateQueries({
      predicate: ({ queryKey }) =>
        isUnder(queryKey, owed) && !isUnder(queryKey, held),
    });
    this.#reading.delete(owed);
  }

  async #readOnceSaved({ mutation, change }: Pending): Promise<void> {
    if (change.isSaved === undefined || this.#asked.has(change)) {
      return;
    }
    this.#asked.add(change);
    let wait = FIRST_ASK_AGAIN_MS;
    while (!(await change.isSaved(this.#signal).catch(() => false))) {
      await later(wait);
      wait *= 2;
      if (this.#signal.aborted || mutation.state.status !== "pending") {
        return;
      }
    }
    this.#saved.add(change);
    this.#readWhatCan();
  }

  #unsaved(): Pending[] {
    return this.#queryClient
      .getMutationCache()
      .findAll({ status: "pending" })
      .flatMap((mutation) =>
        this.#changesOf(mutation).map((change) => ({ mutation, change })),
      )
      .filter(({ change }) => !this.#saved.has(change));
  }

  #changesOf(mutation: Mutation): readonly UnsavedChange[] {
    const known = this.#changes.get(mutation);
    if (known !== undefined) {
      return known;
    }
    const changes = unsavedChangesOf(mutation);
    this.#changes.set(mutation, changes);
    return changes;
  }
}

async function follow(
  queryClient: QueryClient,
  signal: AbortSignal,
): Promise<void> {
  const rereads = new OwedRereads(queryClient, signal);
  const writes = await orpc.system.watchCommandWrites.call(undefined, {
    signal,
  });
  for await (const { modules } of writes) {
    rereads.owe(rereadAfter(modules));
  }
}

export function useCommandWriteFeed(): void {
  const queryClient = useQueryClient();
  useHostFeed({
    name: "commands that wrote",
    follow: (signal) => follow(queryClient, signal),
    rereads: taskListQuery().queryKey,
  });
}
