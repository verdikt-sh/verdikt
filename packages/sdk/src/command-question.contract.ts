import { eventIterator, oc } from "@orpc/contract";
import { z } from "zod";

import { startFlowTrustSchema, startQuestionSchema } from "./flow-local.js";
import { reportSchema } from "./problem-report.contract.js";
import { scriptNameSchema, trustScriptInputSchema } from "./script.contract.js";
import { startToolSchema } from "./tool.contract.js";

export const commandTrustsScriptsSchema = z.object({
  questions: z.array(startQuestionSchema),
  tools: z.array(startToolSchema).default([]),
  covered: z.array(startToolSchema).default([]),
  flowTrusts: z.array(startFlowTrustSchema).default([]),
});

export const commandTrustsScriptSchema = trustScriptInputSchema;

export const commandReportsSchema = reportSchema;

export const commandQuestionShownSchema = z.discriminatedUnion("kind", [
  z.strictObject({
    kind: z.literal("scripts"),
    questions: z.array(startQuestionSchema),
    tools: z.array(startToolSchema),
    covered: z.array(startToolSchema),
    flowTrusts: z.array(startFlowTrustSchema),
    test: z.boolean(),
  }),
  z.strictObject({
    kind: z.literal("script"),
    taskId: z.uuid(),
    script: scriptNameSchema,
    fingerprint: z.string(),
  }),
  z.strictObject({ kind: z.literal("report"), report: reportSchema }),
  z.strictObject({
    kind: z.literal("text"),
    text: z.string(),
    about: z.enum(["step", "scripts", "details"]),
  }),
]);

export const commandQuestionOwnerSchema = z.discriminatedUnion("kind", [
  z.strictObject({
    kind: z.literal("session"),
    taskId: z.uuid(),
    sessionId: z.uuid(),
  }),
  z.strictObject({
    kind: z.literal("step"),
    taskId: z.uuid(),
    runId: z.string(),
    seq: z.number().int().nonnegative(),
  }),
]);

export const commandQuestionSchema = z.strictObject({
  id: z.uuid(),
  owner: commandQuestionOwnerSchema,
  asker: z.string(),
  action: z.string(),
  subjects: z.array(z.string()),
  details: z.array(z.string()),
  cannotUndo: z.boolean(),
  lasting: z.string().nullable(),
  shown: commandQuestionShownSchema.nullable(),
  hidden: z
    .strictObject({
      label: z.string(),
      atLeast: z.number().int().positive(),
    })
    .nullable(),
  askedAt: z.iso.datetime(),
});

export const commandQuestionsSchema = z.strictObject({
  questions: z.array(commandQuestionSchema),
});

export const answerCommandQuestionInputSchema = z.strictObject({
  questionId: z.uuid(),
  allowed: z.boolean(),
  hidden: z.string().max(65_536).nullable().default(null),
  settled: z.boolean().default(false),
  published: z.url().max(2048).nullable().default(null),
});

export const commandQuestionAnsweredSchema = z.strictObject({
  outcome: z.enum(["done", "denied", "failed", "gone"]),
  message: z.string().nullable(),
  data: z.unknown(),
});

export const commandQuestionContract = {
  watchOpen: oc.output(eventIterator(commandQuestionsSchema)),
  answer: oc
    .input(answerCommandQuestionInputSchema)
    .output(commandQuestionAnsweredSchema),
};

export type CommandQuestionShown = z.infer<typeof commandQuestionShownSchema>;
export type CommandQuestionOwner = z.infer<typeof commandQuestionOwnerSchema>;
export type CommandQuestion = z.infer<typeof commandQuestionSchema>;
export type CommandQuestions = z.infer<typeof commandQuestionsSchema>;
export type AnswerCommandQuestionInput = z.infer<
  typeof answerCommandQuestionInputSchema
>;
export type CommandQuestionAnswered = z.infer<
  typeof commandQuestionAnsweredSchema
>;
