import {
  FLOW_LEVELS,
  INPUT_TYPES,
  type FlowInput,
  type FlowSnapshot,
} from "@repo/core/modules/flow/domain/flow/flow.types";
import type {
  FrozenFlow,
  FrozenStep,
  SnapshotFlowStep,
} from "@repo/core/modules/flow/domain/flow/sub-flow.types";
import type { ToolTrust } from "@repo/core/modules/flow/domain/flow/tool-trust.types";
import {
  snapshotHeadSchema,
  snapshotStepSchema,
  snapshotWorkflowStepSchema,
  stepRouteSchema,
  variantStepSchema,
} from "@repo/core/modules/flow/mappers/flow-snapshot-step.mapper";
import { flowSourceSchema } from "@repo/core/modules/flow/mappers/flow-source.mapper";
import { TOOL_CONFIRMS } from "@repo/core/modules/tool/tool.service";
import type { FlowLabel } from "@repo/sdk/label";
import { z } from "zod";

const flowInputSchema: z.ZodType<FlowInput> = z.object({
  name: z.string(),
  types: z.array(z.enum(INPUT_TYPES)),
  required: z.boolean(),
  default: z.string().nullable(),
  label: z.string().nullable(),
  description: z.string().nullable(),
  options: z.array(z.string()),
  many: z.boolean(),
  min: z.number().nullable(),
  max: z.number().nullable(),
  suggest: z.string().nullable(),
  strict: z.boolean(),
  secret: z.boolean(),
});

const skillVersionsSchema = z
  .array(
    z.object({
      skill: z.string(),
      level: z.enum(FLOW_LEVELS),
      digest: z.string(),
    }),
  )
  .default([]);

const toolTrustSchema: z.ZodType<ToolTrust | null> = z
  .object({
    root: z.string().default(""),
    confirms: z.record(z.string(), z.enum(TOOL_CONFIRMS)),
    checked: z.array(z.string()).default([]),
    yeses: z
      .array(
        z.object({
          root: z.string(),
          script: z.string(),
          fingerprint: z.string(),
        }),
      )
      .default([]),
    asks: z.array(z.string()).nullable().default(null),
  })
  .nullable()
  .default(null);

const flowLabelSchema: z.ZodType<FlowLabel> = z.object({
  key: z.string(),
  value: z.discriminatedUnion("kind", [
    z.object({ kind: z.literal("text"), text: z.string().nullable() }),
    z.object({ kind: z.literal("input"), name: z.string() }),
    z.object({
      kind: z.literal("output"),
      step: z.string(),
      key: z.string(),
    }),
  ]),
});

type FlowStepOf<Step> = Omit<SnapshotFlowStep, "flow"> & {
  flow: Omit<FrozenFlow, "steps"> & { steps: Step[] };
};

function snapshotFlowStepSchemaOf<Step>(
  frozenStepSchema: z.ZodType<Step>,
): z.ZodType<FlowStepOf<Step>> {
  return z.object({
    kind: z.literal("flow"),
    id: z.string(),
    flow: z.object({
      ref: z.object({
        level: z.enum(FLOW_LEVELS),
        repoPath: z.string().nullable(),
        name: z.string(),
      }),
      source: flowSourceSchema.nullable(),
      inputs: z.array(flowInputSchema),
      requires: z.array(z.string()),
      steps: z.array(frozenStepSchema),
      skillVersions: skillVersionsSchema,
      toolTrust: toolTrustSchema,
    }),
    argument: z.string().nullable(),
    transition: z.literal("goes-on"),
    foreach: z.string().nullable(),
    variantStep: variantStepSchema,
    outputs: z.null(),
    route: stepRouteSchema.nullable(),
    notify: z.null(),
  });
}

const frozenStepSchema: z.ZodType<FrozenStep> = z.union([
  snapshotStepSchema,
  snapshotWorkflowStepSchema,
]);

const broughtScriptSchema = z.object({
  path: z.string(),
  fingerprint: z.string(),
});

export const flowSnapshotSchema: z.ZodType<FlowSnapshot> = z.object({
  ...snapshotHeadSchema,
  steps: z.array(
    z.union([frozenStepSchema, snapshotFlowStepSchemaOf(frozenStepSchema)]),
  ),
  skills: z.array(z.string()).nullable(),
  argumentSecret: z.boolean(),
  labels: z.array(flowLabelSchema).default([]),
  brought: z
    .array(
      z.union([
        broughtScriptSchema.extend({ content: z.string() }),
        broughtScriptSchema,
      ]),
    )
    .default([]),
  skillVersions: skillVersionsSchema,
  toolTrust: toolTrustSchema,
  outside: z
    .object({ inputs: z.array(z.string()), launchText: z.boolean() })
    .nullable()
    .default(null),
});
