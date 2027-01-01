import { type DynamicModule, Global, Module } from "@nestjs/common";
import { CoreConfigService } from "@repo/core/modules/config/config.service";
import { CoreDatabaseModule } from "@repo/core/modules/database/database.module";
import { LoggingService } from "@repo/core/modules/logging/logging.service";
import { CorePreferenceModule } from "@repo/core/modules/preference/preference.module";
import { ProcessService } from "@repo/core/modules/process/process.service";
import {
  ACCOUNT_NAME_PORT,
  type AccountNamePort,
} from "@repo/core/modules/server/adapters/account-name/account-name.port";
import { CliAccountNameAdapter } from "@repo/core/modules/server/adapters/account-name/cli-account-name.adapter";
import { FakeAccountNameAdapter } from "@repo/core/modules/server/adapters/account-name/fake-account-name.adapter";
import {
  DEVICE_NAME_PORT,
  type DeviceNamePort,
} from "@repo/core/modules/server/adapters/device-name/device-name.port";
import { FakeDeviceNameAdapter } from "@repo/core/modules/server/adapters/device-name/fake-device-name.adapter";
import { ScutilDeviceNameAdapter } from "@repo/core/modules/server/adapters/device-name/scutil-device-name.adapter";
import { FakeServerApiAdapter } from "@repo/core/modules/server/adapters/server-api/fake-server-api.adapter";
import { HttpServerApiAdapter } from "@repo/core/modules/server/adapters/server-api/http-server-api.adapter";
import {
  SERVER_API_PORT,
  type ServerApiPort,
} from "@repo/core/modules/server/adapters/server-api/server-api.port";
import { AcceptAccessLinkCommandHandler } from "@repo/core/modules/server/commands/accept-access-link/accept-access-link.command-handler";
import { CheckServerCommandHandler } from "@repo/core/modules/server/commands/check-server/check-server.command-handler";
import { ConnectServerCommandHandler } from "@repo/core/modules/server/commands/connect-server/connect-server.command-handler";
import { CreateInvitationLinkCommandHandler } from "@repo/core/modules/server/commands/create-invitation-link/create-invitation-link.command-handler";
import { CreateResetLinkCommandHandler } from "@repo/core/modules/server/commands/create-reset-link/create-reset-link.command-handler";
import { DismissAccessLinkCommandHandler } from "@repo/core/modules/server/commands/dismiss-access-link/dismiss-access-link.command-handler";
import { OpenAccessLinkCommandHandler } from "@repo/core/modules/server/commands/open-access-link/open-access-link.command-handler";
import { RemoveMemberCommandHandler } from "@repo/core/modules/server/commands/remove-member/remove-member.command-handler";
import { RenameAccountCommandHandler } from "@repo/core/modules/server/commands/rename-account/rename-account.command-handler";
import { ResetMemberPasswordCommandHandler } from "@repo/core/modules/server/commands/reset-member-password/reset-member-password.command-handler";
import { RevokeAccessLinkCommandHandler } from "@repo/core/modules/server/commands/revoke-access-link/revoke-access-link.command-handler";
import { SignOutDeviceCommandHandler } from "@repo/core/modules/server/commands/sign-out-device/sign-out-device.command-handler";
import { MemberDirectoryRepository } from "@repo/core/modules/server/database/member-directory/member-directory.repository";
import { MEMBER_DIRECTORY_REPOSITORY } from "@repo/core/modules/server/database/member-directory/member-directory.repository.port";
import { SERVER_DB } from "@repo/core/modules/server/database/server.tables";
import { CompatibilityDomainService } from "@repo/core/modules/server/domain/services/compatibility/compatibility.domain-service";
import { HolderDomainService } from "@repo/core/modules/server/domain/services/holder/holder.domain-service";
import { ServerAnswerDomainService } from "@repo/core/modules/server/domain/services/server-answer/server-answer.domain-service";
import { GetAccessLinkQueryHandler } from "@repo/core/modules/server/queries/get-access-link/get-access-link.query-handler";
import { GetServerQueryHandler } from "@repo/core/modules/server/queries/get-server/get-server.query-handler";
import { ListDevicesQueryHandler } from "@repo/core/modules/server/queries/list-devices/list-devices.query-handler";
import { ListMembersQueryHandler } from "@repo/core/modules/server/queries/list-members/list-members.query-handler";
import { ListSignedOutOrganisationsQueryHandler } from "@repo/core/modules/server/queries/list-signed-out-organisations/list-signed-out-organisations.query-handler";
import { ServerService } from "@repo/core/modules/server/server.service";
import { AccessLinkService } from "@repo/core/modules/server/services/access-link/access-link.service";
import { ConversationCopiesService } from "@repo/core/modules/server/services/conversation-copies/conversation-copies.service";
import { MemberDirectoryService } from "@repo/core/modules/server/services/member-directory/member-directory.service";
import { MemberService } from "@repo/core/modules/server/services/member/member.service";
import { ServerCallsService } from "@repo/core/modules/server/services/server-calls/server-calls.service";
import { ServerConnectionsService } from "@repo/core/modules/server/services/server-connections/server-connections.service";
import { ServerFeaturesService } from "@repo/core/modules/server/services/server-features/server-features.service";
import { ServerOfferedService } from "@repo/core/modules/server/services/server-offered/server-offered.service";
import { ServerUpdatesService } from "@repo/core/modules/server/services/server-updates/server-updates.service";
import { SessionAdoptionService } from "@repo/core/modules/server/services/session-adoption/session-adoption.service";
import { SessionSecretService } from "@repo/core/modules/server/services/session-secret/session-secret.service";
import { SignedOutOrganisationsService } from "@repo/core/modules/server/services/signed-out-organisations/signed-out-organisations.service";

