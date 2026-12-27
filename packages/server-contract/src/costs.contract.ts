import { z } from "zod";

import { serverProcedure } from "./access.js";

export const COSTS_LARGEST_BATCH = 500;

const COST_SESSION_GAPS_MAX = 50;

const LARGEST_COUNT = 2_147_483_647;

const NUL = "\0";

const NO_CONTROL_CHARACTER = /^\P{Cc}*$/u;

const idSchema = z.string().min(1).max(64).regex(NO_CONTROL_CHARACTER);

const nameSchema = z
  .string()
  .overwrite((name) => name.replaceAll(NUL, ""))
  .min(1)
  .max(256);

const instantSchema = z.iso.datetime();

const tokensSchema = z.number().int().min(0);

const countSchema = z.number().int().min(0).max(LARGEST_COUNT);

const sequenceSchema = z.number().int().min(0);

const sharedCostSlotSchema = z.object({
  id: idSchema,
  slotAt: instantSchema,
  taskId: idSchema,
  sessionId: idSchema,
  runId: idSchema.nullable(),
  stepSeq: countSchema.nullable(),
  attempt: countSchema.nullable(),
  flow: nameSchema.nullable(),
  flowPersonal: z.boolean(),
  step: nameSchema.nullable(),
  skill: nameSchema.nullable(),
  skillPersonal: z.boolean(),
  agent: idSchema,
  model: nameSchema,
  inputTokens: tokensSchema,
  cacheReadTokens: tokensSchema,
  cacheWriteShortTokens: tokensSchema,
  cacheWriteLongTokens: tokensSchema,
  outputTokens: tokensSchema,
  webSearches: countSchema,
  replies: countSchema,
  usdNanos: z.number().int().min(0),
  unpricedReplies: countSchema,
});

export const costGapSchema = z.object({
  reason: idSchema,
  missing: z.enum(["all", "part"]).catch("part"),
  from: instantSchema,
  to: instantSchema,
});

const sharedCostSessionSchema = z.object({
  sessionId: idSchema,
  taskId: idSchema,
  agent: idSchema,
  title: nameSchema.nullable(),
  gaps: z.array(costGapSchema).max(COST_SESSION_GAPS_MAX),
});

const memberSchema = z.object({ memberId: idSchema });

const remoteCostSlotSchema = sharedCostSlotSchema.extend(memberSchema.shape);

const remoteCostSessionSchema = sharedCostSessionSchema.extend(
  memberSchema.shape,
);

const forgottenCostsSchema = memberSchema.extend({ taskId: idSchema });

const costsWhoSchema = z.enum(["me", "everyone"]).catch("me");

const appendCostsInputSchema = z.object({
  slots: z.array(sharedCostSlotSchema).max(COSTS_LARGEST_BATCH),
  sessions: z.array(sharedCostSessionSchema).max(COSTS_LARGEST_BATCH),
});

const costsAppendedSchema = z.object({
  slots: countSchema,
  sessions: countSchema,
});

const forgetCostsInputSchema = z.object({
  taskIds: z.array(idSchema).min(1).max(COSTS_LARGEST_BATCH),
});

const costsForgottenSchema = z.object({ tasks: countSchema });

const pullCostsInputSchema = z.object({
  after: sequenceSchema,
  limit: z.number().int().min(1).max(COSTS_LARGEST_BATCH),
  who: costsWhoSchema,
});

const pulledCostsSchema = z.object({
  who: costsWhoSchema,
  forgotten: z.array(forgottenCostsSchema),
  slots: z.array(remoteCostSlotSchema),
  sessions: z.array(remoteCostSessionSchema),
  cursor: sequenceSchema,
  more: z.boolean(),
});

export const costsContract = {
  append: serverProcedure
    .meta({ access: "member" })
    .route({ method: "POST", path: "/costs" })
    .input(appendCostsInputSchema)
    .output(costsAppendedSchema),
  forget: serverProcedure
    .meta({ access: "member" })
    .route({ method: "POST", path: "/costs/forget" })
    .input(forgetCostsInputSchema)
    .output(costsForgottenSchema),
  pull: serverProcedure
    .meta({ access: "member" })
    .route({ method: "POST", path: "/costs/pull" })
    .input(pullCostsInputSchema)
    .output(pulledCostsSchema),
};

export type SharedCostSlot = z.infer<typeof sharedCostSlotSchema>;

export type RemoteCostSlot = z.infer<typeof remoteCostSlotSchema>;

export type SharedCostSession = z.infer<typeof sharedCostSessionSchema>;

export type RemoteCostSession = z.infer<typeof remoteCostSessionSchema>;

export type ForgottenCosts = z.infer<typeof forgottenCostsSchema>;

export type CostsWho = z.infer<typeof costsWhoSchema>;

export type AppendCostsInput = z.infer<typeof appendCostsInputSchema>;

export type CostsAppended = z.infer<typeof costsAppendedSchema>;

export type ForgetCostsInput = z.infer<typeof forgetCostsInputSchema>;

export type CostsForgotten = z.infer<typeof costsForgottenSchema>;

export type PullCostsInput = z.infer<typeof pullCostsInputSchema>;

export type PulledCosts = z.infer<typeof pulledCostsSchema>;
