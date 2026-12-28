import { oc } from "@orpc/contract";
import { z } from "zod";

import { scriptDiffSchema } from "./script.contract.js";
import { variantChangedFileSchema } from "./variant.contract.js";

export const putBackInputSchema = z.object({ taskId: z.uuid() });

export const putBackReadSchema = z.strictObject({ putBack: z.boolean() });

export const putBackSeenSchema = z.strictObject({ seen: z.literal(true) });

export const codeCommitSchema = z
  .string()
  .regex(/^(?:[0-9a-f]{40}|[0-9a-f]{64})$/u);

export const runCodesInputSchema = z.strictObject({ taskId: z.uuid() });

export const playedRunSchema = z.strictObject({
  runId: z.string().min(1),
  beforeRestart: z.number().int().positive().nullable(),
});

export const runCodeInputSchema = playedRunSchema.extend({
  taskId: z.uuid(),
  against: playedRunSchema.nullable(),
});

export const workFromInputSchema = playedRunSchema.extend({
  taskId: z.uuid(),
});

export const workFromViewSchema = z.strictObject({
  branch: z.string(),
  created: z.boolean(),
  blocked: z.string().nullable(),
});

export const workFromViewReadSchema = workFromViewSchema.nullable();

export const workedFromSchema = z.strictObject({
  branch: z.string().nullable(),
});

export const restartCodeInputSchema = z.strictObject({
  runId: z.string().min(1),
  index: z.number().int().min(0),
});

export const restartCodeSchema = workFromViewSchema.extend({
  isThere: z.boolean(),
  after: z.string().nullable(),
});

export const restartCodeReadSchema = restartCodeSchema.nullable();

export const runCodeFileInputSchema = z.strictObject({
  taskId: z.uuid(),
  from: codeCommitSchema,
  to: codeCommitSchema,
  path: z.string().min(1).max(4096),
});

export const runCodeAtSchema = playedRunSchema.extend({
  branch: z.string().nullable(),
  source: z.enum(["worktree", "checkpoint"]).nullable(),
});

export const runCodesReadSchema = z
  .strictObject({ runs: z.array(runCodeAtSchema) })
  .nullable();

export const runCodeCountsSchema = playedRunSchema.extend({
  files: z.number().int().nonnegative(),
  added: z.number().int().nonnegative(),
  removed: z.number().int().nonnegative(),
  uncommitted: z.number().int().nonnegative(),
  documents: z.number().int().nonnegative(),
});

export const runCodeCountsReadSchema = z.strictObject({
  runs: z.array(runCodeCountsSchema),
});

export const runCodeFileSchema = variantChangedFileSchema.extend({
  committed: z.boolean().nullable(),
});

export const runDocumentSchema = z.strictObject({
  name: z.string(),
  path: z.string(),
  onDisk: z.string().nullable(),
});

export const runCodeSchema = z.strictObject({
  from: z.string(),
  to: z.string(),
  files: z.array(runCodeFileSchema),
  documents: z.array(runDocumentSchema),
});

export const runCodeReadSchema = runCodeSchema.nullable();

export const runCodeFileDiffSchema = z.strictObject({
  kind: z.enum(["lines", "binary", "large", "no-content"]),
  diff: scriptDiffSchema.nullable(),
});

export const runCodeFileDiffReadSchema = runCodeFileDiffSchema.nullable();

export const checkpointContract = {
  putBack: oc.input(putBackInputSchema).output(putBackReadSchema),
  putBackSeen: oc.input(putBackInputSchema).output(putBackSeenSchema),
  runCodes: oc.input(runCodesInputSchema).output(runCodesReadSchema),
  runCodeCounts: oc.input(runCodesInputSchema).output(runCodeCountsReadSchema),
  runCode: oc.input(runCodeInputSchema).output(runCodeReadSchema),
  runCodeFile: oc
    .input(runCodeFileInputSchema)
    .output(runCodeFileDiffReadSchema),
  restartCode: oc.input(restartCodeInputSchema).output(restartCodeReadSchema),
  workFromView: oc.input(workFromInputSchema).output(workFromViewReadSchema),
  workFrom: oc.input(workFromInputSchema).output(workedFromSchema),
};

export type PutBackInput = z.infer<typeof putBackInputSchema>;
export type PutBackRead = z.infer<typeof putBackReadSchema>;
export type PutBackSeen = z.infer<typeof putBackSeenSchema>;
export type RunCodesInput = z.infer<typeof runCodesInputSchema>;
export type PlayedRun = z.infer<typeof playedRunSchema>;
export type WorkFromInput = z.infer<typeof workFromInputSchema>;
export type WorkFromView = z.infer<typeof workFromViewSchema>;
export type WorkFromViewRead = z.infer<typeof workFromViewReadSchema>;
export type WorkedFrom = z.infer<typeof workedFromSchema>;
export type RestartCodeInput = z.infer<typeof restartCodeInputSchema>;
export type RestartCode = z.infer<typeof restartCodeSchema>;
export type RestartCodeRead = z.infer<typeof restartCodeReadSchema>;
export type RunCodeInput = z.infer<typeof runCodeInputSchema>;
export type RunCodeFileInput = z.infer<typeof runCodeFileInputSchema>;
export type RunCodeAt = z.infer<typeof runCodeAtSchema>;
export type RunCodesRead = z.infer<typeof runCodesReadSchema>;
export type RunCodeCounts = z.infer<typeof runCodeCountsSchema>;
export type RunCodeCountsRead = z.infer<typeof runCodeCountsReadSchema>;
export type RunCodeFile = z.infer<typeof runCodeFileSchema>;
export type RunDocument = z.infer<typeof runDocumentSchema>;
export type RunCode = z.infer<typeof runCodeSchema>;
export type RunCodeRead = z.infer<typeof runCodeReadSchema>;
export type RunCodeFileDiff = z.infer<typeof runCodeFileDiffSchema>;
export type RunCodeFileDiffRead = z.infer<typeof runCodeFileDiffReadSchema>;
