import type { FlowDetailResponseDto } from "@repo/core/modules/flow/queries/get-flow/get-flow.response.dto";
import type { FlowDefaults, FlowInput } from "@repo/sdk";

export function toFlowDefaults(
  defaults: FlowDetailResponseDto["defaults"],
): FlowDefaults {
  return {
    model: defaults.model,
    effort: defaults.effort,
    permissions: defaults.permissions,
    trustTools: defaults.trustTools,
  };
}

export function toFlowInput(
  input: FlowDetailResponseDto["inputs"][number],
): FlowInput {
  return {
    name: input.name,
    types: [...input.types],
    required: input.required,
    default: input.default,
    label: input.label,
    description: input.description,
    options: [...input.options],
    many: input.many,
    min: input.min,
    max: input.max,
    suggests: input.suggests,
    strict: input.strict,
    secret: input.secret,
    items: input.items,
    budget: input.budget,
  };
}