export interface ServerModuleOptions {
  scriptFile: string | null;
}

@Global()
@Module({})
export class CoreServerModule {
  public static forRoot({ scriptFile }: ServerModuleOptions): DynamicModule {
    return {
      module: CoreServerModule,
      imports: [CorePreferenceModule],
      providers: [
        {
          provide: SERVER_API_PORT,
          useFactory: (
            config: CoreConfigService,
            logging: LoggingService,
          ): ServerApiPort =>
            config.getAdapterMode() === "fake" || scriptFile !== null
              ? new FakeServerApiAdapter(scriptFile)
              : new HttpServerApiAdapter({
                  logger: logging.child({ context: "server" }),
                }),
          inject: [CoreConfigService, LoggingService],
        },
        {
          provide: DEVICE_NAME_PORT,
          useFactory: (
            config: CoreConfigService,
            processes: ProcessService,
            logging: LoggingService,
          ): DeviceNamePort =>
            config.getAdapterMode() === "fake"
              ? new FakeDeviceNameAdapter()
              : new ScutilDeviceNameAdapter({
                  processes,
                  logger: logging.child({ context: "server" }),
                  platform: config.getHostPlatform(),
                }),
          inject: [CoreConfigService, ProcessService, LoggingService],
        },
        {
          provide: ACCOUNT_NAME_PORT,
          useFactory: (
            config: CoreConfigService,
            processes: ProcessService,
            logging: LoggingService,
          ): AccountNamePort =>
            config.getAdapterMode() === "fake"
              ? new FakeAccountNameAdapter()
              : new CliAccountNameAdapter({
                  processes,
                  logger: logging.child({ context: "server" }),
                  platform: config.getHostPlatform(),
                }),
          inject: [CoreConfigService, ProcessService, LoggingService],
        },
        CoreDatabaseModule.provideTables(SERVER_DB),
        {
          provide: MEMBER_DIRECTORY_REPOSITORY,
          useClass: MemberDirectoryRepository,
        },
        MemberDirectoryService,
        CompatibilityDomainService,
        HolderDomainService,
        ServerAnswerDomainService,
        ServerService,
        ServerFeaturesService,
        ServerConnectionsService,
        ServerCallsService,
        SignedOutOrganisationsService,
        ServerUpdatesService,
        ServerOfferedService,
        ConversationCopiesService,
        SessionSecretService,
        SessionAdoptionService,
        GetServerQueryHandler,
        ListDevicesQueryHandler,
        ListSignedOutOrganisationsQueryHandler,
        ConnectServerCommandHandler,
        CheckServerCommandHandler,
        SignOutDeviceCommandHandler,
        AccessLinkService,
        GetAccessLinkQueryHandler,
        OpenAccessLinkCommandHandler,
        AcceptAccessLinkCommandHandler,
        DismissAccessLinkCommandHandler,
        MemberService,
        ListMembersQueryHandler,
        RemoveMemberCommandHandler,
        RenameAccountCommandHandler,
        ResetMemberPasswordCommandHandler,
        CreateInvitationLinkCommandHandler,
        CreateResetLinkCommandHandler,
        RevokeAccessLinkCommandHandler,
      ],
      exports: [ServerService],
    };
  }
}
