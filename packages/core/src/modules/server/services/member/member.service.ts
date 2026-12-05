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
import type { ListedMember } from "@repo/core/modules/server/services/member/member.types";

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

  public async rename(name: string): Promise<void> {
    await this.server.call(
      (session) => this.api.renameAccount(session, name),
      {},
    );
    const access = await this.directoryAccess();
    if (access !== null) {
      await this.directory.reread(access);
    }
  }

  public async list(): Promise<ListedMember[]> {
    const members = await this.server.call(
      (session) => this.api.listMembers(session),
      { forbidden: notAllowed },
    );
    const session = await this.server.current();
    return members.map((member) => ({
      ...member,
      you: member.email === session?.email,
    }));
  }

  public remove(memberId: string): Promise<DevicesSignedOut> {
    return this.server.call(
      (session) => this.api.removeMember(session, memberId),
      memberRefusals(),
    );
  }

  public resetPassword(memberId: string): Promise<DevicesSignedOut> {
    return this.server.call(
      (session) => this.api.resetMemberPassword(session, memberId),
      memberRefusals(),
    );
  }

  public createInvitationLink(): Promise<IssuedAccessLink> {
    return this.server.call(
      (session) => this.api.createInvitationLink(session),
      { forbidden: notAllowed },
    );
  }

  public createResetLink(memberId: string): Promise<IssuedAccessLink> {
    return this.server.call(
      (session) => this.api.createResetLink(session, memberId),
      memberRefusals(),
    );
  }

  public async revokeAccessLink(linkId: string): Promise<void> {
    await this.server.call(
      (session) => this.api.revokeAccessLink(session, linkId),
      { forbidden: notAllowed, "link-unknown": () => ({ value: null }) },
    );
  }

  private async directoryAccess(): Promise<DirectoryAccess | null> {
    const session = await this.server.current();
    const incompatibility = await this.server.incompatibility();
    return this.directory.accessOf(session, incompatibility === null);
  }
}
