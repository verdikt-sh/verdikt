import type { KindCoverage } from "~/sending/domain/send-coverage/send-coverage";

export interface GetSendCoverageResponseDto {
  members: { memberId: string; name: string; kinds: KindCoverage[] }[];
}
