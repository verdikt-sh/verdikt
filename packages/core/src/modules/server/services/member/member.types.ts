import type { Member } from "@repo/core/modules/server/adapters/server-api/server-api.port";

export interface ListedMember extends Member {
  you: boolean;
}

export interface MemberTarget {
  orgId: string;
  memberId: string;
}
