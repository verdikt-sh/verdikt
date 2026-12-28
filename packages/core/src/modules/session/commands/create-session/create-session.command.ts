import { Command } from "@nestjs/cqrs";
import type { CreateSessionResponseDto } from "@repo/core/modules/session/commands/create-session/create-session.response.dto";
import type {
  SessionEffort,
  SessionPermissionMode,
} from "@repo/core/modules/session/domain/session/session.types";

export interface CreateSessionProps {
  id: string;
  taskId: string;
  prompt: string;
  agent: string | null;
  model: string;
  effort: SessionEffort;
  permissionMode: SessionPermissionMode;
  fastMode: boolean;
}

export class CreateSessionCommand extends Command<CreateSessionResponseDto> {
  public constructor(public readonly props: CreateSessionProps) {
    super();
  }
}
