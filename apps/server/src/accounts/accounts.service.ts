import { randomUUIDv7 } from "node:crypto";

import { Inject, Injectable } from "@nestjs/common";
import { ClockService } from "@repo/core/modules/clock/clock.service";
import { CoreConfigService } from "@repo/core/modules/config/config.service";
import type { LinkKind, LinkState } from "@repo/server-contract/links.contract";

import {
  ACCOUNT_REPOSITORY,
  type Admission,
  type Newcomer,
  type AccountRepositoryPort,
  type AccountRowsSize,
  type AppVersionCount,
} from "~/accounts/database/account.repository.port";
import {
  ORGANIZATION_REPOSITORY,
  type OrganizationRepositoryPort,
} from "~/accounts/database/organization.repository.port";
import {
  RESET_LINK_REPOSITORY,
  type ResetLinkRepositoryPort,
} from "~/accounts/database/reset-link.repository.port";
import {
  LinkNotFoundException,
  MemberEmailRequiredException,
  MemberNotFoundException,
} from "~/accounts/domain/accounts.exceptions";
import { LinkTokenVO } from "~/accounts/domain/link/link-token.vo";
import { LinkAggregate } from "~/accounts/domain/link/link.aggregate";
import { MemberNameVO } from "~/accounts/domain/member/member-name.vo";
import type { MemberEntity } from "~/accounts/domain/member/member.entity";
import {
  type FirstAdminReissue,
  type FirstAdminState,
  FirstAdminService,
} from "~/accounts/first-admin.service";
import { type IssuedLink, LinkUrl } from "~/accounts/link-url";
import { MembersService } from "~/accounts/members.service";
import { AuthService } from "~/auth/auth.service";

export type { AccountRowsSize, AppVersionCount };

export interface InspectedLink {
  kind: LinkKind;
  state: LinkState;
  organizationName: string;
  serverUrl: string;
  invitedBy: string | null;
  email: string | null;
}

export interface Acceptance {
  token: string;
  email: string | null;
  name: string | null;
  password: string;
  deviceName: string;
  appVersion: string;
}

export interface AcceptedLink {
  sessionToken: string;
  expiresAt: Date;
  member: MemberEntity;
}

export interface Account {
  member: MemberEntity;
  organizationId: string;
  organizationName: string;
  serverUrl: string;
  deviceId: string;
}

function normalizedEmail(email: string | null): string | null {
  return email === null ? null : email.trim().toLowerCase();
}

@Injectable()
export class AccountsService {
  #organizationId: string | null = null;

  public constructor(
    @Inject(ACCOUNT_REPOSITORY)
    private readonly accounts: AccountRepositoryPort,
    private readonly auth: AuthService,
    private readonly clock: ClockService,
    private readonly config: CoreConfigService,
    private readonly firstAdmin: FirstAdminService,
    private readonly members: MembersService,
    @Inject(ORGANIZATION_REPOSITORY)
    private readonly organization: OrganizationRepositoryPort,
    @Inject(RESET_LINK_REPOSITORY)
    private readonly resetLinks: ResetLinkRepositoryPort,
  ) {}

