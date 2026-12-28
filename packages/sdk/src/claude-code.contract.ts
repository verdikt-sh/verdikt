import { oc } from "@orpc/contract";
import { z } from "zod";

import { effortSchema } from "./preference.contract.js";

export const claudeCodeInstallationSchema = z.strictObject({
  agent: z.string(),
  path: z.string(),
  version: z.string().nullable(),
});

export const claudeCodeSchema = z.strictObject({
  installation: claudeCodeInstallationSchema.nullable(),
});

export const claudeModelSchema = z.strictObject({
  value: z.string(),
  displayName: z.string(),
  description: z.string().nullable(),
  effortLevels: z.array(effortSchema),
  supportsFastMode: z.boolean(),
  isDefault: z.boolean(),
  disabled: z.boolean(),
  version: z.string().nullable(),
  older: z.boolean(),
  resolvedModel: z.string().nullable(),
});

export const claudeModelsSchema = z.strictObject({
  models: z.array(claudeModelSchema),
  source: z.enum(["aliases", "claude-code"]),
  hooksOff: z.boolean(),
});

export const claudeCodeContract = {
  find: oc.output(claudeCodeSchema),
  models: oc
    .input(z.strictObject({ fresh: z.boolean() }).default({ fresh: false }))
    .output(claudeModelsSchema),
};

export type ClaudeCodeInstallation = z.infer<
  typeof claudeCodeInstallationSchema
>;

export type ClaudeCode = z.infer<typeof claudeCodeSchema>;

export type ClaudeModel = z.infer<typeof claudeModelSchema>;

export type ClaudeModels = z.infer<typeof claudeModelsSchema>;
