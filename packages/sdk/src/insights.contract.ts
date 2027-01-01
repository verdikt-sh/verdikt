import { eventIterator, oc } from "@orpc/contract";
import { z } from "zod";

import {
  insightsPolicyRulesSchema,
  insightsStorageLimitInputSchema,
  insightsStorageLimitPreviewInputSchema,
  insightsStorageLimitPreviewSchema,
  insightsStorageLimitSchema,
  insightsStorageLimitSetSchema,
  insightsStoragePoliciesSchema,
  storageWhenFullSchema,
} from "./insights-policies.js";
import {
  organisationIdSchema,
  organisationInputSchema,
} from "./server.contract.js";

export const filterValueSchema = z.string().min(1).max(500);

export const insightsPeriodSchema = z.enum(["7d", "30d", "90d", "1y"]);

export const insightsFilterChoicesSchema = z.strictObject({
  members: z.array(z.strictObject({ id: z.string(), name: z.string() })),
  repos: z.array(z.string()),
});

export const insightsFiltersInputSchema = z.strictObject({
  orgId: organisationIdSchema,
  period: insightsPeriodSchema,
  repo: filterValueSchema.nullable(),
  member: filterValueSchema.nullable(),
});

export const insightsFrictionsInputSchema = insightsFiltersInputSchema.extend({
  search: z.string().max(200),
});

export const insightsFrictionSchema = z.strictObject({
  id: z.string(),
  sentence: z.string(),
  taskTitle: z.string().nullable(),
  repo: z.string(),
  memberId: z.string(),
  memberName: z.string().nullable(),
  at: z.string(),
});

export const insightsFrictionsSchema = z.strictObject({
  total: z.number().int().min(0),
  rows: z.array(insightsFrictionSchema),
});

export const insightsMemberConversationsSchema = z.strictObject({
  memberId: z.string(),
  name: z.string().nullable(),
  conversations: z.number().int().min(0),
  tasks: z.number().int().min(0),
  bytes: z.number().int().min(0),
});

export const insightsRepoConversationsSchema = z.strictObject({
  repo: z.string().nullable(),
  conversations: z.number().int().min(0),
  tasks: z.number().int().min(0),
  bytes: z.number().int().min(0),
});

export const insightsConversationsSchema = z.strictObject({
  conversations: z.number().int().min(0),
  tasks: z.number().int().min(0),
  storedBytes: z.number().int().min(0),
  averageBytes: z.number().int().min(0),
  byMember: z.array(insightsMemberConversationsSchema),
  byRepo: z.array(insightsRepoConversationsSchema),
});

export const insightsMemberCommentsSchema = z.strictObject({
  memberId: z.string(),
  name: z.string().nullable(),
  threads: z.number().int().min(0),
  comments: z.number().int().min(0),
});

export const insightsDocumentCommentsSchema = z.strictObject({
  taskId: z.string(),
  taskTitle: z.string(),
  path: z.string(),
  repo: z.string(),
  threads: z.number().int().min(0),
  open: z.number().int().min(0),
  lastAt: z.string(),
});

export const insightsCommentsSchema = z.strictObject({
  threads: z.number().int().min(0),
  previousThreads: z.number().int().min(0),
  comments: z.number().int().min(0),
  open: z.number().int().min(0),
  documents: z.number().int().min(0),
  byMember: z.array(insightsMemberCommentsSchema),
  byDocument: z.array(insightsDocumentCommentsSchema),
});

export const insightsSkillLevelSchema = z.enum(["org", "repo"]);

export const insightsSkillCallerSchema = z.enum(["person", "flow", "agent"]);

export const insightsSkillsInputSchema = insightsFiltersInputSchema.extend({
  level: insightsSkillLevelSchema.nullable(),
  caller: insightsSkillCallerSchema.nullable(),
});

export const insightsUsedSkillSchema = z.strictObject({
  skill: z.string(),
  level: insightsSkillLevelSchema,
  uses: z.number().int().min(0),
});

export const insightsSkillSchema = insightsUsedSkillSchema.extend({
  members: z.number().int().min(0),
  byPerson: z.number().int().min(0),
  byFlow: z.number().int().min(0),
  byAgent: z.number().int().min(0),
});

export const insightsFlowSchema = z.strictObject({
  flow: z.string(),
  steps: z.number().int().min(1).nullable(),
  starts: z.number().int().min(0),
  members: z.number().int().min(0),
  reachedLast: z.number().int().min(0),
});

