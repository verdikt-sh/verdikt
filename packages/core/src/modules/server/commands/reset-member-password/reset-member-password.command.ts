import { Command } from "@nestjs/cqrs";
import type { ResetMemberPasswordResponseDto } from "@repo/core/modules/server/commands/reset-member-password/reset-member-password.response.dto";

export interface ResetMemberPasswordProps {
  orgId: string;
  memberId: string;
}

export class ResetMemberPasswordCommand extends Command<ResetMemberPasswordResponseDto> {
  public constructor(public readonly props: ResetMemberPasswordProps) {
    super();
  }
}
