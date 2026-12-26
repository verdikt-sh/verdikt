import { Injectable } from "@nestjs/common";
import { CommandHandler, type ICommandHandler } from "@nestjs/cqrs";
import {
  ChooseVersionCommand,
  type VersionChoiceOutcome,
} from "@repo/core/modules/variant/commands/choose-version/choose-version.command";
import { MergeChoiceService } from "@repo/core/modules/variant/services/merge-choice/merge-choice.service";

@CommandHandler(ChooseVersionCommand)
@Injectable()
export class ChooseVersionCommandHandler implements ICommandHandler<ChooseVersionCommand> {
  public constructor(private readonly choices: MergeChoiceService) {}

  public execute({
    props,
  }: ChooseVersionCommand): Promise<VersionChoiceOutcome> {
    return this.choices.choose(props);
  }
}
