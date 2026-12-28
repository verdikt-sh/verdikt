import { Command } from "@nestjs/cqrs";
import type { LabelNameUndo } from "@repo/core/modules/label/domain/label-names/label-names.types";

export interface UndoLabelNamesProps {
  orgId: string | null;
  undo: readonly LabelNameUndo[];
}

export class UndoLabelNamesCommand extends Command<void> {
  public constructor(public readonly props: UndoLabelNamesProps) {
    super();
  }
}