export const insightsSkillsSchema = z.strictObject({
  skills: z.array(insightsSkillSchema),
  flows: z.array(insightsFlowSchema),
});

export const insightsTileSchema = z.strictObject({
  current: z.number().int().min(0),
  previous: z.number().int().min(0),
});

export const insightsDaySchema = z.strictObject({
  day: z.string(),
  uses: z.number().int().min(0),
});

export const insightsDiskSchema = z.strictObject({
  total: z.number().int().min(0),
  free: z.number().int().min(0),
});

export const insightsOverviewSchema = z.strictObject({
  tiles: z.strictObject({
    skillUses: insightsTileSchema,
    flowStarts: insightsTileSchema,
    frictions: insightsTileSchema,
    conversations: insightsTileSchema,
    comments: insightsTileSchema,
  }),
  perDay: z.array(insightsDaySchema),
  topSkills: z.array(insightsUsedSkillSchema),
  latestFrictions: z.array(insightsFrictionSchema),
  stored: z
    .strictObject({
      bytes: z.number().int().min(0),
      disk: insightsDiskSchema.nullable(),
    })
    .nullable(),
});

export const insightsLoadSharingSchema = z.strictObject({
  memberId: z.string(),
  name: z.string().nullable(),
  state: z.enum(["shares", "does-not-share", "unknown"]),
  lastHour: z.string().nullable(),
});

export const insightsTaskLoadSchema = z.strictObject({
  taskId: z.string(),
  title: z.string(),
  repo: z.string(),
  cpuMedian: z.number().min(0),
  cpuPeak: z.number().min(0),
  memoryPeak: z.number().int().min(0),
});

export const insightsRepoLoadSchema = z.strictObject({
  repo: z.string(),
  cpuMedian: z.number().min(0),
  cpuPeak: z.number().min(0),
  memoryPeak: z.number().int().min(0),
});

export const insightsVersionLoadSchema = z.strictObject({
  version: z.string(),
  hours: z.number().int().min(0),
  cpuMedian: z.number().min(0),
  cpuPeak: z.number().min(0),
  memoryPeak: z.number().int().min(0),
});

export const insightsCommitLoadSchema = z.strictObject({
  commit: z.string(),
  hours: z.number().int().min(0),
  lastSeenAt: z.string(),
  cpuMedian: z.number().min(0),
  cpuPeak: z.number().min(0),
  memoryPeak: z.number().int().min(0),
});

export const insightsLoadSchema = z.strictObject({
  sharing: z.array(insightsLoadSharingSchema),
  tasks: z.array(insightsTaskLoadSchema),
  repos: z.array(insightsRepoLoadSchema),
  byVersion: z.array(insightsVersionLoadSchema),
  byCommit: z.array(insightsCommitLoadSchema),
});

export const insightsStorageInputSchema = insightsFiltersInputSchema.pick({
  orgId: true,
  period: true,
});

export const insightsPendingDeletionSchema = z.strictObject({
  effectiveAt: z.string(),
  bytes: z.number().int().min(0),
  count: z.number().int().min(0),
  replaces: insightsPolicyRulesSchema,
});

export const insightsStoredKindSchema = z.strictObject({
  kind: z.string(),
  bytes: z.number().int().min(0),
  count: z.number().int().min(0),
  percent: z.number().int().min(0).nullable(),
  runningOut: z.boolean(),
  policy: insightsPolicyRulesSchema.extend({
    revision: z.number().int().min(0),
  }),
  heldBytes: z.number().int().min(0).nullable(),
  canStop: z.boolean(),
  pending: insightsPendingDeletionSchema.nullable(),
});

export const insightsStorageSchema = z.strictObject({
  total: z.number().int().min(0),
  disk: insightsDiskSchema.nullable(),
  perMonth: z.number().int().nullable(),
  curve: z.array(
    z.strictObject({ day: z.string(), bytes: z.number().int().min(0) }),
  ),
  kinds: z.array(insightsStoredKindSchema),
  fixedKinds: z.array(
    z.strictObject({
      kind: z.string(),
      bytes: z.number().int().min(0),
      count: z.number().int().min(0),
    }),
  ),
  limit: insightsStorageLimitSchema.nullable(),
  heldUntil: z.string().nullable(),
});

export const insightsPrunableKindSchema = z.enum([
  "conversations",
  "documents",
  "comments",
  "frictions",
  "skill-uses",
  "load",
  "replaced-documents",
]);

