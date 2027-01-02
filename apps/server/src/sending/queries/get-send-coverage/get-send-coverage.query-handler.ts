import { Inject, Injectable } from "@nestjs/common";
import { type IQueryHandler, QueryHandler } from "@nestjs/cqrs";

import { AccountsService } from "~/accounts/accounts.service";
import {
  SEND_REPORT_REPOSITORY,
  type SendReportRepositoryPort,
} from "~/sending/database/send-report.repository.port";
import { coverageOfMember } from "~/sending/domain/send-coverage/send-coverage";
import { GetSendCoverageQuery } from "~/sending/queries/get-send-coverage/get-send-coverage.query";
import type { GetSendCoverageResponseDto } from "~/sending/queries/get-send-coverage/get-send-coverage.response.dto";

@QueryHandler(GetSendCoverageQuery)
@Injectable()
export class GetSendCoverageQueryHandler implements IQueryHandler<GetSendCoverageQuery> {
  public constructor(
    @Inject(SEND_REPORT_REPOSITORY)
    private readonly reports: Pick<SendReportRepositoryPort, "all">,
    private readonly accounts: AccountsService,
  ) {}

  public async execute(
    _query: GetSendCoverageQuery,
  ): Promise<GetSendCoverageResponseDto> {
    const [members, reports] = await Promise.all([
      this.accounts.directory(),
      this.reports.all(),
    ]);
    const signedIn = await this.accounts.signedInDevices([
      ...new Set(reports.map(({ deviceId }) => deviceId)),
    ]);
    const live = Map.groupBy(
      reports.filter(({ deviceId }) => signedIn.has(deviceId)),
      ({ memberId }) => memberId,
    );
    return {
      members: members.map(({ id, name }) => ({
        memberId: id,
        name,
        kinds: coverageOfMember(live.get(id) ?? []),
      })),
    };
  }
}
