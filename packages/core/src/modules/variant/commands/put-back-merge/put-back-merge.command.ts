import { Command } from "@nestjs/cqrs";
import type { MergePutBack } from "@repo/core/modules/variant/services/left-conflict/left-conflict.service";

export type { MergePutBack } from "@repo/core/modules/variant/services/left-conflict/left-conflict.service";

export interface PutBackMergeProps {
  taskId: string;
}

export class PutBackMergeCommand extends Command<MergePutBack> {
  public constructor(public readonly props: PutBackMergeProps) {
    super();
  }
}
