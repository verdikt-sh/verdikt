import { Module } from "@nestjs/common";
import { CoreDatabaseModule } from "@repo/core/modules/database/database.module";

import { AccountsModule } from "~/accounts/accounts.module";
import { ReportSendingCommandHandler } from "~/sending/commands/report-sending/report-sending.command-handler";
import { SetSendRuleCommandHandler } from "~/sending/commands/set-send-rule/set-send-rule.command-handler";
import { SendReportRepository } from "~/sending/database/send-report.repository";
import { SEND_REPORT_REPOSITORY } from "~/sending/database/send-report.repository.port";
import { SendRuleRepository } from "~/sending/database/send-rule.repository";
import { SEND_RULE_REPOSITORY } from "~/sending/database/send-rule.repository.port";
import { SENDING_DB } from "~/sending/database/sending.tables";
import { GetSendCoverageQueryHandler } from "~/sending/queries/get-send-coverage/get-send-coverage.query-handler";
import { GetSendRulesQueryHandler } from "~/sending/queries/get-send-rules/get-send-rules.query-handler";
import { StorageModule } from "~/storage/storage.module";

@Module({
  imports: [AccountsModule, StorageModule],
  providers: [
    CoreDatabaseModule.provideTables(SENDING_DB),
    { provide: SEND_RULE_REPOSITORY, useClass: SendRuleRepository },
    { provide: SEND_REPORT_REPOSITORY, useClass: SendReportRepository },
    SetSendRuleCommandHandler,
    ReportSendingCommandHandler,
    GetSendRulesQueryHandler,
    GetSendCoverageQueryHandler,
  ],
})
export class SendingModule {}
