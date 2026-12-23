import type { RunParent } from "@repo/core/modules/flow/domain/flow-run/flow-run.types";

export class ChildStepFailedEvent {
  public constructor(
    public readonly props: {
      runId: string;
      parent: RunParent;
    },
  ) {}
}
