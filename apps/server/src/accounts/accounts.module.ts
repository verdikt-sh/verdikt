import { Module } from "@nestjs/common";
import { CoreDatabaseModule } from "@repo/core/modules/database/database.module";

import { AccountsService } from "~/accounts/accounts.service";
import { AcceptLinkCommandHandler } from "~/accounts/commands/accept-link/accept-link.command-handler";
import { CreateInvitationCommandHandler } from "~/accounts/commands/create-invitation/create-invitation.command-handler";
import { CreateResetCommandHandler } from "~/accounts/commands/create-reset/create-reset.command-handler";
import { RemoveMemberCommandHandler } from "~/accounts/commands/remove-member/remove-member.command-handler";
import { RenameMemberCommandHandler } from "~/accounts/commands/rename-member/rename-member.command-handler";
import { ResetPasswordCommandHandler } from "~/accounts/commands/reset-password/reset-password.command-handler";
import { RevokeLinkCommandHandler } from "~/accounts/commands/revoke-link/revoke-link.command-handler";
import { SignOutDeviceCommandHandler } from "~/accounts/commands/sign-out-device/sign-out-device.command-handler";
import { AccountRepository } from "~/accounts/database/account.repository";
import { ACCOUNT_REPOSITORY } from "~/accounts/database/account.repository.port";
import { ACCOUNTS_DB } from "~/accounts/database/accounts.tables";
import { MemberRepository } from "~/accounts/database/member.repository";
import { MEMBER_REPOSITORY } from "~/accounts/database/member.repository.port";
import { OrganizationRepository } from "~/accounts/database/organization.repository";
import { ORGANIZATION_REPOSITORY } from "~/accounts/database/organization.repository.port";
import { ResetLinkRepository } from "~/accounts/database/reset-link.repository";
import { RESET_LINK_REPOSITORY } from "~/accounts/database/reset-link.repository.port";
import { DevicesService } from "~/accounts/devices.service";
import { FirstAdminService } from "~/accounts/first-admin.service";
import { MembersService } from "~/accounts/members.service";
import { GetAccountQueryHandler } from "~/accounts/queries/get-account/get-account.query-handler";
import { InspectLinkQueryHandler } from "~/accounts/queries/inspect-link/inspect-link.query-handler";
import { ListDevicesQueryHandler } from "~/accounts/queries/list-devices/list-devices.query-handler";
import { ListMemberDirectoryQueryHandler } from "~/accounts/queries/list-member-directory/list-member-directory.query-handler";
import { ListMembersQueryHandler } from "~/accounts/queries/list-members/list-members.query-handler";
import { AuthModule } from "~/auth/auth.module";

@Module({
  imports: [AuthModule],
  providers: [
    CoreDatabaseModule.provideTables(ACCOUNTS_DB),
    { provide: ACCOUNT_REPOSITORY, useClass: AccountRepository },
    { provide: MEMBER_REPOSITORY, useClass: MemberRepository },
    { provide: ORGANIZATION_REPOSITORY, useClass: OrganizationRepository },
    ResetLinkRepository,
    { provide: RESET_LINK_REPOSITORY, useExisting: ResetLinkRepository },
    AccountsService,
    FirstAdminService,
    MembersService,
    DevicesService,
    CreateInvitationCommandHandler,
    CreateResetCommandHandler,
    RevokeLinkCommandHandler,
    AcceptLinkCommandHandler,
    ResetPasswordCommandHandler,
    RemoveMemberCommandHandler,
    SignOutDeviceCommandHandler,
    RenameMemberCommandHandler,
    InspectLinkQueryHandler,
    GetAccountQueryHandler,
    ListMembersQueryHandler,
    ListMemberDirectoryQueryHandler,
    ListDevicesQueryHandler,
  ],
  exports: [AccountsService],
})
export class AccountsModule {}
