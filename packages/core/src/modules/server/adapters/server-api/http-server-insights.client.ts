import type { LoggerPort } from "@repo/core/modules/logging/adapters/logger/logger.port";
import { answerOf } from "@repo/core/modules/server/adapters/server-api/http-server-answer.mapper";
import {
  FORBIDDEN_REFUSALS,
  SET_STORAGE_POLICY_REFUSALS,
} from "@repo/core/modules/server/adapters/server-api/http-server-api.constants";
import type {
  ForbiddenRefusal,
  InsightsComments,
  InsightsConversations,
  InsightsFilterChoices,
  InsightsFilters,
  InsightsFrictions,
  InsightsFrictionsFilters,
  InsightsLoad,
  InsightsOverview,
  InsightsSkills,
  InsightsSkillsFilters,
  InsightsStorage,
  InsightsStorageFilters,
  ServerAnswer,
  ServerInsightsPort,
  SessionKey,
  SetStoragePolicyRefusal,
  StoragePolicyChange,
  StoragePolicyLimits,
  StoragePolicyPreview,
  StoragePolicySet,
  StorageStatus,
} from "@repo/core/modules/server/adapters/server-api/server-api.port";
import type { ServerHttpClient } from "@repo/core/modules/server/adapters/server-api/server-http.client";
import { z } from "zod";

const filterChoicesSchema = z.object({
  members: z.array(z.object({ id: z.string(), name: z.string() })),
  repos: z.array(z.string()),
});

const countSchema = z.number().int().min(0);

const frictionSchema = z.object({
  id: z.string(),
  sentence: z.string(),
  taskTitle: z.string().nullable(),
  repo: z.string(),
  memberId: z.string(),
  memberName: z.string().nullable(),
  at: z.string(),
});

const frictionsSchema = z.object({
  total: countSchema,
  rows: z.array(frictionSchema),
});

const copiedSchema = z.object({
  conversations: countSchema,
  tasks: countSchema,
  bytes: countSchema,
});

const conversationsSchema = z.object({
  conversations: countSchema,
  tasks: countSchema,
  storedBytes: countSchema,
  averageBytes: countSchema,
  byMember: z.array(
    copiedSchema.extend({ memberId: z.string(), name: z.string().nullable() }),
  ),
  byRepo: z.array(copiedSchema.extend({ repo: z.string().nullable() })),
});

const commentsSchema = z.object({
  threads: countSchema,
  previousThreads: countSchema,
  comments: countSchema,
  open: countSchema,
  documents: countSchema,
  byMember: z.array(
    z.object({
      memberId: z.string(),
      name: z.string().nullable(),
      threads: countSchema,
      comments: countSchema,
    }),
  ),
  byDocument: z.array(
    z.object({
      taskId: z.string(),
      taskTitle: z.string(),
      path: z.string(),
      repo: z.string(),
      threads: countSchema,
      open: countSchema,
      lastAt: z.string(),
    }),
  ),
});

const policyPreviewSchema = z.object({
  bytes: countSchema,
  count: countSchema,
  revision: countSchema,
});

const policySetSchema = z.object({ revision: countSchema });

const usedSkillSchema = z.object({
  skill: z.string(),
  level: z.enum(["org", "repo"]).catch("repo"),
  uses: countSchema,
});

const skillsSchema = z.object({
  skills: z.array(
    usedSkillSchema.extend({
      members: countSchema,
      byPerson: countSchema,
      byFlow: countSchema,
      byAgent: countSchema,
    }),
  ),
  flows: z.array(
    z.object({
      flow: z.string(),
      steps: z.number().int().min(1).nullable(),
      starts: countSchema,
      members: countSchema,
      reachedLast: countSchema,
    }),
  ),
});

const tileSchema = z.object({ current: countSchema, previous: countSchema });

const diskSchema = z.object({ total: countSchema, free: countSchema });

const overviewSchema = z.object({
  tiles: z.object({
    skillUses: tileSchema,
    flowStarts: tileSchema,
    frictions: tileSchema,
    conversations: tileSchema,
    comments: tileSchema,
  }),
  perDay: z.array(z.object({ day: z.string(), uses: countSchema })),
  topSkills: z.array(usedSkillSchema),
  latestFrictions: z.array(frictionSchema),
  stored: z
    .object({ bytes: countSchema, disk: diskSchema.nullable() })
    .nullable()
    .default(null),
});

const storageSchema = z.object({
  total: countSchema,
  disk: diskSchema.nullable(),
  perMonth: z.number().int().nullable(),
  curve: z.array(z.object({ day: z.string(), bytes: countSchema })),
  kinds: z.array(
    z.object({
      kind: z.string(),
      bytes: countSchema,
      count: countSchema,
      percent: countSchema.nullable(),
      runningOut: z.boolean(),
      policy: z.object({
        keep: z.boolean(),
        maxAgeDays: countSchema.nullable(),
        maxBytes: countSchema.nullable(),
        revision: countSchema,
      }),
    }),
  ),
});

const loadFiguresSchema = z.object({
  cpuMedian: z.number().min(0),
  cpuPeak: z.number().min(0),
  memoryPeak: countSchema,
});

const loadSchema = z.object({
  sharing: z.array(
    z.object({
      memberId: z.string(),
      name: z.string().nullable(),
      state: z.enum(["shares", "does-not-share", "unknown"]).catch("unknown"),
      lastHour: z.string().nullable(),
    }),
  ),
  tasks: z.array(
    loadFiguresSchema.extend({
      taskId: z.string(),
      title: z.string(),
      repo: z.string(),
    }),
  ),
  repos: z.array(loadFiguresSchema.extend({ repo: z.string() })),
  byVersion: z.array(
    loadFiguresSchema.extend({ version: z.string(), hours: countSchema }),
  ),
  byCommit: z.array(
    loadFiguresSchema.extend({
      commit: z.string(),
      hours: countSchema,
      lastSeenAt: z.string(),
    }),
  ),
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
      }),
    )
    .nullable(),
});

