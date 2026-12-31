import type { DeviceEntity } from "~/accounts/domain/device/device.entity";
import type { LinkAggregate } from "~/accounts/domain/link/link.aggregate";
import type { MemberEntity } from "~/accounts/domain/member/member.entity";
import type { PasswordCredential } from "~/auth/password-credential";
import type { SessionGrant } from "~/auth/session-grant";

export const ACCOUNT_REPOSITORY = Symbol("ACCOUNT_REPOSITORY");

export interface Newcomer {
  id: string;
  name: string;
  email: string;
}

export type Admission =
  | { kind: "reset" }
  | { kind: "join"; newcomer: Newcomer };

export interface LinkAcceptance {
  tokenHash: string;
  at: Date;
  admission: Admission;
  credential: PasswordCredential;
  session: SessionGrant;
}

export interface MemberWithDevices {
  member: MemberEntity;
  deviceCount: number;
}

export interface MemberAt {
  memberId: string;
  at: Date;
}

export interface SessionsAt {
  ids: string[];
  at: Date;
}

export interface AppVersionCount {
  version: string | null;
  devices: number;
}

export interface AccountRowsSize {
  bytes: number;
  count: number;
}

export interface AccountRepositoryPort {
  findLinkByTokenHash(tokenHash: string): Promise<LinkAggregate | null>;
  findOpenFirstAdminLink(): Promise<LinkAggregate | null>;
  ownerExists(): Promise<boolean>;
  listMembers(at: Date): Promise<MemberWithDevices[]>;
  listDevices(member: MemberAt): Promise<DeviceEntity[]>;
  countAppVersions(at: Date): Promise<AppVersionCount[]>;
  stored(): Promise<AccountRowsSize>;
  liveSessions(sessions: SessionsAt): Promise<string[]>;
  saveLink(link: LinkAggregate): Promise<void>;
  replaceFirstAdminLink(link: LinkAggregate): Promise<boolean>;
  revokeLink(link: { linkId: string; at: Date }): Promise<boolean>;
  signOutDevice(device: {
    memberId: string;
    deviceId: string;
  }): Promise<boolean>;
  resetPassword(member: MemberAt): Promise<number | null>;
  removeMember(member: MemberAt): Promise<number | null>;
  acceptLink(acceptance: LinkAcceptance): Promise<MemberEntity>;
}
