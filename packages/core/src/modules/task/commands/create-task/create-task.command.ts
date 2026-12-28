import { Command } from "@nestjs/cqrs";
import type { FlowLaunchFrom } from "@repo/core/modules/flow/flow.service";
import type {
  SessionEffort,
  SessionPermissionMode,
} from "@repo/core/modules/session/session.service";
import type { CreateTaskResponseDto } from "@repo/core/modules/task/commands/create-task/create-task.response.dto";
import type { Label } from "@repo/sdk/label";

export interface CreateTaskSession {
  id: string;
  agent: string | null;
  model: string;
  effort: SessionEffort;
  permissionMode: SessionPermissionMode;
  fastMode: boolean;
}

export interface CreateTaskProps {
  id: string;
  prompt: string;
  inputs: Readonly<Record<string, string>> | null;
  repoId: string;
  startRef: string | null;
  orgId: string | null;
  session: CreateTaskSession;
  labels: readonly Label[];
  from: FlowLaunchFrom;
  withoutTools: readonly string[];
  askToolsOf: readonly string[];
  stepsAgent: string | null;
}

export class CreateTaskCommand extends Command<CreateTaskResponseDto> {
  public constructor(public readonly props: CreateTaskProps) {
    super();
  }
}