function sent({ period, repo, member }: InsightsFilters) {
  return {
    period,
    ...(repo === null ? {} : { repo }),
    ...(member === null ? {} : { member }),
  };
}

export class HttpServerInsightsClient implements ServerInsightsPort {
  public constructor(
    private readonly http: ServerHttpClient,
    private readonly logger: Pick<LoggerPort, "warn">,
  ) {}

  public async filters(
    key: SessionKey,
  ): Promise<ServerAnswer<InsightsFilterChoices, ForbiddenRefusal>> {
    const outcome = await this.http.call({
      key,
      send: (client, options) => client.insights.filters(undefined, options),
      schemaOf: () => filterChoicesSchema,
    });
    return answerOf(
      {
        procedure: "insights.filters",
        outcome,
        refusals: FORBIDDEN_REFUSALS,
        toValue: (choices) => choices,
      },
      this.logger,
    );
  }

  public async frictions(
    key: SessionKey,
    { search, ...filters }: InsightsFrictionsFilters,
  ): Promise<ServerAnswer<InsightsFrictions, ForbiddenRefusal>> {
    const outcome = await this.http.call({
      key,
      send: (client, options) =>
        client.insights.frictions({ ...sent(filters), search }, options),
      schemaOf: () => frictionsSchema,
    });
    return answerOf(
      {
        procedure: "insights.frictions",
        outcome,
        refusals: FORBIDDEN_REFUSALS,
        toValue: (frictions) => frictions,
      },
      this.logger,
    );
  }

  public async conversations(
    key: SessionKey,
    filters: InsightsFilters,
  ): Promise<ServerAnswer<InsightsConversations, ForbiddenRefusal>> {
    const outcome = await this.http.call({
      key,
      send: (client, options) =>
        client.insights.conversations(sent(filters), options),
      schemaOf: () => conversationsSchema,
    });
    return answerOf(
      {
        procedure: "insights.conversations",
        outcome,
        refusals: FORBIDDEN_REFUSALS,
        toValue: (conversations) => conversations,
      },
      this.logger,
    );
  }

  public async comments(
    key: SessionKey,
    filters: InsightsFilters,
  ): Promise<ServerAnswer<InsightsComments, ForbiddenRefusal>> {
    const outcome = await this.http.call({
      key,
      send: (client, options) =>
        client.insights.comments(sent(filters), options),
      schemaOf: () => commentsSchema,
    });
    return answerOf(
      {
        procedure: "insights.comments",
        outcome,
        refusals: FORBIDDEN_REFUSALS,
        toValue: (comments) => comments,
      },
      this.logger,
    );
  }

  public async skills(
    key: SessionKey,
    { level, caller, ...filters }: InsightsSkillsFilters,
  ): Promise<ServerAnswer<InsightsSkills, ForbiddenRefusal>> {
    const outcome = await this.http.call({
      key,
      send: (client, options) =>
        client.insights.skills(
          {
            ...sent(filters),
            ...(level === null ? {} : { level }),
            ...(caller === null ? {} : { caller }),
          },
          options,
        ),
      schemaOf: () => skillsSchema,
    });
    return answerOf(
      {
        procedure: "insights.skills",
        outcome,
        refusals: FORBIDDEN_REFUSALS,
        toValue: (skills) => skills,
      },
      this.logger,
    );
  }

  public async overview(
    key: SessionKey,
    filters: InsightsFilters,
  ): Promise<ServerAnswer<InsightsOverview, ForbiddenRefusal>> {
    const outcome = await this.http.call({
      key,
      send: (client, options) =>
        client.insights.overview(sent(filters), options),
      schemaOf: () => overviewSchema,
    });
    return answerOf(
      {
        procedure: "insights.overview",
        outcome,
        refusals: FORBIDDEN_REFUSALS,
        toValue: (overview) => overview,
      },
      this.logger,
    );
  }

  public async load(
    key: SessionKey,
    filters: InsightsFilters,
  ): Promise<ServerAnswer<InsightsLoad, ForbiddenRefusal>> {
    const outcome = await this.http.call({
      key,
      send: (client, options) => client.insights.load(sent(filters), options),
      schemaOf: () => loadSchema,
    });
    return answerOf(
      {
        procedure: "insights.load",
        outcome,
        refusals: FORBIDDEN_REFUSALS,
        toValue: (load) => load,
      },
      this.logger,
    );
  }

  public async storage(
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

  public async storageStatus(
    key: SessionKey,
  ): Promise<ServerAnswer<StorageStatus>> {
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

  public async previewStoragePolicy(
    key: SessionKey,
    { kind, keep, maxAgeDays, maxBytes }: StoragePolicyLimits,
  ): Promise<ServerAnswer<StoragePolicyPreview, ForbiddenRefusal>> {
    const outcome = await this.http.call({
      key,
      send: (client, options) =>
        client.storage.previewPolicy(
          { kind, keep, maxAgeDays, maxBytes },
          options,
        ),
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

  public async setStoragePolicy(
    key: SessionKey,
    change: StoragePolicyChange,
  ): Promise<ServerAnswer<StoragePolicySet, SetStoragePolicyRefusal>> {
    const { kind, keep, maxAgeDays, maxBytes, confirmed, revision } = change;
    const outcome = await this.http.call({
      key,
      send: (client, options) =>
        client.storage.setPolicy(
          { kind, keep, maxAgeDays, maxBytes, confirmed, revision },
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
}
