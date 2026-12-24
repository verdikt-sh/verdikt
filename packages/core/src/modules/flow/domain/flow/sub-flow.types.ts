import type {
  DefinedRoute,
  FlowInput,
  FlowRef,
  FlowSource,
  SnapshotStep,
  StepRoute,
} from "@repo/core/modules/flow/domain/flow/flow.types";
import type { ProblemPlace } from "@repo/core/modules/flow/domain/flow/problem-place.types";
import type { VariantStep } from "@repo/core/modules/flow/domain/flow/variant.types";
import type { SkillVersion } from "@repo/core/modules/skill/domain/skill/skill-version.types";

export interface FlowStep {
  kind: "flow";
  id: string | null;
  flow: string;
  argument: string | null;
  foreach: string | null;
  place: ProblemPlace | null;
  route: DefinedRoute | null;
}

export type FrozenStep = Exclude<SnapshotStep, { kind: "flow" }>;

export interface FrozenFlow {
  ref: FlowRef;
  source: FlowSource | null;
  inputs: FlowInput[];
  requires: string[];
  steps: FrozenStep[];
  skillVersions: SkillVersion[];
}

export interface SnapshotFlowStep {
  kind: "flow";
  id: string;
  flow: FrozenFlow;
  argument: string | null;
  transition: "goes-on";
  foreach: string | null;
  variantStep: VariantStep | null;
  outputs: null;
  route: StepRoute | null;
  notify: null;
}
