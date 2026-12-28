import type { ProblemPlace } from "@repo/core/modules/flow/domain/flow/problem-place.types";
import type { FlowLabel, Label } from "@repo/sdk/label";

export interface WrittenFlowLabel extends FlowLabel {
  place: ProblemPlace | null;
}

export interface LaunchLabels {
  name: string;
  labels: readonly Label[];
}
