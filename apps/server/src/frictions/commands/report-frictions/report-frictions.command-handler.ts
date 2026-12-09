import { Inject, Injectable } from "@nestjs/common";
import { CommandHandler, type ICommandHandler } from "@nestjs/cqrs";
import { ClockService } from "@repo/core/modules/clock/clock.service";

import { AccountsService } from "~/accounts/accounts.service";
import { ReportFrictionsCommand } from "~/frictions/commands/report-frictions/report-frictions.command";
import type { ReportFrictionsResponseDto } from "~/frictions/commands/report-frictions/report-frictions.response.dto";
import {
  FRICTION_REPOSITORY,
  type FrictionRepositoryPort,
} from "~/frictions/database/friction.repository.port";

@CommandHandler(ReportFrictionsCommand)
@Injectable()
export class ReportFrictionsCommandHandler implements ICommandHandler<ReportFrictionsCommand> {
  public constructor(
    @Inject(FRICTION_REPOSITORY)
    private readonly frictions: FrictionRepositoryPort,
    private readonly accounts: AccountsService,
    private readonly clock: ClockService,
  ) {}

  public async execute({
    props,
  }: ReportFrictionsCommand): Promise<ReportFrictionsResponseDto> {
    const orgId = this.accounts.organizationId();
    const receivedAt = this.clock.now();
    const stored = await this.frictions.insertMany(
      props.frictions.map((friction) => ({
        ...friction,
        memberId: props.memberId,
        orgId,
        receivedAt,
      })),
    );
    return { stored };
  }
}
