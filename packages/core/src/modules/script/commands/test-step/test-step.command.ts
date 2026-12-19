import { Command } from "@nestjs/cqrs";
import type {
  TestStepProps,
  TestStepResponseDto,
} from "@repo/core/modules/script/commands/test-step/test-step.response.dto";

export class TestStepCommand extends Command<TestStepResponseDto> {
  public constructor(public readonly props: TestStepProps) {
    super();
  }
}
