import {
  type Denied,
  refused,
  type Unidentified,
} from "@repo/core/modules/server/adapters/server-api/fake-server-api.constants";
import type { Granted } from "@repo/core/modules/server/adapters/server-api/fake-server-api.types";
import type { ForbiddenRefusal } from "@repo/core/modules/server/domain/server/server-answer.types";
import type {
  CurrentStoragePolicy,
  InsightsStorage,
  InsightsStorageFilters,
  PrunableKind,
  ServerStoragePort,
  SetStorageLimitRefusal,
  SetStoragePolicyRefusal,
  StorageBreakdown,
  StorageLimit,
  StorageLimitChange,
  StorageLimitPreview,
  StorageLimitSet,
  StoragePendingDeletion,
  StoragePolicies,
  StoragePolicyChange,
  StoragePolicyLimits,
  StoragePolicyPreview,
  StoragePolicySet,
  StoragePolicyUndo,
  StorageStatus,
  UndoStoragePolicyRefusal,
} from "@repo/core/modules/server/domain/server/server-storage.types";
import type {
  ServerAnswer,
  SessionKey,
} from "@repo/core/modules/server/domain/server/server.types";
import { STORAGE_POLICIES_FEATURE } from "@repo/server-contract/protocol";

const UNDO_MS = 7 * 86_400_000;

const NO_STORAGE: Omit<InsightsStorage, "heldUntil"> = {
  total: 0,
  disk: null,
  perMonth: null,
  curve: [],
  kinds: [],
  fixedKinds: [],
  limit: null,
};

function undoneUntil(): string {
  return new Date(Date.now() + UNDO_MS).toISOString();
}

function waits({ script }: Granted): boolean {
  return (
    script.insights.leaving.count > 0 &&
    script.features.includes(STORAGE_POLICIES_FEATURE)
  );
}

function pendingUnder(
  maxBytes: number | null,
  total: number,
): { bytes: number; effectiveAt: string } | null {
  return maxBytes === null || maxBytes >= total
    ? null
    : { bytes: total - maxBytes, effectiveAt: undoneUntil() };
}

export class FakeStorageShelf implements ServerStoragePort {
  private readonly set = new Map<string, CurrentStoragePolicy>();
  private readonly pending = new Map<string, StoragePendingDeletion>();
  private limit: StorageLimit | null = null;

  public constructor(
    private readonly readers: {
      actor: (session: SessionKey) => Promise<Granted | Denied>;
      member: (session: SessionKey) => Promise<Granted | Unidentified>;
    },
  ) {}

  public async read(
    session: SessionKey,
    _filters: InsightsStorageFilters,
  ): Promise<ServerAnswer<InsightsStorage, ForbiddenRefusal>> {
    const granted = await this.readers.actor(session);
    return "failure" in granted
      ? granted
      : { ok: true, value: this.stored(granted) };
  }

  public async status(
    session: SessionKey,
  ): Promise<ServerAnswer<StorageStatus>> {
    const granted = await this.readers.member(session);
    if ("failure" in granted) {
      return granted;
    }
    const { alerts } = granted.script.insights;
    return {
      ok: true,
      value: {
        runningOut: alerts.length > 0,
        since:
          alerts
            .map(({ since }) => since)
            .toSorted()
            .at(-1) ?? null,
        detail: granted.account.role === "member" ? null : alerts,
        pending: this.pendingDeletions(),
      },
    };
  }

  public async policies(
    session: SessionKey,
  ): Promise<ServerAnswer<StoragePolicies>> {
    const granted = await this.readers.member(session);
    if ("failure" in granted) {
      return granted;
    }
    const { kinds, limit, heldUntil } = this.stored(granted);
    return {
      ok: true,
      value: {
        kinds: kinds.map(
          ({ kind, policy: { revision: _revision, ...rules }, pending }) => ({
            kind,
            ...rules,
            pending:
              pending === null
                ? null
                : {
                    effectiveAt: pending.effectiveAt,
                    replaces: pending.replaces,
                  },
          }),
        ),
        limit: {
          maxBytes: limit?.maxBytes ?? null,
          pending:
            limit?.pending == null
              ? null
              : {
                  effectiveAt: limit.pending.effectiveAt,
                  replaces: limit.pending.replaces,
                },
        },
        heldUntil,
        now: new Date().toISOString(),
      },
    };
  }

  public async previewPolicy(
    session: SessionKey,
    { kind }: StoragePolicyLimits,
  ): Promise<ServerAnswer<StoragePolicyPreview, ForbiddenRefusal>> {
    const granted = await this.readers.actor(session);
    if ("failure" in granted) {
      return granted;
    }
    const { leaving } = granted.script.insights;
    return {
      ok: true,
      value: {
        ...leaving,
        revision: this.policyOf(granted, kind).revision,
        effectiveAt: waits(granted) ? undoneUntil() : null,
      },
    };
  }

