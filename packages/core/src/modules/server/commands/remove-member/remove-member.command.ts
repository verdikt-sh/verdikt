import { Command } from "@nestjs/cqrs";
import type { RemoveMemberResponseDto } from "@repo/core/modules/server/commands/remove-member/remove-member.response.dto";

export interface RemoveMemberProps {
  orgId: string;
  memberId: string;
}

export class RemoveMemberCommand extends Command<RemoveMemberResponseDto> {
  public constructor(public readonly props: RemoveMemberProps) {
    super();
  }
}
