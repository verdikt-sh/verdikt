import { Command } from "@nestjs/cqrs";
import type { NotifierToolChange } from "@repo/core/modules/notification/domain/notifier-tool/notifier-tool.aggregate";

export interface ChangeNotifierToolProps {
  name: string;
  settings: NotifierToolChange;
}

export class ChangeNotifierToolCommand extends Command<void> {
  public constructor(public readonly props: ChangeNotifierToolProps) {
    super();
  }
}
