import type { MemberEntity } from "~/accounts/domain/member/member.entity";

export const MEMBER_REPOSITORY = Symbol("MEMBER_REPOSITORY");

export interface MemberRename {
  memberId: string;
  name: string;
  at: Date;
}

export interface MemberRepositoryPort {
  find(id: string): Promise<MemberEntity | null>;
  rename(rename: MemberRename): Promise<MemberEntity | null>;
}
