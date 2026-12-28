import { Module } from "@nestjs/common";
import { CoreDatabaseModule } from "@repo/core/modules/database/database.module";

import { AccountsModule } from "~/accounts/accounts.module";
import { AppendCostsCommandHandler } from "~/costs/commands/append-costs/append-costs.command-handler";
import { ForgetCostsCommandHandler } from "~/costs/commands/forget-costs/forget-costs.command-handler";
import { CostRepository } from "~/costs/database/cost.repository";
import { COST_REPOSITORY } from "~/costs/database/cost.repository.port";
import { COSTS_DB } from "~/costs/database/costs.tables";
import { PullCostsQueryHandler } from "~/costs/queries/pull-costs/pull-costs.query-handler";

@Module({
  imports: [AccountsModule],
  providers: [
    CoreDatabaseModule.provideTables(COSTS_DB),
    { provide: COST_REPOSITORY, useClass: CostRepository },
    AppendCostsCommandHandler,
    ForgetCostsCommandHandler,
    PullCostsQueryHandler,
  ],
})
export class CostsModule {}
