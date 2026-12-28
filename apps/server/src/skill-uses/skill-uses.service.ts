import { Inject, Injectable } from "@nestjs/common";

import { AccountsService } from "~/accounts/accounts.service";
import {
  SKILL_USE_FIGURES_REPOSITORY,
  type DayUses,
  type SkillFigures,
  type SkillUseFilters,
  type SkillUseFiguresRepositoryPort,
} from "~/skill-uses/database/skill-use-figures.repository.port";
import { FlowStartDomainService } from "~/skill-uses/domain/flow-start/flow-start.domain-service";
import type { FlowStart } from "~/skill-uses/domain/flow-start/flow-start.types";

export type { FlowStart } from "~/skill-uses/domain/flow-start/flow-start.types";

type UseFilters = Omit<SkillUseFilters, "organizationId">;

@Injectable()
export class SkillUsesService {
  public constructor(
    @Inject(SKILL_USE_FIGURES_REPOSITORY)
    private readonly figures: SkillUseFiguresRepositoryPort,
    private readonly starts: FlowStartDomainService,
    private readonly accounts: AccountsService,
  ) {}

  public skills(filters: UseFilters): Promise<SkillFigures[]> {
    return this.figures.skills(this.inOrganization(filters));
  }

  public count(filters: UseFilters): Promise<number> {
    return this.figures.count(this.inOrganization(filters));
  }

  public perDay(filters: UseFilters): Promise<DayUses[]> {
    return this.figures.perDay(this.inOrganization(filters));
  }

  public async flowStarts({
    since,
    repoName,
    memberId,
    level,
  }: Omit<UseFilters, "caller" | "until">): Promise<FlowStart[]> {
    const uses = await this.figures.flowUses({
      organizationId: this.accounts.organizationId(),
      since,
      level,
    });
    return this.starts
      .startsOf(uses)
      .filter(
        (start) =>
          (repoName === null || start.repo === repoName) &&
          (memberId === null || start.memberId === memberId),
      );
  }

  private inOrganization(filters: UseFilters): SkillUseFilters {
    return { ...filters, organizationId: this.accounts.organizationId() };
  }
}
