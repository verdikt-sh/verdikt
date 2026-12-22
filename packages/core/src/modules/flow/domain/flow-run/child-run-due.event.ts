import type { ItemValue } from "@repo/core/modules/flow/domain/flow/flow.types";

export class ChildRunDueEvent {
  public constructor(
    public readonly props: {
      runId: string;
      seq: number;
      item: ItemValue | null;
    },
  ) {}
}
