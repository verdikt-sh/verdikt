import { Inject, Injectable } from "@nestjs/common";
import { CommandHandler, type ICommandHandler } from "@nestjs/cqrs";
import { ClockService } from "@repo/core/modules/clock/clock.service";
import { SEND_KINDS, type SendKind } from "@repo/server-contract/send-rule";

import { AccountsService } from "~/accounts/accounts.service";
import { ReportSendingCommand } from "~/sending/commands/report-sending/report-sending.command";
import {
  SEND_REPORT_REPOSITORY,
  type SendReportRepositoryPort,
} from "~/sending/database/send-report.repository.port";

@CommandHandler(ReportSendingCommand)
@Injectable()
export class ReportSendingCommandHandler implements ICommandHandler<ReportSendingCommand> {
  public constructor(
    @Inject(SEND_REPORT_REPOSITORY)
    private readonly reports: SendReportRepositoryPort,
    private readonly accounts: AccountsService,
    private readonly clock: ClockService,
  ) {}

  public async execute({
    props: { memberId, deviceId, sends },
  }: ReportSendingCommand): Promise<void> {
    const known = sends.flatMap((reported): [SendKind, boolean][] => {
      const kind = SEND_KINDS.find((name) => name === reported.kind);
      return kind === undefined ? [] : [[kind, reported.sends]];
    });
    await this.reports.replace({
      memberId,
      deviceId,
      sends: new Map(known),
      at: this.clock.now(),
    });
    const devices = await this.reports.devicesOf(memberId);
    const signedIn = await this.accounts.signedInDevices(devices);
    await this.reports.forget(devices.filter((id) => !signedIn.has(id)));
  }
}
