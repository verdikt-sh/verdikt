import { eventIterator, oc } from "@orpc/contract";
import { z } from "zod";

export const notKnownReasonSchema = z.enum([
  "agent-reports-nothing",
  "history-off",
  "file-gone",
  "only-on-server",
  "read-failed",
  "format-unknown",
  "no-price",
]);

export const notKnownSchema = z.strictObject({
  reason: notKnownReasonSchema,
  sessions: z.number().int().positive(),
  taskId: z.string(),
  taskTitle: z.string(),
  agent: z.string(),
  model: z.string().nullable(),
});

export const amountSchema = z.strictObject({
  usd: z.number().nullable(),
  notKnown: z.array(notKnownSchema),
});

export const taskCostInputSchema = z.object({ taskId: z.uuid() });

export const costStepAttemptSchema = z.strictObject({
  runId: z.string(),
  seq: z.number().int().nonnegative(),
  attempt: z.number().int().nonnegative(),
});

export const taskCostSchema = z.strictObject({
  total: amountSchema,
  runs: z.array(
    z.strictObject({
      runId: z.string(),
      parent: costStepAttemptSchema.nullable(),
      amount: amountSchema,
    }),
  ),
  steps: z.array(costStepAttemptSchema.extend({ amount: amountSchema })),
  sessions: z.array(
    z.strictObject({ sessionId: z.string(), amount: amountSchema }),
  ),
});

export const taskCostReadSchema = taskCostSchema.nullable();

export const costsChangeSchema = z.strictObject({
  revision: z.number().int().nonnegative(),
});

export const costDimensionSchema = z.union([
  z.enum([
    "task",
    "session",
    "work",
    "flow",
    "step",
    "skill",
    "model",
    "agent",
    "member",
    "organisation",
    "repository",
    "day",
    "week",
    "month",
  ]),
  z.templateLiteral(["label:", z.string().min(1)]),
]);

export const costFilterSchema = z.strictObject({
  by: costDimensionSchema,
  in: z.array(z.string().nullable()).min(1),
});

export const costRangeSchema = z.object({
  from: z.iso.datetime().nullable(),
  to: z.iso.datetime(),
});

export const costScopeSchema = z.object({
  space: z.discriminatedUnion("kind", [
    z.object({ kind: z.literal("organisation"), orgId: z.uuid() }),
    z.object({ kind: z.literal("mine") }),
  ]),
  timeZone: z.string().min(1),
  range: costRangeSchema,
});

export const costReportInputSchema = costScopeSchema.extend({
  previous: costRangeSchema.nullable(),
  by: costDimensionSchema,
  thenBy: costDimensionSchema.nullable(),
  filters: z.array(costFilterSchema),
});

export const costTargetSchema = z.strictObject({
  taskId: z.string(),
  orgId: z.string().nullable(),
  sessionId: z.string().nullable(),
  runId: z.string().nullable(),
  seq: z.number().int().nonnegative().nullable(),
  opens: z.enum(["own", "board", "archived"]).nullable(),
});

export const costRowSchema = z.strictObject({
  key: z.string().nullable(),
  name: z.string(),
  detail: z.string().nullable(),
  only: costFilterSchema,
  amount: amountSchema,
  previous: amountSchema.nullable(),
  top: z.strictObject({ name: z.string(), usd: z.number() }).nullable(),
  startedAt: z.iso.datetime().nullable(),
  lastActivityAt: z.iso.datetime().nullable(),
  target: costTargetSchema.nullable(),
});

export const costReportSchema = z.strictObject({
  scope: z.enum(["me", "everyone"]),
  serverTooOld: z.boolean(),
  othersAsOf: z.iso.datetime().nullable(),
  by: costDimensionSchema,
  thenBy: costDimensionSchema.nullable(),
  filters: z.array(costFilterSchema),
  total: amountSchema,
  previous: amountSchema.nullable(),
  uncounted: z.strictObject({
    sessions: z.number().int().nonnegative(),
    partly: z.number().int().nonnegative(),
  }),
  rows: z.array(costRowSchema),
  bars: z.array(z.strictObject({ at: z.iso.datetime(), usd: z.number() })),
  barSize: z.enum(["hour", "day", "week", "month"]),
  countedSince: z.iso.datetime().nullable(),
});

export const costChoicesSchema = z.strictObject({
  dimensions: z.array(
    z.strictObject({
      by: costDimensionSchema,
      values: z.array(
        z.strictObject({
          key: z.string().nullable(),
          name: z.string(),
          detail: z.string().nullable(),
        }),
      ),
    }),
  ),
});

export const costContract = {
  report: oc.input(costReportInputSchema).output(costReportSchema),
  choices: oc.input(costScopeSchema).output(costChoicesSchema),
  ofTask: oc.input(taskCostInputSchema).output(taskCostReadSchema),
  watchChanges: oc.output(eventIterator(costsChangeSchema)),
};

export type NotKnownReason = z.infer<typeof notKnownReasonSchema>;
export type NotKnown = z.infer<typeof notKnownSchema>;
export type Amount = z.infer<typeof amountSchema>;
export type TaskCostInput = z.infer<typeof taskCostInputSchema>;
export type TaskCost = z.infer<typeof taskCostSchema>;
export type TaskCostRead = z.infer<typeof taskCostReadSchema>;
export type CostsChange = z.infer<typeof costsChangeSchema>;
export type CostDimension = z.infer<typeof costDimensionSchema>;
export type CostFilter = z.infer<typeof costFilterSchema>;
export type CostRange = z.infer<typeof costRangeSchema>;
export type CostScope = z.infer<typeof costScopeSchema>;
export type CostReportInput = z.infer<typeof costReportInputSchema>;
export type CostTarget = z.infer<typeof costTargetSchema>;
export type CostRow = z.infer<typeof costRowSchema>;
export type CostReport = z.infer<typeof costReportSchema>;
export type CostChoices = z.infer<typeof costChoicesSchema>;
