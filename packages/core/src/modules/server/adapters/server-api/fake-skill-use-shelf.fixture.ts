import type { AppendSkillUsesRefusal } from "@repo/core/modules/server/adapters/server-api/server-api.port";
import {
  isPersonalSkillUse,
  type SharedSkillUse,
  sharedSkillUseSchema,
} from "@repo/server-contract/shared-skill-use";

export interface ShelvedSkillUse extends SharedSkillUse {
  orgId: string | null;
  memberId: string;
}

function takes(use: SharedSkillUse): boolean {
  return (
    sharedSkillUseSchema.safeParse(use).success && !isPersonalSkillUse(use)
  );
}

export class FakeSkillUseShelf {
  private readonly kept = new Map<string, ShelvedSkillUse>();

  public append(
    { orgId, memberId }: { orgId: string | null; memberId: string },
    uses: readonly SharedSkillUse[],
  ): number | AppendSkillUsesRefusal {
    if (!uses.every(takes)) {
      return "invalid";
    }
    let stored = 0;
    for (const use of uses) {
      const key = `${orgId ?? ""}/${use.id}`;
      if (!this.kept.has(key)) {
        this.kept.set(key, { ...use, orgId, memberId });
        stored += 1;
      }
    }
    return stored;
  }
}
