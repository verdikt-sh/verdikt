import { Command } from "@nestjs/cqrs";
import type {
  SuggestFlowInputProps,
  SuggestFlowInputResponseDto,
} from "@repo/core/modules/script/commands/suggest-flow-input/suggest-flow-input.response.dto";

export class SuggestFlowInputCommand extends Command<SuggestFlowInputResponseDto | null> {
  public constructor(public readonly props: SuggestFlowInputProps) {
    super();
  }
}
