import { Command } from "@nestjs/cqrs";
import type {
  SessionEffort,
  SessionPermissionMode,
  SessionView,
} from "@repo/core/modules/session/session.service";

export interface AddSessionProps {
  id: string;
  taskId: string;
  prompt: string;
  model: string;
  effort: SessionEffort;
  permissionMode: SessionPermissionMode;
  fastMode: boolean;
}

export class AddSessionCommand extends Command<SessionView> {
  public constructor(public readonly props: AddSessionProps) {
    super();
  }
}
