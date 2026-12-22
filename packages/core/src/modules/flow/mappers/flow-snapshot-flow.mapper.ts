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
import {
  snapshotHeadSchema,
  snapshotWorkflowStepSchema,
  stepRouteSchema,
  variantStepSchema,
} from "@repo/core/modules/flow/mappers/flow-snapshot-step.mapper";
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

export type StepBeforeWorkflow = Exclude<FrozenStep, { kind: "workflow" }>;

type FlowStepOf<Step> = Omit<SnapshotFlowStep, "flow"> & {
  flow: Omit<FrozenFlow, "steps"> & { steps: Step[] };
};

export type SnapshotBeforeWorkflow = Omit<FlowSnapshot, "steps"> & {
  steps: (StepBeforeWorkflow | FlowStepOf<StepBeforeWorkflow>)[];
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
      source: z
        .discriminatedUnion("kind", [
          z.object({
            kind: z.literal("base"),
            ref: z.string(),
            commit: z.string(),
          }),
          z.object({ kind: z.literal("working-tree") }),
        ])
        .nullable(),
      inputs: z.array(flowInputSchema),
      requires: z.array(z.string()),
      steps: z.array(frozenStepSchema),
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

export interface SnapshotSchemas {
  v19: z.ZodType<Omit<SnapshotBeforeWorkflow, "argumentSecret">>;
  v20: z.ZodType<SnapshotBeforeWorkflow>;
  v21: z.ZodType<FlowSnapshot>;
}

export function snapshotSchemasOf(
  beforeWorkflow: z.ZodType<StepBeforeWorkflow>,
): SnapshotSchemas {
  const frozen: z.ZodType<FrozenStep> = z.union([
    beforeWorkflow,
    snapshotWorkflowStepSchema,
  ]);
  const v19 = z.object({
    ...snapshotHeadSchema,
    steps: z.array(
      z.union([beforeWorkflow, snapshotFlowStepSchemaOf(beforeWorkflow)]),
    ),
    skills: z.array(z.string()).nullable(),
  });
  const v20 = v19.extend({ argumentSecret: z.boolean() });
  return {
    v19,
    v20,
    v21: v20.extend({
      steps: z.array(z.union([frozen, snapshotFlowStepSchemaOf(frozen)])),
    }),
  };
}
