import { eventIterator, oc } from "@orpc/contract";
import { z } from "zod";

import { flowOpenedSchema } from "./flow-local.js";
import { outputTypeSchema, scriptDiffSchema } from "./script.contract.js";

export const toolLevelSchema = z.enum(["project", "personal"]);

export const toolLanguageSchema = z.enum(["py", "ts", "sh", "js", "rb"]);

export const toolInputTypeSchema = z.enum([
  "text",
  "number",
  "choice",
  "file",
  "switch",
]);

export const toolConfirmSchema = z.enum(["none", "once", "always"]);

export const toolTrustSchema = z.enum(["trusted", "new", "changed"]);

export const toolInputSchema = z.strictObject({
  name: z.string(),
  type: toolInputTypeSchema,
  required: z.boolean(),
  default: z.string().nullable(),
  options: z.array(z.string()),
  min: z.number().nullable(),
  max: z.number().nullable(),
  many: z.boolean(),
  description: z.string().nullable(),
});

export const toolOutputSchema = z.strictObject({
  name: z.string(),
  type: outputTypeSchema,
  required: z.boolean(),
});

export const toolProblemSchema = z.strictObject({
  reason: z.string(),
  line: z.number().int().positive().nullable(),
  files: z.array(z.string()).min(1),
});

export const toolSummarySchema = z.strictObject({
  name: z.string(),
  level: toolLevelSchema,
  repoName: z.string().nullable(),
  file: z.string(),
  script: z.string(),
  language: toolLanguageSchema.nullable(),
  runsWith: z.string(),
  description: z.string().nullable(),
  inputs: z.array(toolInputSchema),
  outputs: z.array(toolOutputSchema),
  secrets: z.array(z.string()),
  confirm: toolConfirmSchema,
  timeoutMs: z.number().int().positive(),
  trust: toolTrustSchema,
  helpers: z.array(z.string()),
  problem: toolProblemSchema.nullable(),
  hidesPersonal: z.boolean(),
  hiddenIn: z.array(z.string()),
});

export const toolGroupSchema = z.strictObject({
  repoId: z.uuid(),
  repoName: z.string(),
  tools: z.array(toolSummarySchema),
});

export const toolGroupsSchema = z.strictObject({
  groups: z.array(toolGroupSchema),
  personal: z.array(toolSummarySchema),
});

export const toolCatalogChangeSchema = z.strictObject({});

export const getToolInputSchema = z.strictObject({
  repoId: z.uuid().nullable(),
  name: z.string().min(1).max(1024),
});

export const toolDetailSchema = toolSummarySchema.extend({
  source: z.string(),
  approval: z.strictObject({
    fingerprint: z.string(),
    content: z.string(),
    diff: scriptDiffSchema.nullable(),
  }),
  changedBy: z.string().nullable(),
  changedAt: z.string().nullable(),
  runsIn: z.string().nullable(),
});

export const toolDetailReadSchema = toolDetailSchema.nullable();

export const toolFileInputSchema = getToolInputSchema.extend({
  file: z.string().min(1).max(4096),
});

export const showToolFileInputSchema = toolFileInputSchema.extend({
  with: z.enum(["editor", "file-manager"]),
});

export const toolFileShownSchema = flowOpenedSchema;

export const toolDoneSchema = z.null();

export const toolContract = {
  groups: oc.output(toolGroupsSchema),
  watchCatalog: oc.output(eventIterator(toolCatalogChangeSchema)),
  get: oc.input(getToolInputSchema).output(toolDetailReadSchema),
  showFile: oc.input(showToolFileInputSchema).output(toolFileShownSchema),
  remove: oc.input(toolFileInputSchema).output(toolDoneSchema),
};

export type ToolLevel = z.infer<typeof toolLevelSchema>;
export type ToolLanguage = z.infer<typeof toolLanguageSchema>;
export type ToolInputType = z.infer<typeof toolInputTypeSchema>;
export type ToolConfirm = z.infer<typeof toolConfirmSchema>;
export type ToolTrust = z.infer<typeof toolTrustSchema>;
export type ToolInput = z.infer<typeof toolInputSchema>;
export type ToolOutput = z.infer<typeof toolOutputSchema>;
export type ToolProblem = z.infer<typeof toolProblemSchema>;
export type ToolSummary = z.infer<typeof toolSummarySchema>;
export type ToolGroup = z.infer<typeof toolGroupSchema>;
export type ToolGroups = z.infer<typeof toolGroupsSchema>;
export type ToolCatalogChange = z.infer<typeof toolCatalogChangeSchema>;
export type GetToolInput = z.infer<typeof getToolInputSchema>;
export type ToolDetail = z.infer<typeof toolDetailSchema>;
export type ToolDetailRead = z.infer<typeof toolDetailReadSchema>;
export type ToolFileInput = z.infer<typeof toolFileInputSchema>;
export type ShowToolFileInput = z.infer<typeof showToolFileInputSchema>;
export type ToolFileShown = z.infer<typeof toolFileShownSchema>;
export type ToolDone = z.infer<typeof toolDoneSchema>;
