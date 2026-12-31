import { z } from "zod";

import { serverProcedure } from "./access.js";
import { sendingErrors } from "./errors.js";
import { SEND_KINDS, SEND_RULES } from "./send-rule.js";

const revisionSchema = z.number().int().min(0);

const kindNameSchema = z.string().min(1).max(64);

const readRuleSchema = z.enum(SEND_RULES).catch("choice");

export const sendRuleRowSchema = z.object({
  kind: kindNameSchema,
  rule: readRuleSchema,
});

export const sendingRulesSchema = z.object({
  rules: z.array(sendRuleRowSchema),
  full: z.array(kindNameSchema),
  revision: revisionSchema,
});

export const setSendRuleInputSchema = z.object({
  // oxlint-disable-next-line verdikt-server-contract/enum-tolerates-new-values -- a fallback would change the rule of another kind than the one asked for
  kind: z.enum(SEND_KINDS),
  // oxlint-disable-next-line verdikt-server-contract/enum-tolerates-new-values -- a fallback would set another rule than the one asked for
  rule: z.enum(SEND_RULES),
  revision: revisionSchema,
});

export const sendRuleSetSchema = z.object({ revision: revisionSchema });

export const sendReportInputSchema = z.object({
  sends: z
    .array(z.object({ kind: kindNameSchema, sends: z.boolean() }))
    .max(100),
});

export const SEND_COVERAGES = ["sends", "does-not", "not-known"] as const;

export type SendCoverage = (typeof SEND_COVERAGES)[number];

export const sendingCoverageSchema = z.object({
  members: z.array(
    z.object({
      memberId: z.string(),
      name: z.string().nullable(),
      kinds: z.array(
        z.object({
          kind: kindNameSchema,
          coverage: z.enum(SEND_COVERAGES).catch("not-known"),
        }),
      ),
    }),
  ),
});

export const sendingContract = {
  rules: serverProcedure
    .meta({ access: "member" })
    .route({ method: "GET", path: "/sending/rules" })
    .output(sendingRulesSchema),
  setRule: serverProcedure
    .meta({ access: { permission: "storage:manage" } })
    .route({ method: "POST", path: "/sending/rules" })
    .errors(sendingErrors)
    .input(setSendRuleInputSchema)
    .output(sendRuleSetSchema),
  report: serverProcedure
    .meta({ access: "member" })
    .route({ method: "POST", path: "/sending/report" })
    .input(sendReportInputSchema)
    .output(z.object({})),
  coverage: serverProcedure
    .meta({ access: { permission: "storage:manage" } })
    .route({ method: "GET", path: "/sending/coverage" })
    .output(sendingCoverageSchema),
};

export type SendingRules = z.infer<typeof sendingRulesSchema>;

export type SetSendRuleInput = z.infer<typeof setSendRuleInputSchema>;

export type SendRuleSet = z.infer<typeof sendRuleSetSchema>;

export type SendReportInput = z.infer<typeof sendReportInputSchema>;

export type SendingCoverage = z.infer<typeof sendingCoverageSchema>;
