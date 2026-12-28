import { Injectable } from "@nestjs/common";
import { CommandHandler, type ICommandHandler } from "@nestjs/cqrs";
import { RunToolCommand } from "@repo/core/modules/tool/commands/run-tool/run-tool.command";
import type { RunToolResponseDto } from "@repo/core/modules/tool/commands/run-tool/run-tool.response.dto";
import { ToolTrustNeedsPersonException } from "@repo/core/modules/tool/domain/tool/tool.exceptions";
import { ToolService, USUAL_RULES } from "@repo/core/modules/tool/tool.service";

@CommandHandler(RunToolCommand)
@Injectable()
export class RunToolCommandHandler implements ICommandHandler<RunToolCommand> {
  public constructor(private readonly tools: ToolService) {}

  public async execute({
    props: { byPerson, ...props },
  }: RunToolCommand): Promise<RunToolResponseDto> {
    if (props.trusts && !byPerson) {
      throw new ToolTrustNeedsPersonException("Only the user trusts a tool.");
    }
    return this.tools.run({
      ...props,
      worktree: null,
      caller: { kind: "person" },
      rules: USUAL_RULES,
    });
  }
}
