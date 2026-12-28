import { Module } from "@nestjs/common";
import { CorePreferenceModule } from "@repo/core/modules/preference/preference.module";
import { AcknowledgeServerUpdateCommandHandler } from "@repo/core/modules/server-update/commands/acknowledge-server-update/acknowledge-server-update.command-handler";
import { StartServerUpdateCommandHandler } from "@repo/core/modules/server-update/commands/start-server-update/start-server-update.command-handler";
import { UpdatePhaseDomainService } from "@repo/core/modules/server-update/domain/services/update-phase/update-phase.domain-service";
import { GetServerUpdateQueryHandler } from "@repo/core/modules/server-update/queries/get-server-update/get-server-update.query-handler";
import { ServerUpdateService } from "@repo/core/modules/server-update/server-update.service";

@Module({
  imports: [CorePreferenceModule],
  providers: [
    UpdatePhaseDomainService,
    ServerUpdateService,
    GetServerUpdateQueryHandler,
    StartServerUpdateCommandHandler,
    AcknowledgeServerUpdateCommandHandler,
  ],
})
export class CoreServerUpdateModule {}
