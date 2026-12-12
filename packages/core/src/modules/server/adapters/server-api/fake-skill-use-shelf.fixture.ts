import { memberIdOf } from "@repo/core/modules/server/adapters/server-api/fake-server-api.schema";
import type { Granted } from "@repo/core/modules/server/adapters/server-api/fake-server-api.types";
import type {
  AppendedSkillUses,
  AppendSkillUsesRefusal,
  ServerAnswer,
  SharedSkillUse,
} from "@repo/core/modules/server/adapters/server-api/server-api.port";
import { skillUsesByFit } from "@repo/core/modules/server/adapters/server-api/server-skill-use.mapper";
import {
  isPersonalSkillUse,
  type SharedSkillUse as ContractSkillUse,
  sharedSkillUseSchema,
} from "@repo/server-contract/shared-skill-use";

export interface ShelvedSkillUse extends ContractSkillUse {
  orgId: string | null;
  memberId: string;
}

function takes(use: ContractSkillUse): boolean {
  return (
    sharedSkillUseSchema.safeParse(use).success && !isPersonalSkillUse(use)
  );
}

export class FakeSkillUseShelf {
  private readonly kept = new Map<string, ShelvedSkillUse>();

  public answer(
    { script, account }: Granted,
    uses: readonly SharedSkillUse[],
  ): ServerAnswer<AppendedSkillUses, AppendSkillUsesRefusal> {
    const { fit, unfit } = skillUsesByFit(uses);
    const stored = this.append(
      { orgId: script.organisationId, memberId: memberIdOf(account.email) },
      fit,
    );
    return stored === "invalid"
      ? { ok: false, failure: "refused", reason: stored }
      : { ok: true, value: { stored, unfit } };
  }

  private append(
    { orgId, memberId }: { orgId: string | null; memberId: string },
    uses: readonly ContractSkillUse[],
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
