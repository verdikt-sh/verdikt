import { z } from "zod";

import { serverProcedure } from "./access.js";

export const FRICTIONS_SHOWN = 200;

export const DOCUMENTS_SHOWN = 50;

export const LOAD_ROWS_SHOWN = 50;

const countSchema = z.number().int().min(0);

const filterValueSchema = z.string().min(1).max(500);

export const insightsPeriodSchema = z
  .enum(["7d", "30d", "90d", "1y"])
  .catch("30d");

export const insightsFiltersSchema = z.object({
  period: insightsPeriodSchema,
  repo: filterValueSchema.nullable().default(null),
  member: filterValueSchema.nullable().default(null),
});

export const insightsFilterChoicesSchema = z.object({
  members: z.array(z.object({ id: z.string(), name: z.string() })),
  repos: z.array(z.string()),
});

export const insightsFrictionsInputSchema = insightsFiltersSchema.extend({
  search: z.string().max(200).default(""),
});

export const insightsFrictionSchema = z.object({
  id: z.string(),
  sentence: z.string(),
  taskTitle: z.string().nullable(),
  repo: z.string(),
  memberId: z.string(),
  memberName: z.string().nullable(),
  at: z.iso.datetime(),
});

export const insightsFrictionsSchema = z.object({
  total: z.number().int().min(0),
  rows: z.array(insightsFrictionSchema),
});

export const insightsMemberConversationsSchema = z.object({
  memberId: z.string(),
  name: z.string().nullable(),
  conversations: countSchema,
  tasks: countSchema,
  bytes: countSchema,
});

export const insightsRepoConversationsSchema = z.object({
  repo: z.string().nullable(),
  conversations: countSchema,
  tasks: countSchema,
  bytes: countSchema,
});

export const insightsConversationsSchema = z.object({
  conversations: countSchema,
  tasks: countSchema,
  storedBytes: countSchema,
  averageBytes: countSchema,
  byMember: z.array(insightsMemberConversationsSchema),
  byRepo: z.array(insightsRepoConversationsSchema),
});

export const insightsMemberCommentsSchema = z.object({
  memberId: z.string(),
  name: z.string().nullable(),
  threads: countSchema,
  comments: countSchema,
});

export const insightsDocumentCommentsSchema = z.object({
  taskId: z.string(),
  taskTitle: z.string(),
  path: z.string(),
  repo: z.string(),
  threads: countSchema,
  open: countSchema,
  lastAt: z.iso.datetime(),
});

export const insightsCommentsSchema = z.object({
  threads: countSchema,
  previousThreads: countSchema,
  comments: countSchema,
  open: countSchema,
  documents: countSchema,
  byMember: z.array(insightsMemberCommentsSchema),
  byDocument: z.array(insightsDocumentCommentsSchema),
});

const skillLevelSchema = z.enum(["org", "repo"]).catch("repo");

export const insightsSkillsInputSchema = insightsFiltersSchema.extend({
  level: z.literal(["org", "repo", null]).catch(null).default(null),
  caller: z
    .literal(["person", "flow", "agent", null])
    .catch(null)
    .default(null),
});

const usedSkillSchema = z.object({
  skill: z.string(),
  level: skillLevelSchema,
  uses: countSchema,
});

export const insightsSkillSchema = usedSkillSchema.extend({
  members: countSchema,
  byPerson: countSchema,
  byFlow: countSchema,
  byAgent: countSchema,
});

export const insightsFlowSchema = z.object({
  flow: z.string(),
  steps: z.number().int().min(1).nullable(),
  starts: countSchema,
  members: countSchema,
  reachedLast: countSchema,
});

export const insightsSkillsSchema = z.object({
  skills: z.array(insightsSkillSchema),
  flows: z.array(insightsFlowSchema),
});

const tileSchema = z.object({ current: countSchema, previous: countSchema });

export const insightsOverviewSchema = z.object({
  tiles: z.object({
    skillUses: tileSchema,
    flowStarts: tileSchema,
    frictions: tileSchema,
    conversations: tileSchema,
    comments: tileSchema,
  }),
  perDay: z.array(z.object({ day: z.iso.date(), uses: countSchema })),
  topSkills: z.array(usedSkillSchema),
  latestFrictions: z.array(insightsFrictionSchema),
  stored: z
    .object({
      bytes: countSchema,
      disk: z.object({ total: countSchema, free: countSchema }).nullable(),
    })
    .nullable()
    .optional(),
});

