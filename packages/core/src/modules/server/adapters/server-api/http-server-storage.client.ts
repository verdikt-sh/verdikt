import type { LoggerPort } from "@repo/core/modules/logging/adapters/logger/logger.port";
import { answerOf } from "@repo/core/modules/server/adapters/server-api/http-server-answer.mapper";
import {
  FORBIDDEN_REFUSALS,
  SET_STORAGE_LIMIT_REFUSALS,
  SET_STORAGE_POLICY_REFUSALS,
  UNDO_STORAGE_POLICY_REFUSALS,
} from "@repo/core/modules/server/adapters/server-api/http-server-api.constants";
import type { ServerHttpClient } from "@repo/core/modules/server/adapters/server-api/server-http.client";
import type { ForbiddenRefusal } from "@repo/core/modules/server/domain/server/server-answer.types";
import type {
  InsightsStorage,
  InsightsStorageFilters,
  ServerStoragePort,
  SetStorageLimitRefusal,
  SetStoragePolicyRefusal,
  StorageBreakdown,
  StorageLimitChange,
  StorageLimitPreview,
  StorageLimitSet,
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
import { z } from "zod";

const countSchema = z.number().int().min(0);

const policyRulesSchema = z.object({
  keep: z.boolean(),
  maxAgeDays: countSchema.nullable(),
  afterArchiveDays: countSchema.nullable().default(null),
  maxBytes: countSchema.nullable(),
  whenFull: z.enum(["delete", "stop"]).catch("delete"),
});

const storedKindSchema = z.object({
  kind: z.string(),
  bytes: countSchema,
  count: countSchema,
  percent: countSchema.nullable(),
  runningOut: z.boolean(),
  policy: policyRulesSchema.extend({ revision: countSchema }),
  heldBytes: countSchema.nullable().default(null),
  canStop: z.boolean().default(false),
  pending: z
    .object({
      effectiveAt: z.string(),
      bytes: countSchema,
      count: countSchema,
      replaces: policyRulesSchema,
    })
    .nullable()
    .default(null),
});

const storageSchema = z.object({
  total: countSchema,
  disk: z.object({ total: countSchema, free: countSchema }).nullable(),
  perMonth: z.number().int().nullable(),
  curve: z.array(z.object({ day: z.string(), bytes: countSchema })),
  kinds: z.array(storedKindSchema),
  fixedKinds: z
    .array(
      z.object({ kind: z.string(), bytes: countSchema, count: countSchema }),
    )
    .default([]),
  limit: z
    .object({
      maxBytes: countSchema.nullable(),
      percent: countSchema.nullable(),
      runningOut: z.boolean(),
      revision: countSchema,
      pending: z
        .object({
          effectiveAt: z.string(),
          bytes: countSchema,
          replaces: countSchema.nullable(),
        })
        .nullable()
        .default(null),
    })
    .nullable()
    .default(null),
  heldUntil: z.string().nullable().default(null),
});

const storageStatusSchema = z.object({
  runningOut: z.boolean(),
  since: z.string().nullable(),
  detail: z
    .array(
      z.object({
        subject: z.string(),
        bytes: countSchema,
        limit: countSchema,
        percent: countSchema,
        perMonth: z.number().int().nullable(),
        fullInDays: countSchema.nullable(),
        since: z.string(),
        whenFull: z.enum(["delete", "stop"]).catch("delete"),
      }),
    )
    .nullable(),
  pending: z
    .array(
      z.object({
        subject: z.string(),
        bytes: countSchema,
        effectiveAt: z.string(),
      }),
    )
    .default([]),
});

const policyPreviewSchema = z.object({
  bytes: countSchema,
  count: countSchema,
  revision: countSchema,
  heldBytes: countSchema.nullable().default(null),
  effectiveAt: z.string().nullable().default(null),
});

const limitPreviewSchema = z.object({
  bytes: countSchema,
  effectiveAt: z.string().nullable(),
});

const policiesSchema = z.object({
  kinds: z.array(
    z.object({
      kind: z.string(),
      policy: policyRulesSchema,
      pending: z
        .object({ effectiveAt: z.string(), replaces: policyRulesSchema })
        .nullable(),
    }),
  ),
  limit: z.object({
    maxBytes: countSchema.nullable(),
    pending: z
      .object({ effectiveAt: z.string(), replaces: countSchema.nullable() })
      .nullable(),
  }),
  heldUntil: z.string().nullable().default(null),
  now: z.string(),
});

const policySetSchema = z.object({
  revision: countSchema,
  effectiveAt: z.string().nullable().default(null),
});

const shareSchema = z.object({ bytes: countSchema, count: countSchema });

const breakdownSchema = z.object({
  byMember: z.array(
    shareSchema.extend({
      memberId: z.string().nullable(),
      name: z.string().nullable(),
    }),
  ),
  byRepo: z.array(shareSchema.extend({ repo: z.string().nullable() })),
  byTaskState: z.array(
    shareSchema.extend({
      state: z
        .enum([
          "open",
          "archived-under-90-days",
          "archived-over-90-days",
          "unknown",
        ])
        .catch("unknown"),
    }),
  ),
});

function limitsOf(limits: StoragePolicyLimits): StoragePolicyLimits {
  return {
    kind: limits.kind,
    keep: limits.keep,
    maxAgeDays: limits.maxAgeDays,
    afterArchiveDays: limits.afterArchiveDays,
    maxBytes: limits.maxBytes,
    whenFull: limits.whenFull,
  };
}

export class HttpServerStorageClient implements ServerStoragePort {
  public constructor(
    private readonly http: ServerHttpClient,
    private readonly logger: Pick<LoggerPort, "warn">,
  ) {}

  public async read(
    key: SessionKey,
    { period }: InsightsStorageFilters,
  ): Promise<ServerAnswer<InsightsStorage, ForbiddenRefusal>> {
    const outcome = await this.http.call({
      key,
      send: (client, options) => client.storage.read({ period }, options),
      schemaOf: () => storageSchema,
    });
    return answerOf(
      {
        procedure: "storage.read",
        outcome,
        refusals: FORBIDDEN_REFUSALS,
        toValue: (storage) => storage,
      },
      this.logger,
    );
  }

  public async status(key: SessionKey): Promise<ServerAnswer<StorageStatus>> {
    const outcome = await this.http.call({
      key,
      send: (client, options) => client.storage.status(undefined, options),
      schemaOf: () => storageStatusSchema,
    });
    return answerOf(
      {
        procedure: "storage.status",
        outcome,
        refusals: [],
        toValue: (status) => status,
      },
      this.logger,
    );
  }

  public async policies(
    key: SessionKey,
  ): Promise<ServerAnswer<StoragePolicies>> {
    const outcome = await this.http.call({
      key,
      send: (client, options) => client.storage.policies(undefined, options),
      schemaOf: () => policiesSchema,
    });
    return answerOf(
      {
        procedure: "storage.policies",
        outcome,
        refusals: [],
        toValue: ({ kinds, limit, heldUntil, now }) => ({
          kinds: kinds.map(({ kind, policy, pending }) => ({
            ...policy,
            kind,
            pending,
          })),
          limit,
          heldUntil,
          now,
        }),
      },
      this.logger,
    );
  }

  public async previewPolicy(
    key: SessionKey,
    limits: StoragePolicyLimits,
  ): Promise<ServerAnswer<StoragePolicyPreview, ForbiddenRefusal>> {
    const outcome = await this.http.call({
      key,
      send: (client, options) =>
        client.storage.previewPolicy(limitsOf(limits), options),
      schemaOf: () => policyPreviewSchema,
    });
    return answerOf(
      {
        procedure: "storage.previewPolicy",
        outcome,
        refusals: FORBIDDEN_REFUSALS,
        toValue: (preview) => preview,
      },
      this.logger,
    );
  }

  public async setPolicy(
    key: SessionKey,
    { confirmed, revision, ...limits }: StoragePolicyChange,
  ): Promise<ServerAnswer<StoragePolicySet, SetStoragePolicyRefusal>> {
    const outcome = await this.http.call({
      key,
      send: (client, options) =>
        client.storage.setPolicy(
          { ...limitsOf(limits), confirmed, revision },
          options,
        ),
      schemaOf: () => policySetSchema,
    });
    return answerOf(
      {
        procedure: "storage.setPolicy",
        outcome,
        refusals: SET_STORAGE_POLICY_REFUSALS,
        toValue: (set) => set,
      },
      this.logger,
    );
  }

  public async undoPolicy(
    key: SessionKey,
    { kind, revision }: StoragePolicyUndo,
  ): Promise<ServerAnswer<StoragePolicySet, UndoStoragePolicyRefusal>> {
    const outcome = await this.http.call({
      key,
      send: (client, options) =>
        client.storage.undoPolicy({ kind, revision }, options),
      schemaOf: () => policySetSchema,
    });
    return answerOf(
      {
        procedure: "storage.undoPolicy",
        outcome,
        refusals: UNDO_STORAGE_POLICY_REFUSALS,
        toValue: (set) => set,
      },
      this.logger,
    );
  }

  public async previewLimit(
    key: SessionKey,
    maxBytes: number | null,
  ): Promise<ServerAnswer<StorageLimitPreview, ForbiddenRefusal>> {
    const outcome = await this.http.call({
      key,
      send: (client, options) =>
        client.storage.previewLimit({ maxBytes }, options),
      schemaOf: () => limitPreviewSchema,
    });
    return answerOf(
      {
        procedure: "storage.previewLimit",
        outcome,
        refusals: FORBIDDEN_REFUSALS,
        toValue: (preview) => preview,
      },
      this.logger,
    );
  }

  public async setLimit(
    key: SessionKey,
    { maxBytes, revision }: StorageLimitChange,
  ): Promise<ServerAnswer<StorageLimitSet, SetStorageLimitRefusal>> {
    const outcome = await this.http.call({
      key,
      send: (client, options) =>
        client.storage.setLimit({ maxBytes, revision }, options),
      schemaOf: () => z.object({ revision: countSchema }),
    });
    return answerOf(
      {
        procedure: "storage.setLimit",
        outcome,
        refusals: SET_STORAGE_LIMIT_REFUSALS,
        toValue: (set) => set,
      },
      this.logger,
    );
  }

  public async breakdown(
    key: SessionKey,
  ): Promise<ServerAnswer<StorageBreakdown, ForbiddenRefusal>> {
    const outcome = await this.http.call({
      key,
      send: (client, options) => client.storage.breakdown(undefined, options),
      schemaOf: () => breakdownSchema,
    });
    return answerOf(
      {
        procedure: "storage.breakdown",
        outcome,
        refusals: FORBIDDEN_REFUSALS,
        toValue: (breakdown) => breakdown,
      },
      this.logger,
    );
  }
}
