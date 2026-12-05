import type { MemberResponseDto } from "~/accounts/dto/member.response.dto";

export interface GetAccountResponseDto {
  member: MemberResponseDto;
  organizationId: string;
  organizationName: string;
  pluginRepository: string | null;
  serverUrl: string;
  deviceId: string;
}
