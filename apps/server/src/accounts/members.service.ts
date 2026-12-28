import { Inject, Injectable } from "@nestjs/common";
import { ClockService } from "@repo/core/modules/clock/clock.service";
import { ROLES } from "@repo/server-contract/access";

import {
  ACCOUNT_REPOSITORY,
  type MemberWithDevices,
  type AccountRepositoryPort,
} from "~/accounts/database/account.repository.port";
import {
  MEMBER_REPOSITORY,
  type MemberRepositoryPort,
} from "~/accounts/database/member.repository.port";
import { MemberNotFoundException } from "~/accounts/domain/accounts.exceptions";
import { MemberNameVO } from "~/accounts/domain/member/member-name.vo";
import type { MemberEntity } from "~/accounts/domain/member/member.entity";

export interface Renamed {
  member: MemberEntity;
  changed: boolean;
}

export interface MemberRenaming {
  memberId: string;
  name: string;
}

export interface MemberAction {
  actorId: string;
  memberId: string;
}

function byRoleThenArrival(
  left: MemberWithDevices,
  right: MemberWithDevices,
): number {
  return (
    ROLES.indexOf(left.member.role) - ROLES.indexOf(right.member.role) ||
    left.member.joinedAt.getTime() - right.member.joinedAt.getTime() ||
    (left.member.id < right.member.id ? -1 : 1)
  );
}

function byNameThenId(left: MemberEntity, right: MemberEntity): number {
  if (left.name !== right.name) return left.name < right.name ? -1 : 1;
  return left.id < right.id ? -1 : 1;
}

@Injectable()
export class MembersService {
  public constructor(
    @Inject(ACCOUNT_REPOSITORY)
    private readonly accounts: AccountRepositoryPort,
    private readonly clock: ClockService,
    @Inject(MEMBER_REPOSITORY)
    private readonly memberRows: MemberRepositoryPort,
  ) {}

  public async find(memberId: string): Promise<MemberEntity | null> {
    return this.memberRows.find(memberId);
  }

  public async rename({ memberId, name }: MemberRenaming): Promise<Renamed> {
    const typed = MemberNameVO.from(name).value;
    const before = await this.memberRows.find(memberId);
    if (before === null) {
      throw new MemberNotFoundException();
    }
    if (before.name === typed) {
      return { member: before, changed: false };
    }
    const member = await this.memberRows.rename({
      memberId,
      name: typed,
      at: this.clock.now(),
    });
    if (member === null) {
      throw new MemberNotFoundException();
    }
    return { member, changed: true };
  }

  public async list(): Promise<MemberWithDevices[]> {
    const members = await this.accounts.listMembers(this.clock.now());
    return members.toSorted(byRoleThenArrival);
  }

  public async directory(): Promise<MemberEntity[]> {
    const members = await this.accounts.listMembers(this.clock.now());
    return members.map(({ member }) => member).toSorted(byNameThenId);
  }

  public async remove(action: MemberAction): Promise<number> {
    const at = this.clock.now();
    await this.actionable(action);
    const devicesSignedOut = await this.accounts.removeMember({
      memberId: action.memberId,
      at,
    });
    if (devicesSignedOut === null) {
      throw new MemberNotFoundException();
    }
    return devicesSignedOut;
  }

  public async resetPassword(action: MemberAction): Promise<number> {
    const at = this.clock.now();
    await this.actionable(action);
    const devicesSignedOut = await this.accounts.resetPassword({
      memberId: action.memberId,
      at,
    });
    if (devicesSignedOut === null) {
      throw new MemberNotFoundException();
    }
    return devicesSignedOut;
  }

  public async actionable({
    actorId,
    memberId,
  }: MemberAction): Promise<MemberEntity> {
    const member = await this.memberRows.find(memberId);
    if (member === null) {
      throw new MemberNotFoundException();
    }
    const refusal = member.refusalFor(actorId);
    if (refusal !== null) {
      throw refusal;
    }
    return member;
  }
}
