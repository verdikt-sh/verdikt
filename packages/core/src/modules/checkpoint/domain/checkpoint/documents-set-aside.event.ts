import type { DocumentMove } from "@repo/core/modules/checkpoint/domain/checkpoint/checkpoint.types";

export class DocumentsSetAsideEvent {
  public constructor(
    public readonly props: {
      taskId: string;
      moves: readonly DocumentMove[];
    },
  ) {}
}
