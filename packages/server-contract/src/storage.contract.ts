import { z } from "zod";

import { serverProcedure } from "./access.js";
import {
  storageLimitErrors,
  storagePolicyErrors,
  storageUndoErrors,
} from "./errors.js";
import { insightsPeriodSchema } from "./insights.contract.js";

const sizeSchema = z.number().int().min(0);

export const storageInputSchema = z.object({ period: insightsPeriodSchema });

export const diskSchema = z.object({ total: sizeSchema, free: sizeSchema });

const WHEN_FULL = ["delete", "stop"] as const;

const readWhenFullSchema = z.enum(WHEN_FULL).catch("delete");

const policyLimitsSchema = z.object({
  keep: z.boolean(),
  maxAgeDays: sizeSchema.nullable(),
  afterArchiveDays: sizeSchema.nullable(),
  maxBytes: sizeSchema.nullable(),
  whenFull: readWhenFullSchema,
});

export const storagePendingSchema = z.object({
  effectiveAt: z.iso.datetime(),
  bytes: sizeSchema,
  count: sizeSchema,
  replaces: policyLimitsSchema,
});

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
    afterArchiveDays: sizeSchema.nullable().optional(),
    whenFull: readWhenFullSchema.optional(),
  }),
  heldBytes: sizeSchema.optional(),
  canStop: z.boolean().optional(),
  pending: storagePendingSchema.nullable().optional(),
});

export const storageLimitSchema = z.object({
  maxBytes: sizeSchema.nullable(),
  percent: sizeSchema.nullable(),
  runningOut: z.boolean(),
  revision: sizeSchema,
  pending: z
    .object({
      effectiveAt: z.iso.datetime(),
      bytes: sizeSchema,
      replaces: sizeSchema.nullable(),
    })
    .nullable()
    .optional(),
});

export const storageFixedKindSchema = z.object({
  kind: z.string(),
  bytes: sizeSchema,
  count: sizeSchema,
});

export const storageSchema = z.object({
  total: sizeSchema,
  disk: diskSchema.nullable(),
  perMonth: z.number().int().nullable(),
  curve: z.array(z.object({ day: z.iso.date(), bytes: sizeSchema })),
  kinds: z.array(storageKindSchema),
  fixedKinds: z.array(storageFixedKindSchema).optional(),
  limit: storageLimitSchema.optional(),
  heldUntil: z.iso.datetime().nullable().optional(),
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
    "replaced-documents",
  ]),
  keep: z.boolean(),
  maxAgeDays: z.number().int().min(1).max(3650).nullable(),
  maxBytes: z.number().int().min(1).nullable(),
  afterArchiveDays: z.number().int().min(1).max(3650).nullable().optional(),
  // oxlint-disable-next-line verdikt-server-contract/enum-tolerates-new-values -- a fallback would delete where the admin asked for something else
  whenFull: z.enum(WHEN_FULL).optional(),
});

export const storagePreviewSchema = z.object({
  bytes: sizeSchema,
  count: sizeSchema,
  revision: sizeSchema,
  heldBytes: sizeSchema.optional(),
  effectiveAt: z.iso.datetime().nullable().optional(),
});

export const storagePolicyInputSchema = storageLimitsSchema.extend({
  confirmed: z.boolean(),
  revision: sizeSchema,
});

export const storagePolicySchema = z.object({
  revision: sizeSchema,
  effectiveAt: z.iso.datetime().nullable().optional(),
});

export const storageUndoInputSchema = z.object({
  kind: storageLimitsSchema.shape.kind,
  revision: sizeSchema.optional(),
});

export const storageLimitInputSchema = z.object({
  maxBytes: z.number().int().min(1).nullable(),
  revision: sizeSchema,
});

export const storageLimitPreviewInputSchema = storageLimitInputSchema.pick({
  maxBytes: true,
});

export const storageLimitPreviewSchema = z.object({
  bytes: sizeSchema,
  effectiveAt: z.iso.datetime().nullable(),
});

export const storageLimitSetSchema = z.object({
  revision: sizeSchema,
  effectiveAt: z.iso.datetime().nullable().optional(),
});

