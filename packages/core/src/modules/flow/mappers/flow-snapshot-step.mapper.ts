import {
  ASK_FIELD_TYPES,
  FLOW_LEVELS,
  INPUT_TYPES,
  OUTPUT_TYPES,
  STEP_SESSIONS,
  TRANSITIONS,
} from "@repo/core/modules/flow/domain/flow/flow.types";
import {
  KEEP_RULES,
  STEP_WORKSPACES,
  budgetSchema,
} from "@repo/core/modules/flow/domain/flow/variant.types";
import { MCP_SERVER_ORIGINS } from "@repo/core/modules/mcp-server/mcp-server.service";
import {
  AGENT_NAMES,
  SESSION_EFFORTS,
  SESSION_PERMISSION_MODES,
} from "@repo/core/modules/session/session.service";
import { z } from "zod";

export const frozenMcpServerSchema = z.discriminatedUnion("kind", [
  z.object({
    kind: z.literal("local"),
    name: z.string(),
    origin: z.enum(MCP_SERVER_ORIGINS),
    root: z.string(),
    file: z.string(),
    command: z.string(),
    args: z.array(z.string()),
    secrets: z.array(z.string()),
  }),
  z.object({
    kind: z.literal("remote"),
    name: z.string(),
    origin: z.enum(MCP_SERVER_ORIGINS),
    url: z.string(),
  }),
]);

export const frozenScriptSchema = z.object({
  level: z.enum(FLOW_LEVELS),
  root: z.string(),
  path: z.string(),
  fingerprint: z.string(),
  content: z.string(),
});

export const outputDeclarationsSchema = z
  .array(
    z.object({
      key: z.string(),
      type: z.enum(OUTPUT_TYPES),
      required: z.boolean(),
      secret: z.boolean(),
    }),
  )
  .nullable();

const snapshotOutputSchema = z.object({
  key: z.string(),
  type: z.enum(OUTPUT_TYPES),
  required: z.boolean(),
  secret: z.boolean(),
  refresh: frozenScriptSchema.nullable(),
  show: z.boolean(),
});

export const snapshotOutputsSchema = z.array(snapshotOutputSchema).nullable();

export const inputValueSchema = z.object({
  name: z.string(),
  value: z.string(),
  type: z.enum(INPUT_TYPES),
  secret: z.boolean(),
});

const routeTargetSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("step"), id: z.string() }),
  z.object({ kind: z.literal("end") }),
  z.object({ kind: z.literal("below") }),
]);

export const stepRouteSchema = z.object({
  answer: z.object({ step: z.string(), key: z.string() }).nullable(),
  next: z.discriminatedUnion("kind", [
    z.object({ kind: z.literal("jump"), to: routeTargetSchema }),
    z.object({
      kind: z.literal("table"),
      edges: z.array(z.object({ answer: z.string(), to: routeTargetSchema })),
    }),
  ]),
  max: z.number().int().positive().nullable(),
});

export const snapshotAskStepSchema = z.object({
  kind: z.literal("ask"),
  id: z.string(),
  question: z.string(),
  fields: z.array(
    z.object({
      name: z.string(),
      type: z.enum(ASK_FIELD_TYPES),
      label: z.string().nullable(),
      required: z.boolean(),
      options: z.array(z.string()),
    }),
  ),
  transition: z.literal("goes-on"),
  foreach: z.null(),
  outputs: z.null(),
  route: stepRouteSchema.nullable(),
});

export const snapshotNotifySchema = z
  .object({
    script: frozenScriptSchema,
    with: z.record(z.string(), z.string()),
    secrets: z.array(z.string()),
  })
  .nullable();

export const snapshotChooseStepSchema = z.object({
  kind: z.literal("choose"),
  id: z.string(),
  variants: z.string(),
  question: z.string().nullable(),
  judge: z.object({ step: z.string(), key: z.string().nullable() }).nullable(),
  decides: z.boolean(),
  transition: z.literal("goes-on"),
  foreach: z.null(),
  outputs: z.null(),
  route: stepRouteSchema.nullable(),
  notify: snapshotNotifySchema,
});

export const snapshotMergeStepSchema = z.object({
  kind: z.literal("merge"),
  id: z.string(),
  joins: z.string(),
  resolve: z.object({
    model: z.string(),
    effort: z.enum(SESSION_EFFORTS),
    always: z.boolean(),
  }),
  transition: z.literal("goes-on"),
  foreach: z.null(),
  outputs: z.null(),
  route: stepRouteSchema.nullable(),
  notify: z.null(),
});