export const insightsLoadSharingSchema = z.object({
  memberId: z.string(),
  name: z.string().nullable(),
  state: z.enum(["shares", "does-not-share", "unknown"]).catch("unknown"),
  lastHour: z.iso.datetime().nullable(),
});

const loadFiguresSchema = z.object({
  cpuMedian: z.number().min(0),
  cpuPeak: z.number().min(0),
  memoryPeak: countSchema,
});

export const insightsTaskLoadSchema = loadFiguresSchema.extend({
  taskId: z.string(),
  title: z.string(),
  repo: z.string(),
});

export const insightsRepoLoadSchema = loadFiguresSchema.extend({
  repo: z.string(),
});

export const insightsVersionLoadSchema = loadFiguresSchema.extend({
  version: z.string(),
  hours: countSchema,
});

export const insightsCommitLoadSchema = loadFiguresSchema.extend({
  commit: z.string(),
  hours: countSchema,
  lastSeenAt: z.iso.datetime(),
});

export const insightsLoadSchema = z.object({
  sharing: z.array(insightsLoadSharingSchema),
  tasks: z.array(insightsTaskLoadSchema),
  repos: z.array(insightsRepoLoadSchema),
  byVersion: z.array(insightsVersionLoadSchema),
  byCommit: z.array(insightsCommitLoadSchema),
});

export const insightsContract = {
  filters: serverProcedure
    .meta({ access: { permission: "insights:read" } })
    .route({ method: "GET", path: "/insights/filters" })
    .output(insightsFilterChoicesSchema),
  frictions: serverProcedure
    .meta({ access: { permission: "insights:read" } })
    .route({ method: "GET", path: "/insights/frictions" })
    .input(insightsFrictionsInputSchema)
    .output(insightsFrictionsSchema),
  conversations: serverProcedure
    .meta({ access: { permission: "insights:read" } })
    .route({ method: "GET", path: "/insights/conversations" })
    .input(insightsFiltersSchema)
    .output(insightsConversationsSchema),
  comments: serverProcedure
    .meta({ access: { permission: "insights:read" } })
    .route({ method: "GET", path: "/insights/comments" })
    .input(insightsFiltersSchema)
    .output(insightsCommentsSchema),
  skills: serverProcedure
    .meta({ access: { permission: "insights:read" } })
    .route({ method: "GET", path: "/insights/skills" })
    .input(insightsSkillsInputSchema)
    .output(insightsSkillsSchema),
  overview: serverProcedure
    .meta({ access: { permission: "insights:read" } })
    .route({ method: "GET", path: "/insights/overview" })
    .input(insightsFiltersSchema)
    .output(insightsOverviewSchema),
  load: serverProcedure
    .meta({ access: { permission: "insights:read" } })
    .route({ method: "GET", path: "/insights/load" })
    .input(insightsFiltersSchema)
    .output(insightsLoadSchema),
};

export type InsightsPeriod = z.infer<typeof insightsPeriodSchema>;

export const DAYS_IN_PERIOD = {
  "7d": 7,
  "30d": 30,
  "90d": 90,
  "1y": 365,
} as const satisfies Record<InsightsPeriod, number>;

export type InsightsFilters = z.infer<typeof insightsFiltersSchema>;

export type InsightsFilterChoices = z.infer<typeof insightsFilterChoicesSchema>;

export type InsightsFrictionsInput = z.infer<
  typeof insightsFrictionsInputSchema
>;

export type InsightsFriction = z.infer<typeof insightsFrictionSchema>;

export type InsightsFrictions = z.infer<typeof insightsFrictionsSchema>;

export type InsightsConversations = z.infer<typeof insightsConversationsSchema>;

export type InsightsComments = z.infer<typeof insightsCommentsSchema>;

export type InsightsSkillsInput = z.infer<typeof insightsSkillsInputSchema>;

export type InsightsSkillLevel = z.infer<typeof skillLevelSchema>;

export type InsightsSkills = z.infer<typeof insightsSkillsSchema>;

export type InsightsOverview = z.infer<typeof insightsOverviewSchema>;

export type InsightsLoad = z.infer<typeof insightsLoadSchema>;
