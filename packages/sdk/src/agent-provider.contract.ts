import { oc } from "@orpc/contract";
import { z } from "zod";

import {
  agentIdSchema,
  effortSchema,
  permissionModeSchema,
} from "./preference.contract.js";

export const agentCapabilitySchema = z.enum([
  "sessions",
  "unattended",
  "models",
  "status",
  "resume",
  "locks-folder",
  "command",
  "skills",
  "accounts",
  "sign-in",
  "print",
  "cost",
]);

export const agentPermissionModeSchema = z.strictObject({
  mode: permissionModeSchema,
  label: z.string(),
  description: z.string(),
});

export const agentSchema = z.strictObject({
  id: agentIdSchema,
  label: z.string(),
  shortLabel: z.string(),
  icon: z.string(),
  command: z.string(),
  installCommand: z.string(),
  capabilities: z.array(agentCapabilitySchema),
  permissionModes: z.array(agentPermissionModeSchema),
  newLineKeys: z.string().nullable(),
  skillSign: z.string().nullable(),
  fastModeCost: z.string().nullable(),
  modelPrefixes: z.array(z.string()),
  ownPreferences: z.boolean(),
});

export const agentListSchema = z.strictObject({
  agents: z.array(agentSchema),
});

export const findAgentInputSchema = z.strictObject({ agent: agentIdSchema });

export const agentInstallationSchema = z.strictObject({
  path: z.string(),
  version: z.string().nullable(),
});

export const foundAgentSchema = z.strictObject({
  installation: agentInstallationSchema.nullable(),
});

export const missingAgentSchema = z.strictObject({
  id: z.string(),
  label: z.string(),
  installCommand: z.string().nullable(),
});

export const agentModelSchema = z.strictObject({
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

export const agentModelsSchema = z.strictObject({
  models: z.array(agentModelSchema),
  complete: z.boolean(),
  hooksOff: z.boolean(),
});

export const agentModelsInputSchema = z.strictObject({
  agent: agentIdSchema,
  fresh: z.boolean().default(false),
});

export const agentSignInSchema = z.strictObject({
  state: z.enum(["signed-in", "signed-out", "unknown"]),
  command: z.string().nullable(),
});

export const agentProviderContract = {
  list: oc.output(agentListSchema),
  find: oc.input(findAgentInputSchema).output(foundAgentSchema),
  signIn: oc.input(findAgentInputSchema).output(agentSignInSchema),
  models: oc.input(agentModelsInputSchema).output(agentModelsSchema),
};

export type AgentCapability = z.infer<typeof agentCapabilitySchema>;

export type Agent = z.infer<typeof agentSchema>;

export type AgentList = z.infer<typeof agentListSchema>;

export type FindAgentInput = z.infer<typeof findAgentInputSchema>;

export type AgentInstallation = z.infer<typeof agentInstallationSchema>;

export type FoundAgent = z.infer<typeof foundAgentSchema>;

export type AgentSignIn = z.infer<typeof agentSignInSchema>;

export type MissingAgent = z.infer<typeof missingAgentSchema>;

export type AgentModel = z.infer<typeof agentModelSchema>;

export type AgentModels = z.infer<typeof agentModelsSchema>;

export type AgentModelsInput = z.infer<typeof agentModelsInputSchema>;
