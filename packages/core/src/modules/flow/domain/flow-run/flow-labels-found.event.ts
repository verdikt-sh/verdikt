import type { Label } from "@repo/sdk/label";

export interface RunLabel extends Label {
  step: string | null;
  again: boolean;
}

export class FlowLabelsFoundEvent {
  public constructor(
    public readonly props: {
      runId: string;
      taskId: string;
      flow: string;
      labels: readonly RunLabel[];
    },
  ) {}
}
