import { Command } from "@nestjs/cqrs";
import type { RunToolResponseDto } from "@repo/core/modules/tool/commands/run-tool/run-tool.response.dto";
import type {
  ShownTool,
  ToolGiven,
} from "@repo/core/modules/tool/domain/tool-call/tool-call.types";

export interface RunToolProps {
  repoId: string | null;
  name: string;
  given: ToolGiven;
  shown: ShownTool;
  trusts: boolean;
  byPerson: boolean;
  conversationId: string | null;
}

export class RunToolCommand extends Command<RunToolResponseDto> {
  public constructor(public readonly props: RunToolProps) {
    super();
  }
}
