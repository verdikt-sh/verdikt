import { oc } from "@orpc/contract";
import { z } from "zod";

import { scriptDiffSchema } from "./script.contract.js";

export const variantPathSchema = z.string().min(1).max(1024);

export const variantDirInputSchema = z.strictObject({
  taskId: z.uuid(),
  dir: variantPathSchema,
});

export const variantFileDiffInputSchema = z.strictObject({
  taskId: z.uuid(),
  dir: variantPathSchema,
  path: variantPathSchema,
});

export const variantCompareInputSchema = z.strictObject({
  taskId: z.uuid(),
  left: variantPathSchema,
  right: variantPathSchema,
});

export const variantFileChangeSchema = z.enum(["A", "M", "D"]);

export const variantChangedFileSchema = z.strictObject({
  path: z.string(),
  change: variantFileChangeSchema,
  added: z.number().int().nullable(),
  removed: z.number().int().nullable(),
});

export const variantArtifactSchema = z.strictObject({
  name: z.string(),
  path: z.string(),
  bytes: z.number().int(),
  at: z.string(),
});

export const variantChangesSchema = z.strictObject({
  ref: z.string().nullable(),
  added: z.number().int(),
  removed: z.number().int(),
  files: z.array(variantChangedFileSchema),
  artifacts: z.array(variantArtifactSchema),
});

export const variantChangesReadSchema = variantChangesSchema.nullable();

export const variantDiffReadSchema = scriptDiffSchema.nullable();

export const variantContract = {
  changes: oc.input(variantDirInputSchema).output(variantChangesReadSchema),
  fileDiff: oc.input(variantFileDiffInputSchema).output(variantDiffReadSchema),
  compare: oc.input(variantCompareInputSchema).output(variantDiffReadSchema),
};

export type VariantDirInput = z.infer<typeof variantDirInputSchema>;
export type VariantFileDiffInput = z.infer<typeof variantFileDiffInputSchema>;
export type VariantCompareInput = z.infer<typeof variantCompareInputSchema>;
export type VariantFileChange = z.infer<typeof variantFileChangeSchema>;
export type VariantChangedFile = z.infer<typeof variantChangedFileSchema>;
export type VariantArtifact = z.infer<typeof variantArtifactSchema>;
export type VariantChanges = z.infer<typeof variantChangesSchema>;
export type VariantChangesRead = z.infer<typeof variantChangesReadSchema>;
export type VariantDiffRead = z.infer<typeof variantDiffReadSchema>;
