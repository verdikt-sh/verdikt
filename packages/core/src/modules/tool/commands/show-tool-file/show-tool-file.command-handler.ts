import { Injectable } from "@nestjs/common";
import { CommandHandler, type ICommandHandler } from "@nestjs/cqrs";
import { ShowToolFileCommand } from "@repo/core/modules/tool/commands/show-tool-file/show-tool-file.command";
import type { ShowToolFileResponseDto } from "@repo/core/modules/tool/commands/show-tool-file/show-tool-file.response.dto";
import { ToolService } from "@repo/core/modules/tool/tool.service";

@CommandHandler(ShowToolFileCommand)
@Injectable()
export class ShowToolFileCommandHandler implements ICommandHandler<ShowToolFileCommand> {
  public constructor(private readonly tools: ToolService) {}

  public async execute({
    props: { with: program, ...file },
  }: ShowToolFileCommand): Promise<ShowToolFileResponseDto> {
    return this.tools.showFile(file, program);
  }
}