const askedPolicySchema = policyLimitsSchema.extend({ revision: sizeSchema });

export const storagePoliciesSchema = z.object({
  kinds: z.array(
    z.object({
      kind: z.string(),
      policy: askedPolicySchema,
      pending: z
        .object({
          effectiveAt: z.iso.datetime(),
          replaces: policyLimitsSchema,
        })
        .nullable(),
    }),
  ),
  limit: z.object({
    maxBytes: sizeSchema.nullable(),
    revision: sizeSchema,
    pending: z
      .object({
        effectiveAt: z.iso.datetime(),
        replaces: sizeSchema.nullable(),
      })
      .nullable(),
  }),
  heldUntil: z.iso.datetime().nullable(),
  now: z.iso.datetime(),
});

export const STORED_TASK_STATES = [
  "open",
  "archived-under-90-days",
  "archived-over-90-days",
  "unknown",
] as const;

const breakdownRowSchema = z.object({
  bytes: sizeSchema,
  count: sizeSchema,
});

export const storageBreakdownSchema = z.object({
  byMember: z.array(
    breakdownRowSchema.extend({
      memberId: z.string().nullable(),
      name: z.string().nullable(),
    }),
  ),
  byRepo: z.array(breakdownRowSchema.extend({ repo: z.string().nullable() })),
  byTaskState: z.array(
    breakdownRowSchema.extend({
      state: z.enum(STORED_TASK_STATES).catch("unknown"),
    }),
  ),
});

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
        whenFull: readWhenFullSchema.optional(),
      }),
    )
    .nullable(),
  pending: z
    .array(
      z.object({
        subject: z.string(),
        bytes: sizeSchema,
        effectiveAt: z.iso.datetime(),
      }),
    )
    .optional(),
});

export const storageContract = {
  status: serverProcedure
    .meta({ access: "member" })
    .route({ method: "GET", path: "/storage/status" })
    .output(storageStatusSchema),
  policies: serverProcedure
    .meta({ access: "member" })
    .route({ method: "GET", path: "/storage/policies" })
    .output(storagePoliciesSchema),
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
  undoPolicy: serverProcedure
    .meta({ access: { permission: "storage:manage" } })
    .route({ method: "POST", path: "/storage/policy/undo" })
    .errors(storageUndoErrors)
    .input(storageUndoInputSchema)
    .output(storagePolicySchema),
  previewLimit: serverProcedure
    .meta({ access: { permission: "storage:manage" } })
    .route({ method: "POST", path: "/storage/limit/preview" })
    .input(storageLimitPreviewInputSchema)
    .output(storageLimitPreviewSchema),
  setLimit: serverProcedure
    .meta({ access: { permission: "storage:manage" } })
    .route({ method: "POST", path: "/storage/limit" })
    .errors(storageLimitErrors)
    .input(storageLimitInputSchema)
    .output(storageLimitSetSchema),
  breakdown: serverProcedure
    .meta({ access: { permission: "storage:manage" } })
    .route({ method: "GET", path: "/storage/breakdown" })
    .output(storageBreakdownSchema),
};

export type StorageInput = z.infer<typeof storageInputSchema>;

export type StorageLimitsInput = z.infer<typeof storageLimitsSchema>;

export type StoragePolicyInput = z.infer<typeof storagePolicyInputSchema>;

export type StorageStatus = z.infer<typeof storageStatusSchema>;

export type StoragePreview = z.infer<typeof storagePreviewSchema>;

export type StoragePolicy = z.infer<typeof storagePolicySchema>;

export type Storage = z.infer<typeof storageSchema>;

export type StorageUndoInput = z.infer<typeof storageUndoInputSchema>;

export type StorageLimitInput = z.infer<typeof storageLimitInputSchema>;

export type StorageLimitPreviewInput = z.infer<
  typeof storageLimitPreviewInputSchema
>;

export type StorageLimitPreview = z.infer<typeof storageLimitPreviewSchema>;

export type StorageLimitSet = z.infer<typeof storageLimitSetSchema>;

export type StoragePolicies = z.infer<typeof storagePoliciesSchema>;

export type StorageBreakdown = z.infer<typeof storageBreakdownSchema>;