export const insightsStorageLimitsInputSchema = z.strictObject({
  orgId: organisationIdSchema,
  kind: insightsPrunableKindSchema,
  keep: z.boolean(),
  maxAgeDays: z.number().int().min(1).max(3650).nullable(),
  afterArchiveDays: z.number().int().min(1).max(3650).nullable(),
  maxBytes: z.number().int().min(1).nullable(),
  whenFull: storageWhenFullSchema,
});

export const insightsStoragePreviewSchema = z.strictObject({
  bytes: z.number().int().min(0),
  count: z.number().int().min(0),
  revision: z.number().int().min(0),
  heldBytes: z.number().int().min(0).nullable(),
  effectiveAt: z.string().nullable(),
});

export const insightsStoragePolicyInputSchema =
  insightsStorageLimitsInputSchema.extend({
    confirmed: z.boolean(),
    revision: z.number().int().min(0),
  });

export const insightsStoragePolicySchema = z.strictObject({
  revision: z.number().int().min(0),
  effectiveAt: z.string().nullable(),
});

export const insightsUndoStoragePolicyInputSchema = z.strictObject({
  orgId: organisationIdSchema,
  kind: insightsPrunableKindSchema,
  revision: z.number().int().min(0),
});

export const insightsStoredShareSchema = z.strictObject({
  bytes: z.number().int().min(0),
  count: z.number().int().min(0),
});

export const insightsStorageBreakdownSchema = z.strictObject({
  byMember: z.array(
    insightsStoredShareSchema.extend({
      memberId: z.string().nullable(),
      name: z.string().nullable(),
    }),
  ),
  byRepo: z.array(
    insightsStoredShareSchema.extend({ repo: z.string().nullable() }),
  ),
  byTaskState: z.array(
    insightsStoredShareSchema.extend({
      state: z.enum([
        "open",
        "archived-under-90-days",
        "archived-over-90-days",
        "unknown",
      ]),
    }),
  ),
});

export const insightsStorageAlertSchema = z.strictObject({
  subject: z.string(),
  bytes: z.number().int().min(0),
  limit: z.number().int().min(0),
  percent: z.number().int().min(0),
  perMonth: z.number().int().nullable(),
  fullInDays: z.number().int().min(0).nullable(),
  since: z.string(),
  whenFull: storageWhenFullSchema,
});

export const insightsStorageStatusSchema = z.strictObject({
  orgId: organisationIdSchema,
  storageNumber: z.number().int().min(0).nullable(),
  runningOut: z.boolean(),
  since: z.string().nullable(),
  detail: z.array(insightsStorageAlertSchema).nullable(),
  pending: z.array(
    z.strictObject({
      subject: z.string(),
      bytes: z.number().int().min(0),
      effectiveAt: z.string(),
    }),
  ),
});

export const insightsStorageStatusesSchema = z.strictObject({
  organisations: z.array(insightsStorageStatusSchema),
  next: z.number().int().nonnegative(),
});

export const watchStorageStatusInputSchema = z.strictObject({
  after: z.number().int().nonnegative(),
});

export const insightsContract = {
  filters: oc
    .input(organisationInputSchema)
    .output(insightsFilterChoicesSchema),
  frictions: oc
    .input(insightsFrictionsInputSchema)
    .output(insightsFrictionsSchema),
  conversations: oc
    .input(insightsFiltersInputSchema)
    .output(insightsConversationsSchema),
  comments: oc.input(insightsFiltersInputSchema).output(insightsCommentsSchema),
  skills: oc.input(insightsSkillsInputSchema).output(insightsSkillsSchema),
  overview: oc.input(insightsFiltersInputSchema).output(insightsOverviewSchema),
  load: oc.input(insightsFiltersInputSchema).output(insightsLoadSchema),
  storage: oc.input(insightsStorageInputSchema).output(insightsStorageSchema),
  storagePolicies: oc
    .input(organisationInputSchema)
    .output(insightsStoragePoliciesSchema),
  previewStoragePolicy: oc
    .input(insightsStorageLimitsInputSchema)
    .output(insightsStoragePreviewSchema),
  setStoragePolicy: oc
    .input(insightsStoragePolicyInputSchema)
    .output(insightsStoragePolicySchema),
  undoStoragePolicy: oc
    .input(insightsUndoStoragePolicyInputSchema)
    .output(insightsStoragePolicySchema),
  previewStorageLimit: oc
    .input(insightsStorageLimitPreviewInputSchema)
    .output(insightsStorageLimitPreviewSchema),
  setStorageLimit: oc
    .input(insightsStorageLimitInputSchema)
    .output(insightsStorageLimitSetSchema),
  storageBreakdown: oc
    .input(organisationInputSchema)
    .output(insightsStorageBreakdownSchema),
  watchStorageStatus: oc
    .input(watchStorageStatusInputSchema)
    .output(eventIterator(insightsStorageStatusesSchema)),
};