export const snapshotLaunchSchema = z.object({
  permissionMode: z.enum(SESSION_PERMISSION_MODES),
  fastMode: z.boolean(),
});

export const snapshotStepV1Schema = z.object({
  skill: z.string(),
  transition: z.enum(TRANSITIONS),
  model: z.string(),
  effort: z.enum(SESSION_EFFORTS),
});

export const snapshotStepV2Schema = snapshotStepV1Schema.extend({
  args: z.string().nullable(),
});

export const snapshotStepV3Schema = snapshotStepV2Schema.extend({
  kind: z.literal("skill"),
  id: z.string(),
});

export const snapshotScriptStepSchema = z.object({
  kind: z.literal("script"),
  id: z.string(),
  script: frozenScriptSchema,
  timeoutMs: z.number().int().positive(),
  transition: z.literal("goes-on"),
});

export const snapshotSkillStepV4Schema = snapshotStepV3Schema.extend({
  outputs: snapshotOutputsSchema,
  route: stepRouteSchema.nullable(),
  session: z.enum(STEP_SESSIONS),
  foreach: z.string().nullable(),
  confirm: z.boolean(),
  notify: snapshotNotifySchema,
  mcp: z.array(frozenMcpServerSchema),
});

export const snapshotScriptStepV2Schema = snapshotScriptStepSchema.extend({
  outputs: snapshotOutputsSchema,
  route: stepRouteSchema.nullable(),
  secrets: z.array(z.string()),
  foreach: z.string().nullable(),
  confirm: z.boolean(),
  notify: snapshotNotifySchema,
});

export const variantStepSchema = z
  .object({
    keep: z.enum(KEEP_RULES),
    state: z.array(z.string()),
    budget: budgetSchema.nullable().default(null),
    workspace: z.enum(STEP_WORKSPACES).default("shared"),
  })
  .nullable();

export const snapshotStepV4Schema = z.discriminatedUnion("kind", [
  snapshotSkillStepV4Schema,
  snapshotScriptStepV2Schema,
  snapshotAskStepSchema.extend({ notify: snapshotNotifySchema }),
  snapshotChooseStepSchema,
]);

export const snapshotStepV5Schema = z.discriminatedUnion("kind", [
  snapshotSkillStepV4Schema.extend({ sameStart: variantStepSchema }),
  snapshotScriptStepV2Schema.extend({ sameStart: variantStepSchema }),
  snapshotAskStepSchema.extend({ notify: snapshotNotifySchema }),
  snapshotChooseStepSchema,
]);

export const snapshotStepV6Schema = z.discriminatedUnion("kind", [
  snapshotSkillStepV4Schema.extend({ variantStep: variantStepSchema }),
  snapshotScriptStepV2Schema.extend({ variantStep: variantStepSchema }),
  snapshotAskStepSchema.extend({ notify: snapshotNotifySchema }),
  snapshotChooseStepSchema,
  snapshotMergeStepSchema,
]);

export const snapshotStepSchema = z.discriminatedUnion("kind", [
  snapshotSkillStepV4Schema.extend({
    variantStep: variantStepSchema,
    agent: z.enum(AGENT_NAMES).nullable(),
  }),
  snapshotScriptStepV2Schema.extend({ variantStep: variantStepSchema }),
  snapshotAskStepSchema.extend({ notify: snapshotNotifySchema }),
  snapshotChooseStepSchema,
  snapshotMergeStepSchema,
]);

export const snapshotHeadSchema = {
  name: z.string(),
  argument: z.string(),
  inputs: z.array(inputValueSchema),
  launch: snapshotLaunchSchema.nullable(),
};

export const snapshotWorkflowStepSchema = z.object({
  kind: z.literal("workflow"),
  id: z.string(),
  workflow: z.string(),
  script: frozenScriptSchema,
  args: z.string().nullable(),
  agent: z.enum(AGENT_NAMES).nullable(),
  model: z.string(),
  effort: z.enum(SESSION_EFFORTS),
  transition: z.literal("goes-on"),
  foreach: z.string().nullable(),
  variantStep: variantStepSchema,
  outputs: z.array(snapshotOutputSchema),
  route: stepRouteSchema.nullable(),
  notify: z.null(),
});
