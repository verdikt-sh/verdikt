import { Injectable } from "@nestjs/common";
import { CommandHandler, type ICommandHandler } from "@nestjs/cqrs";
import { RunToolCommand } from "@repo/core/modules/tool/commands/run-tool/run-tool.command";
import type { RunToolResponseDto } from "@repo/core/modules/tool/commands/run-tool/run-tool.response.dto";
import { ToolService, USUAL_RULES } from "@repo/core/modules/tool/tool.service";

@CommandHandler(RunToolCommand)
@Injectable()
export class RunToolCommandHandler implements ICommandHandler<RunToolCommand> {
  public constructor(private readonly tools: ToolService) {}

  public execute({ props }: RunToolCommand): Promise<RunToolResponseDto> {
    return this.tools.run({
      ...props,
      worktree: null,
      caller: { kind: "person" },
      rules: USUAL_RULES,
    });
  }
}