  public async ensureOrganization(): Promise<void> {
    this.#organizationId = await this.organization.ensureId({
      value: randomUUIDv7(),
      at: this.clock.now(),
    });
  }

  public async findOrganizationId(): Promise<string | null> {
    return this.#organizationId ?? (await this.organization.findId());
  }

  public organizationId(): string {
    if (this.#organizationId === null) {
      throw new Error("the organization id is read before startup minted it");
    }
    return this.#organizationId;
  }

  public countAppVersions(): Promise<AppVersionCount[]> {
    return this.accounts.countAppVersions(this.clock.now());
  }

  public ensureFirstAdminLink(): Promise<void> {
    return this.firstAdmin.ensureLink();
  }

  public firstAdminState(): Promise<FirstAdminState | null> {
    return this.firstAdmin.state();
  }

  public reissueFirstAdminLink(): Promise<FirstAdminReissue> {
    return this.firstAdmin.reissue();
  }

  public async createInvitation(invitation: {
    createdBy: string;
    email: string | null;
  }): Promise<IssuedLink> {
    const at = this.clock.now();
    const token = LinkTokenVO.mint();
    const link = LinkAggregate.issue({
      id: randomUUIDv7(),
      kind: "invite",
      token,
      email: normalizedEmail(invitation.email),
      memberId: null,
      createdBy: invitation.createdBy,
      at,
    });
    await this.accounts.saveLink(link);
    return new LinkUrl(this.config.getPublicUrl()).issued(link, token);
  }

  public async createReset(reset: {
    createdBy: string;
    memberId: string;
  }): Promise<IssuedLink> {
    const at = this.clock.now();
    const member = await this.members.actionable({
      actorId: reset.createdBy,
      memberId: reset.memberId,
    });
    const token = LinkTokenVO.mint();
    const link = LinkAggregate.issue({
      id: randomUUIDv7(),
      kind: "reset",
      token,
      email: member.email,
      memberId: member.id,
      createdBy: reset.createdBy,
      at,
    });
    if (!(await this.resetLinks.replace(link))) {
      throw new MemberNotFoundException();
    }
    return new LinkUrl(this.config.getPublicUrl()).issued(link, token);
  }

  public async revokeLink(linkId: string): Promise<void> {
    const at = this.clock.now();
    if (!(await this.accounts.revokeLink({ linkId, at }))) {
      throw new LinkNotFoundException();
    }
  }

  public async inspect(token: string): Promise<InspectedLink> {
    const at = this.clock.now();
    const link = await this.findLink(token);
    const state = link.stateAt(at);
    const creator =
      state === "valid" && link.createdBy !== null
        ? await this.members.find(link.createdBy)
        : null;
    return {
      kind: link.kind,
      state,
      organizationName: this.config.getOrganizationName(),
      serverUrl: this.config.getPublicUrl(),
      invitedBy: creator?.name ?? null,
      email: state === "valid" ? link.email : null,
    };
  }

  public async accept(acceptance: Acceptance): Promise<AcceptedLink> {
    const at = this.clock.now();
    const link = await this.findLink(acceptance.token);
    const refusal = link.refusalAt(at);
    if (refusal !== null) {
      throw refusal;
    }
    const admission: Admission =
      link.kind === "reset"
        ? { kind: "reset" }
        : {
            kind: "join",
            newcomer: this.newcomerOf(link, acceptance),
          };
    const credential = await this.auth.passwordCredential({
      password: acceptance.password,
      at,
    });
    const session = await this.auth.grantSession({
      at,
      device: {
        deviceName: acceptance.deviceName,
        appVersion: acceptance.appVersion,
      },
    });
    const member = await this.accounts.acceptLink({
      tokenHash: link.tokenHash,
      at,
      admission,
      credential,
      session,
    });
    return {
      sessionToken: session.token,
      expiresAt: session.expiresAt,
      member,
    };
  }

  public async account(viewer: {
    memberId: string;
    sessionId: string;
  }): Promise<Account> {
    const member = await this.members.find(viewer.memberId);
    if (member === null) {
      throw new Error("the member of a live session is gone");
    }
    return {
      member,
      organizationId: this.organizationId(),
      organizationName: this.config.getOrganizationName(),
      serverUrl: this.config.getPublicUrl(),
      deviceId: viewer.sessionId,
    };
  }

  public directory(): Promise<MemberEntity[]> {
    return this.members.directory();
  }

  public stored(): Promise<AccountRowsSize> {
    return this.accounts.stored();
  }

  public async signedInDevices(deviceIds: string[]): Promise<Set<string>> {
    return new Set(
      await this.accounts.liveSessions({
        ids: deviceIds,
        at: this.clock.now(),
      }),
    );
  }

  private newcomerOf(
    link: LinkAggregate,
    { email: typed, name }: Acceptance,
  ): Newcomer {
    const email = link.email ?? normalizedEmail(typed);
    if (email === null) {
      throw new MemberEmailRequiredException();
    }
    return {
      id: randomUUIDv7(),
      name: (name === null
        ? MemberNameVO.fromEmail(email)
        : MemberNameVO.from(name)
      ).value,
      email,
    };
  }

  private tokenOf(raw: string): LinkTokenVO {
    try {
      return new LinkTokenVO({ value: raw });
    } catch {
      throw new LinkNotFoundException();
    }
  }

  private async findLink(raw: string): Promise<LinkAggregate> {
    const link = await this.accounts.findLinkByTokenHash(
      this.tokenOf(raw).hash(),
    );
    if (link === null) {
      throw new LinkNotFoundException();
    }
    return link;
  }
}
