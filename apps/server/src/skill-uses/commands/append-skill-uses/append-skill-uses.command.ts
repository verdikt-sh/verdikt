import { Command } from "@nestjs/cqrs";

import type { AppendSkillUsesResponseDto } from "~/skill-uses/commands/append-skill-uses/append-skill-uses.response.dto";
import type { ReceivedSkillUse } from "~/skill-uses/database/skill-use.repository.port";

export interface AppendSkillUsesProps {
  memberId: string;
  uses: readonly ReceivedSkillUse[];
}

export class AppendSkillUsesCommand extends Command<AppendSkillUsesResponseDto> {
  public constructor(public readonly props: AppendSkillUsesProps) {
    super();
  }
}
