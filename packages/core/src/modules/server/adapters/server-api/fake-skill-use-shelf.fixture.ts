import type { Unidentified } from "@repo/core/modules/server/adapters/server-api/fake-server-api.constants";
import { memberIdOf } from "@repo/core/modules/server/adapters/server-api/fake-server-api.schema";
import type { Granted } from "@repo/core/modules/server/adapters/server-api/fake-server-api.types";
import type {
  AppendSkillUsesRefusal,
  ServerSkillUsesPort,
  SessionKey,
  SharedSkillUse,
  SkillUsesAnswer,
} from "@repo/core/modules/server/adapters/server-api/server-api.port";
import {
  flowStepStartsByFit,
  skillUsesByFit,
} from "@repo/core/modules/server/adapters/server-api/server-skill-use.mapper";
import type { SharedFlowStepStart } from "@repo/server-contract/shared-flow-step-start";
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

export class FakeSkillUseShelf implements ServerSkillUsesPort {
  private readonly kept = new Map<string, ShelvedSkillUse>();
  private readonly stepStarts = new Set<string>();

  public constructor(
    private readonly member: (
      session: SessionKey,
    ) => Promise<Granted | Unidentified>,
  ) {}

  public async append(
    session: SessionKey,
    uses: readonly SharedSkillUse[],
  ): Promise<SkillUsesAnswer> {
    const granted = await this.member(session);
    if ("failure" in granted) {
      return granted;
    }
    const { script, account } = granted;
    const { fit, unfit } = skillUsesByFit(uses);
    const stored = this.keep(
      { orgId: script.organisationId, memberId: memberIdOf(account.email) },
      fit,
    );
    return stored === "invalid"
      ? { ok: false, failure: "refused", reason: stored }
      : { ok: true, value: { stored, unfit } };
  }

  public async appendFlowStepStarts(
    session: SessionKey,
    starts: readonly SharedFlowStepStart[],
  ): Promise<SkillUsesAnswer> {
    const granted = await this.member(session);
    if ("failure" in granted) {
      return granted;
    }
    const { script } = granted;
    const { fit, unfit } = flowStepStartsByFit(starts);
    let stored = 0;
    for (const start of fit) {
      const key = `${script.organisationId ?? ""}/${start.id}`;
      if (!this.stepStarts.has(key)) {
        this.stepStarts.add(key);
        stored += 1;
      }
    }
    return { ok: true, value: { stored, unfit } };
  }

  private keep(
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
