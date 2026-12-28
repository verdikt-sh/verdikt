import { Command } from "@nestjs/cqrs";
import type { FlowLaunchFrom } from "@repo/core/modules/flow/flow.service";
import type {
  SessionEffort,
  SessionPermissionMode,
} from "@repo/core/modules/session/session.service";
import type { AddSessionResponseDto } from "@repo/core/modules/task/commands/add-session/add-session.response.dto";

export interface AddSessionProps {
  id: string;
  taskId: string;
  prompt: string;
  inputs: Readonly<Record<string, string>> | null;
  from: FlowLaunchFrom;
  withoutTools: readonly string[];
  askToolsOf: readonly string[];
  stepsAgent: string | null;
  agent: string | null;
  model: string;
  effort: SessionEffort;
  permissionMode: SessionPermissionMode;
  fastMode: boolean;
}

export class AddSessionCommand extends Command<AddSessionResponseDto> {
  public constructor(public readonly props: AddSessionProps) {
    super();
  }
}
