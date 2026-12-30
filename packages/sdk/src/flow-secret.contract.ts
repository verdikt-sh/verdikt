import { oc } from "@orpc/contract";
import { z } from "zod";

export const secretFoundSchema = z.enum([
  "device",
  "shell",
  "env-file",
  "limited",
  "missing",
  "unreadable",
]);

export const startSecretSchema = z.strictObject({
  name: z.string(),
  found: secretFoundSchema,
  ready: z.boolean(),
});

export const secretPlaceSchema = z.enum(["keychain", "file"]);

export const keptSecretSchema = z.strictObject({
  name: z.string(),
  preview: z.string(),
  flows: z.array(z.string()).nullable(),
  tools: z.array(z.string()),
  setAt: z.string(),
  replacedAt: z.string().nullable(),
  usedAt: z.string().nullable(),
  usedBy: z.array(z.string()),
  usedByTools: z.array(z.string()),
});

export const shellSecretSchema = z.strictObject({
  name: z.string(),
  usedBy: z.array(z.string()),
});

export const secretOverviewSchema = z.strictObject({
  place: secretPlaceSchema.nullable(),
  fileOffered: z.boolean(),
  file: z.string(),
  unreadable: z.boolean(),
  kept: z.array(keptSecretSchema),
  shell: z.array(shellSecretSchema),
  flows: z.array(z.string()),
  tools: z.array(z.string()),
  shortest: z.number().int(),
});

export const keptSecretInSpaceSchema = keptSecretSchema.extend({
  orgId: z.string().min(1).nullable(),
  common: z.boolean(),
});

export const secretsBySpaceSchema = secretOverviewSchema.extend({
  kept: z.array(keptSecretInSpaceSchema),
});

export const secretSpaceSchema = z.union([
  z.strictObject({ space: z.string().min(1).nullable() }),
  z.strictObject({ taskId: z.string().min(1).nullable() }),
  z.strictObject({ common: z.literal(true) }),
]);

export const listSecretsInputSchema = z.strictObject({
  from: secretSpaceSchema,
});

export const setSecretInputSchema = z.strictObject({
  from: secretSpaceSchema,
  name: z.string().min(1).max(128),
  value: z.string().max(65_536),
  flows: z.array(z.string().min(1)).nullable(),
  tools: z.array(z.string().min(1)),
});

export const secretRefusalSchema = z.enum(["name", "short", "flows"]);

export const secretSetSchema = z.strictObject({
  state: z.enum(["set", "refused", "no-place", "unreadable", "unwritable"]),
  refusal: secretRefusalSchema.nullable(),
});

export const deleteSecretInputSchema = z.strictObject({
  from: secretSpaceSchema,
  name: z.string().min(1).max(128),
});

export const secretDeletedSchema = z.strictObject({
  deleted: z.boolean(),
});

export const secretsInFileSchema = z.strictObject({
  kept: z.boolean(),
});

export const flowSecretContract = {
  list: oc.input(listSecretsInputSchema).output(secretsBySpaceSchema),
  listInEverySpace: oc.output(secretsBySpaceSchema),
  set: oc.input(setSecretInputSchema).output(secretSetSchema),
  delete: oc.input(deleteSecretInputSchema).output(secretDeletedSchema),
  keepInFile: oc.output(secretsInFileSchema),
};

export type SecretFound = z.infer<typeof secretFoundSchema>;
export type StartSecret = z.infer<typeof startSecretSchema>;
export type SecretPlace = z.infer<typeof secretPlaceSchema>;
export type KeptSecret = z.infer<typeof keptSecretSchema>;
export type ShellSecret = z.infer<typeof shellSecretSchema>;
export type SecretOverview = z.infer<typeof secretOverviewSchema>;
export type KeptSecretInSpace = z.infer<typeof keptSecretInSpaceSchema>;
export type SecretsBySpace = z.infer<typeof secretsBySpaceSchema>;
export type SecretSpace = z.infer<typeof secretSpaceSchema>;
export type ListSecretsInput = z.infer<typeof listSecretsInputSchema>;
export type SetSecretInput = z.infer<typeof setSecretInputSchema>;
export type SecretRefusal = z.infer<typeof secretRefusalSchema>;
export type SecretSet = z.infer<typeof secretSetSchema>;
export type DeleteSecretInput = z.infer<typeof deleteSecretInputSchema>;
export type SecretDeleted = z.infer<typeof secretDeletedSchema>;
export type SecretsInFile = z.infer<typeof secretsInFileSchema>;
