export class FlowBudgetReachedEvent {
  public constructor(
    public readonly props: {
      runId: string;
      taskId: string;
      seq: number;
      flow: string;
      label: string;
      kind: "skill" | "script" | "tool";
    },
  ) {}
}
