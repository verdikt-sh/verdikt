import { Injectable } from "@nestjs/common";
import { CommandHandler, type ICommandHandler } from "@nestjs/cqrs";
import { TestStepCommand } from "@repo/core/modules/script/commands/test-step/test-step.command";
import type { TestStepResponseDto } from "@repo/core/modules/script/commands/test-step/test-step.response.dto";
import { StepTestService } from "@repo/core/modules/script/services/step-test/step-test.service";

@CommandHandler(TestStepCommand)
@Injectable()
export class TestStepCommandHandler implements ICommandHandler<TestStepCommand> {
  public constructor(private readonly tests: StepTestService) {}

  public execute({ props }: TestStepCommand): Promise<TestStepResponseDto> {
    return this.tests.start(props);
  }
}