export type InsightsPeriod = z.infer<typeof insightsPeriodSchema>;
export type InsightsFilterChoices = z.infer<typeof insightsFilterChoicesSchema>;
export type InsightsFrictionsInput = z.infer<
  typeof insightsFrictionsInputSchema
>;
export type InsightsFriction = z.infer<typeof insightsFrictionSchema>;
export type InsightsFrictions = z.infer<typeof insightsFrictionsSchema>;
export type InsightsFiltersInput = z.infer<typeof insightsFiltersInputSchema>;
export type InsightsMemberConversations = z.infer<
  typeof insightsMemberConversationsSchema
>;
export type InsightsRepoConversations = z.infer<
  typeof insightsRepoConversationsSchema
>;
export type InsightsConversations = z.infer<typeof insightsConversationsSchema>;
export type InsightsMemberComments = z.infer<
  typeof insightsMemberCommentsSchema
>;
export type InsightsDocumentComments = z.infer<
  typeof insightsDocumentCommentsSchema
>;
export type InsightsComments = z.infer<typeof insightsCommentsSchema>;
export type InsightsSkillLevel = z.infer<typeof insightsSkillLevelSchema>;
export type InsightsSkillCaller = z.infer<typeof insightsSkillCallerSchema>;
export type InsightsSkillsInput = z.infer<typeof insightsSkillsInputSchema>;
export type InsightsUsedSkill = z.infer<typeof insightsUsedSkillSchema>;
export type InsightsSkill = z.infer<typeof insightsSkillSchema>;
export type InsightsFlow = z.infer<typeof insightsFlowSchema>;
export type InsightsSkills = z.infer<typeof insightsSkillsSchema>;
export type InsightsTile = z.infer<typeof insightsTileSchema>;
export type InsightsDay = z.infer<typeof insightsDaySchema>;
export type InsightsOverview = z.infer<typeof insightsOverviewSchema>;
export type InsightsLoadSharing = z.infer<typeof insightsLoadSharingSchema>;
export type InsightsTaskLoad = z.infer<typeof insightsTaskLoadSchema>;
export type InsightsRepoLoad = z.infer<typeof insightsRepoLoadSchema>;
export type InsightsVersionLoad = z.infer<typeof insightsVersionLoadSchema>;
export type InsightsCommitLoad = z.infer<typeof insightsCommitLoadSchema>;
export type InsightsLoad = z.infer<typeof insightsLoadSchema>;
export type InsightsDisk = z.infer<typeof insightsDiskSchema>;
export type InsightsStorageInput = z.infer<typeof insightsStorageInputSchema>;
export type InsightsStoredKind = z.infer<typeof insightsStoredKindSchema>;
export type InsightsStorage = z.infer<typeof insightsStorageSchema>;
export type InsightsStorageLimitsInput = z.infer<
  typeof insightsStorageLimitsInputSchema
>;
export type InsightsStoragePreview = z.infer<
  typeof insightsStoragePreviewSchema
>;
export type InsightsPendingDeletion = z.infer<
  typeof insightsPendingDeletionSchema
>;
export type InsightsUndoStoragePolicyInput = z.infer<
  typeof insightsUndoStoragePolicyInputSchema
>;
export type InsightsStorageBreakdown = z.infer<
  typeof insightsStorageBreakdownSchema
>;
export type InsightsStoragePolicyInput = z.infer<
  typeof insightsStoragePolicyInputSchema
>;
export type InsightsStoragePolicy = z.infer<typeof insightsStoragePolicySchema>;
export type InsightsStorageAlert = z.infer<typeof insightsStorageAlertSchema>;
export type InsightsStorageStatus = z.infer<typeof insightsStorageStatusSchema>;
export type InsightsStorageStatuses = z.infer<
  typeof insightsStorageStatusesSchema
>;
export type WatchStorageStatusInput = z.infer<
  typeof watchStorageStatusInputSchema
>;
