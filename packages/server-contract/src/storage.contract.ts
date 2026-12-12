import { z } from "zod";

import { serverProcedure } from "./access.js";
import { storagePolicyErrors } from "./errors.js";
import { insightsPeriodSchema } from "./insights.contract.js";

const sizeSchema = z.number().int().min(0);

export const storageInputSchema = z.object({ period: insightsPeriodSchema });

export const diskSchema = z.object({ total: sizeSchema, free: sizeSchema });

export const storageKindSchema = z.object({
  kind: z.string(),
  bytes: sizeSchema,
  count: sizeSchema,
  percent: sizeSchema.nullable(),
  runningOut: z.boolean(),
  policy: z.object({
    keep: z.boolean(),
    maxAgeDays: sizeSchema.nullable(),
    maxBytes: sizeSchema.nullable(),
    revision: sizeSchema,
  }),
});

export const storageSchema = z.object({
  total: sizeSchema,
  disk: diskSchema.nullable(),
  perMonth: z.number().int().nullable(),
  curve: z.array(z.object({ day: z.iso.date(), bytes: sizeSchema })),
  kinds: z.array(storageKindSchema),
});

export const storageLimitsSchema = z.object({
  // oxlint-disable-next-line verdikt-server-contract/enum-tolerates-new-values -- a fallback would delete another kind than the one asked for
  kind: z.enum([
    "conversations",
    "documents",
    "comments",
    "frictions",
    "skill-uses",
    "load",
  ]),
  keep: z.boolean(),
  maxAgeDays: z.number().int().min(1).max(3650).nullable(),
  maxBytes: z.number().int().min(1).nullable(),
});

export const storagePreviewSchema = z.object({
  bytes: sizeSchema,
  count: sizeSchema,
  revision: sizeSchema,
});

export const storagePolicyInputSchema = storageLimitsSchema.extend({
  confirmed: z.boolean(),
  revision: sizeSchema,
});

export const storagePolicySchema = z.object({ revision: sizeSchema });

export const storageStatusSchema = z.object({
  runningOut: z.boolean(),
  since: z.iso.datetime().nullable(),
  detail: z
    .array(
      z.object({
        subject: z.string(),
        bytes: sizeSchema,
        limit: sizeSchema,
        percent: sizeSchema,
        perMonth: z.number().int().nullable(),
        fullInDays: sizeSchema.nullable(),
        since: z.iso.datetime(),
      }),
    )
    .nullable(),
});

export const storageContract = {
  status: serverProcedure
    .meta({ access: "member" })
    .route({ method: "GET", path: "/storage/status" })
    .output(storageStatusSchema),
  read: serverProcedure
    .meta({ access: { permission: "storage:manage" } })
    .route({ method: "GET", path: "/storage" })
    .input(storageInputSchema)
    .output(storageSchema),
  previewPolicy: serverProcedure
    .meta({ access: { permission: "storage:manage" } })
    .route({ method: "POST", path: "/storage/policy/preview" })
    .input(storageLimitsSchema)
    .output(storagePreviewSchema),
  setPolicy: serverProcedure
    .meta({ access: { permission: "storage:manage" } })
    .route({ method: "POST", path: "/storage/policy" })
    .errors(storagePolicyErrors)
    .input(storagePolicyInputSchema)
    .output(storagePolicySchema),
};

export type StorageInput = z.infer<typeof storageInputSchema>;

export type StorageLimitsInput = z.infer<typeof storageLimitsSchema>;

export type StoragePolicyInput = z.infer<typeof storagePolicyInputSchema>;

export type StorageStatus = z.infer<typeof storageStatusSchema>;

export type StoragePreview = z.infer<typeof storagePreviewSchema>;

export type StoragePolicy = z.infer<typeof storagePolicySchema>;

export type Storage = z.infer<typeof storageSchema>;
