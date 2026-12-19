import { Injectable } from "@nestjs/common";
import { CommandHandler, type ICommandHandler } from "@nestjs/cqrs";
import { SuggestFlowInputCommand } from "@repo/core/modules/script/commands/suggest-flow-input/suggest-flow-input.command";
import {
  type SuggestAnswer,
  SuggestRunService,
} from "@repo/core/modules/script/services/suggest-run/suggest-run.service";

@CommandHandler(SuggestFlowInputCommand)
@Injectable()
export class SuggestFlowInputCommandHandler implements ICommandHandler<SuggestFlowInputCommand> {
  public constructor(private readonly suggestions: SuggestRunService) {}

  public execute({
    props,
  }: SuggestFlowInputCommand): Promise<SuggestAnswer | null> {
    return this.suggestions.suggest(props);
  }
}
