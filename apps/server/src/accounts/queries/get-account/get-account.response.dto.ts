import type { MemberResponseDto } from "~/accounts/dto/member.response.dto";

export interface GetAccountResponseDto {
  member: MemberResponseDto;
  organizationId: string;
  organizationName: string;
  serverUrl: string;
  deviceId: string;
}
