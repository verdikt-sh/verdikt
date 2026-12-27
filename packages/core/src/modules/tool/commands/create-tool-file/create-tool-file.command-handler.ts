import { Injectable } from "@nestjs/common";
import { CommandHandler, type ICommandHandler } from "@nestjs/cqrs";
import { OpenInService } from "@repo/core/modules/open-in/open-in.service";
import { CreateToolFileCommand } from "@repo/core/modules/tool/commands/create-tool-file/create-tool-file.command";
import type { CreateToolFileResponseDto } from "@repo/core/modules/tool/commands/create-tool-file/create-tool-file.response.dto";
import { ToolFileNotOpenedException } from "@repo/core/modules/tool/domain/tool/tool.exceptions";
import { ToolNewService } from "@repo/core/modules/tool/services/tool-new/tool-new.service";

@CommandHandler(CreateToolFileCommand)
@Injectable()
export class CreateToolFileCommandHandler implements ICommandHandler<CreateToolFileCommand> {
  public constructor(
    private readonly newTools: ToolNewService,
    private readonly openIn: OpenInService,
  ) {}

  public async execute({
    props,
  }: CreateToolFileCommand): Promise<CreateToolFileResponseDto> {
    const path = await this.newTools.createEmpty(props);
    try {
      return await this.openIn.openInEditor({ path });
    } catch (error) {
      throw new ToolFileNotOpenedException(
        "the file of a new tool is written, and no editor opened it",
        {
          ...(error instanceof Error && { cause: error }),
          metadata: { name: props.name },
        },
      );
    }
  }
}
