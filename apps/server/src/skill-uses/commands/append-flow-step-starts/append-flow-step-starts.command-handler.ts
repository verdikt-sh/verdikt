import { Inject, Injectable } from "@nestjs/common";
import { CommandHandler, type ICommandHandler } from "@nestjs/cqrs";
import { ClockService } from "@repo/core/modules/clock/clock.service";
import { isPersonalFlowStepStart } from "@repo/server-contract/shared-flow-step-start";

import { AccountsService } from "~/accounts/accounts.service";
import { AppendFlowStepStartsCommand } from "~/skill-uses/commands/append-flow-step-starts/append-flow-step-starts.command";
import type { AppendFlowStepStartsResponseDto } from "~/skill-uses/commands/append-flow-step-starts/append-flow-step-starts.response.dto";
import {
  FLOW_STEP_START_REPOSITORY,
  type FlowStepStartRepositoryPort,
} from "~/skill-uses/database/flow-step-start.repository.port";
import { PersonalFlowStepStartException } from "~/skill-uses/domain/skill-uses.exceptions";
import { StorageService } from "~/storage/storage.service";

@CommandHandler(AppendFlowStepStartsCommand)
@Injectable()
export class AppendFlowStepStartsCommandHandler implements ICommandHandler<AppendFlowStepStartsCommand> {
  public constructor(
    @Inject(FLOW_STEP_START_REPOSITORY)
    private readonly stepStarts: FlowStepStartRepositoryPort,
    private readonly accounts: AccountsService,
    private readonly clock: ClockService,
    @Inject(StorageService)
    private readonly storage: Pick<StorageService, "keeps">,
  ) {}

  public async execute({
    props,
  }: AppendFlowStepStartsCommand): Promise<AppendFlowStepStartsResponseDto> {
    if (props.starts.some(isPersonalFlowStepStart)) {
      throw new PersonalFlowStepStartException();
    }
    if (!(await this.storage.keeps("skill-uses"))) {
      return { stored: 0 };
    }
    const stored = await this.stepStarts.insertMany({
      organizationId: this.accounts.organizationId(),
      memberId: props.memberId,
      starts: props.starts,
      at: this.clock.now(),
    });
    return { stored };
  }
}
