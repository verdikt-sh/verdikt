import { Inject, Injectable } from "@nestjs/common";
import {
  type DevicesSignedOut,
  type IssuedAccessLink,
  type MemberRefusal,
  SERVER_API_PORT,
  type ServerApiPort,
} from "@repo/core/modules/server/adapters/server-api/server-api.port";
import {
  ServerMemberGoneException,
  ServerNotAllowedException,
} from "@repo/core/modules/server/domain/server/server.exceptions";
import type { Refusals } from "@repo/core/modules/server/domain/services/server-answer/server-answer.domain-service";
import { ServerService } from "@repo/core/modules/server/server.service";
import {
  type DirectoryAccess,
  MemberDirectoryService,
} from "@repo/core/modules/server/services/member-directory/member-directory.service";
import type {
  ListedMember,
  MemberTarget,
} from "@repo/core/modules/server/services/member/member.types";

function notAllowed(): ServerNotAllowedException {
  return new ServerNotAllowedException("The server no longer allows this");
}

function memberRefusals<Value>(): Refusals<Value, MemberRefusal> {
  return {
    forbidden: notAllowed,
    "member-gone": () =>
      new ServerMemberGoneException("The member is no longer there"),
  };
}

@Injectable()
export class MemberService {
  public constructor(
    @Inject(SERVER_API_PORT) private readonly api: ServerApiPort,
    private readonly server: ServerService,
    private readonly directory: MemberDirectoryService,
  ) {}

  public async rename({
    orgId,
    name,
  }: {
    orgId: string;
    name: string;
  }): Promise<void> {
    await this.server.call({
      orgId,
      send: (session) => this.api.renameAccount(session, name),
      refusals: {},
    });
    const access = await this.directoryAccess(orgId);
    if (access !== null) {
      await this.directory.reread(access);
    }
  }

  public async list(orgId: string): Promise<ListedMember[]> {
    const members = await this.server.call({
      orgId,
      send: (session) => this.api.listMembers(session),
      refusals: { forbidden: notAllowed },
    });
    const connection = await this.server.connection(orgId);
    return members.map((member) => ({
      ...member,
      you: member.email === connection?.session.email,
    }));
  }

  public remove({ orgId, memberId }: MemberTarget): Promise<DevicesSignedOut> {
    return this.server.call({
      orgId,
      send: (session) => this.api.removeMember(session, memberId),
      refusals: memberRefusals(),
    });
  }

  public resetPassword({
    orgId,
    memberId,
  }: MemberTarget): Promise<DevicesSignedOut> {
    return this.server.call({
      orgId,
      send: (session) => this.api.resetMemberPassword(session, memberId),
      refusals: memberRefusals(),
    });
  }

  public createInvitationLink(orgId: string): Promise<IssuedAccessLink> {
    return this.server.call({
      orgId,
      send: (session) => this.api.createInvitationLink(session),
      refusals: { forbidden: notAllowed },
    });
  }

  public createResetLink({
    orgId,
    memberId,
  }: MemberTarget): Promise<IssuedAccessLink> {
    return this.server.call({
      orgId,
      send: (session) => this.api.createResetLink(session, memberId),
      refusals: memberRefusals(),
    });
  }

  public async revokeAccessLink({
    orgId,
    linkId,
  }: {
    orgId: string;
    linkId: string;
  }): Promise<void> {
    await this.server.call({
      orgId,
      send: (session) => this.api.revokeAccessLink(session, linkId),
      refusals: {
        forbidden: notAllowed,
        "link-unknown": () => ({ value: null }),
      },
    });
  }

  private async directoryAccess(
    orgId: string,
  ): Promise<DirectoryAccess | null> {
    const connection = await this.server.connection(orgId);
    return this.directory.accessOf(
      connection?.session ?? null,
      connection?.incompatibility === null,
    );
  }
}
