import { Command } from "@nestjs/cqrs";

import type { RenameMemberResponseDto } from "~/accounts/commands/rename-member/rename-member.response.dto";

export interface RenameMemberProps {
  memberId: string;
  name: string;
}

export class RenameMemberCommand extends Command<RenameMemberResponseDto> {
  public constructor(public readonly props: RenameMemberProps) {
    super();
  }
}
