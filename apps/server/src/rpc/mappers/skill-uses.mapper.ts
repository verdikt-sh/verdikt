import type {
  SkillUsesInput,
  SkillUsesStored,
} from "@repo/server-contract/skill-uses.contract";

import type { Viewer } from "~/access/viewer";
import { AppendSkillUsesCommand } from "~/skill-uses/commands/append-skill-uses/append-skill-uses.command";
import type { AppendSkillUsesResponseDto } from "~/skill-uses/commands/append-skill-uses/append-skill-uses.response.dto";

export function toAppendSkillUsesCommand(
  input: SkillUsesInput,
  viewer: Viewer,
): AppendSkillUsesCommand {
  return new AppendSkillUsesCommand({
    memberId: viewer.memberId,
    uses: input.uses.map((use) => ({
      ...use,
      at: new Date(use.at),
      flowSteps: use.flowSteps ?? null,
    })),
  });
}

export function toSkillUsesStored(
  appended: AppendSkillUsesResponseDto,
): SkillUsesStored {
  return { stored: appended.stored };
}
