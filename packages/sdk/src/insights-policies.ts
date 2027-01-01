import { z } from "zod";

import { organisationIdSchema } from "./server.contract.js";

export const storageWhenFullSchema = z.enum(["delete", "stop"]);

export const insightsPolicyRulesSchema = z.strictObject({
  keep: z.boolean(),
  maxAgeDays: z.number().int().min(0).nullable(),
  afterArchiveDays: z.number().int().min(0).nullable(),
  maxBytes: z.number().int().min(0).nullable(),
  whenFull: storageWhenFullSchema,
});

export const insightsLimitInForceSchema = z.strictObject({
  maxBytes: z.number().int().min(0).nullable(),
  pending: z
    .strictObject({
      effectiveAt: z.string(),
      replaces: z.number().int().min(0).nullable(),
    })
    .nullable(),
});

export const insightsStorageLimitSchema = z.strictObject({
  maxBytes: z.number().int().min(0).nullable(),
  percent: z.number().int().min(0).nullable(),
  runningOut: z.boolean(),
  revision: z.number().int().min(0),
  pending: z
    .strictObject({
      effectiveAt: z.string(),
      bytes: z.number().int().min(0),
      replaces: z.number().int().min(0).nullable(),
    })
    .nullable(),
});

export const insightsStoragePoliciesSchema = z.strictObject({
  kinds: z.array(
    insightsPolicyRulesSchema.extend({
      kind: z.string(),
      pending: z
        .strictObject({
          effectiveAt: z.string(),
          replaces: insightsPolicyRulesSchema,
        })
        .nullable(),
    }),
  ),
  limit: insightsLimitInForceSchema,
  heldUntil: z.string().nullable(),
});

export const insightsStorageLimitInputSchema = z.strictObject({
  orgId: organisationIdSchema,
  maxBytes: z.number().int().min(1).nullable(),
  revision: z.number().int().min(0),
});

export const insightsStorageLimitPreviewInputSchema =
  insightsStorageLimitInputSchema.omit({ revision: true });

export const insightsStorageLimitPreviewSchema = z.strictObject({
  bytes: z.number().int().min(0),
  effectiveAt: z.string().nullable(),
});

export const insightsStorageLimitSetSchema = z.strictObject({
  revision: z.number().int().min(0),
});

export type InsightsPolicyRules = z.infer<typeof insightsPolicyRulesSchema>;
export type InsightsStoragePolicies = z.infer<
  typeof insightsStoragePoliciesSchema
>;
export type InsightsLimitInForce = z.infer<typeof insightsLimitInForceSchema>;
export type InsightsStorageLimit = z.infer<typeof insightsStorageLimitSchema>;
export type InsightsStorageLimitInput = z.infer<
  typeof insightsStorageLimitInputSchema
>;
export type InsightsStorageLimitPreviewInput = z.infer<
  typeof insightsStorageLimitPreviewInputSchema
>;
export type InsightsStorageLimitPreview = z.infer<
  typeof insightsStorageLimitPreviewSchema
>;
export type InsightsStorageLimitSet = z.infer<
  typeof insightsStorageLimitSetSchema
>;