  public async setPolicy(
    session: SessionKey,
    { kind, confirmed, revision, ...rules }: StoragePolicyChange,
  ): Promise<ServerAnswer<StoragePolicySet, SetStoragePolicyRefusal>> {
    const granted = await this.readers.actor(session);
    if ("failure" in granted) {
      return granted;
    }
    const before = this.policyOf(granted, kind);
    if (before.revision !== revision) {
      return refused("policy-changed");
    }
    const { heldBytes: _held, ...leaving } = granted.script.insights.leaving;
    if (!confirmed && leaving.count > 0) {
      return refused("confirmation-needed");
    }
    const next = revision + 1;
    this.set.set(kind, { ...rules, revision: next });
    if (!waits(granted)) {
      return { ok: true, value: { revision: next, effectiveAt: null } };
    }
    const effectiveAt = undoneUntil();
    const { revision: _revision, ...replaces } = before;
    this.pending.set(kind, {
      ...leaving,
      effectiveAt,
      replaces: this.pending.get(kind)?.replaces ?? replaces,
    });
    return { ok: true, value: { revision: next, effectiveAt } };
  }

  public async undoPolicy(
    session: SessionKey,
    { kind, revision: read }: StoragePolicyUndo,
  ): Promise<ServerAnswer<StoragePolicySet, UndoStoragePolicyRefusal>> {
    const granted = await this.readers.actor(session);
    if ("failure" in granted) {
      return granted;
    }
    const waiting = this.pending.get(kind) ?? null;
    if (waiting === null) {
      return refused("nothing-pending");
    }
    const { revision: current } = this.policyOf(granted, kind);
    if (current !== read) {
      return refused("policy-changed");
    }
    const revision = current + 1;
    this.set.set(kind, { ...waiting.replaces, revision });
    this.pending.delete(kind);
    return { ok: true, value: { revision, effectiveAt: null } };
  }

  public async previewLimit(
    session: SessionKey,
    maxBytes: number | null,
  ): Promise<ServerAnswer<StorageLimitPreview, ForbiddenRefusal>> {
    const granted = await this.readers.actor(session);
    if ("failure" in granted) {
      return granted;
    }
    const pending = pendingUnder(maxBytes, this.stored(granted).total);
    return { ok: true, value: pending ?? { bytes: 0, effectiveAt: null } };
  }

  public async setLimit(
    session: SessionKey,
    { maxBytes, revision }: StorageLimitChange,
  ): Promise<ServerAnswer<StorageLimitSet, SetStorageLimitRefusal>> {
    const granted = await this.readers.actor(session);
    if ("failure" in granted) {
      return granted;
    }
    const { limit, total } = this.stored(granted);
    if ((limit?.revision ?? 0) !== revision) {
      return refused("policy-changed");
    }
    const next = revision + 1;
    const pending = pendingUnder(maxBytes, total);
    const percent =
      maxBytes === null ? null : Math.round((total / maxBytes) * 100);
    this.limit = {
      maxBytes,
      percent,
      runningOut: percent !== null && percent >= 80,
      revision: next,
      pending:
        pending === null
          ? null
          : {
              ...pending,
              replaces: limit?.pending?.replaces ?? limit?.maxBytes ?? null,
            },
    };
    return { ok: true, value: { revision: next } };
  }

  public async breakdown(
    session: SessionKey,
  ): Promise<ServerAnswer<StorageBreakdown, ForbiddenRefusal>> {
    const granted = await this.readers.actor(session);
    return "failure" in granted
      ? granted
      : { ok: true, value: granted.script.insights.breakdown };
  }

  private pendingDeletions(): StorageStatus["pending"] {
    const limit = this.limit?.pending ?? null;
    const waiting = new Map<string, { bytes: number; effectiveAt: string }>(
      this.pending,
    );
    if (limit !== null) {
      waiting.set("total", limit);
    }
    return [...waiting].map(([subject, { bytes, effectiveAt }]) => ({
      subject,
      bytes,
      effectiveAt,
    }));
  }

  private stored({ script }: Granted): InsightsStorage {
    const storage = script.insights.storage ?? NO_STORAGE;
    return {
      ...storage,
      kinds: storage.kinds.map((stored) => ({
        ...stored,
        policy: this.set.get(stored.kind) ?? stored.policy,
        pending: this.pending.get(stored.kind) ?? stored.pending,
      })),
      limit: this.limit ?? storage.limit,
      heldUntil: script.insights.heldUntil,
    };
  }

  private policyOf(granted: Granted, kind: PrunableKind): CurrentStoragePolicy {
    const stored = this.stored(granted).kinds.find((one) => one.kind === kind);
    return (
      this.set.get(kind) ??
      stored?.policy ?? {
        keep: true,
        maxAgeDays: null,
        afterArchiveDays: null,
        maxBytes: null,
        whenFull: "delete",
        revision: 1,
      }
    );
  }
}
