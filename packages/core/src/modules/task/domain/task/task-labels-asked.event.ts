import type { Label } from "@repo/sdk/label";

export interface FlowLabelsAsked {
  name: string;
  runId: string | null;
  labels: readonly Label[];
}

export interface TaskLabelsAsked {
  taskId: string;
  labels: readonly Label[];
  flow: FlowLabelsAsked | null;
}

export class TaskLabelsAskedEvent {
  public constructor(public readonly props: TaskLabelsAsked) {}
}
