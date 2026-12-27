import { Inject, Injectable } from "@nestjs/common";

import { AccountsService } from "~/accounts/accounts.service";
import {
  FRICTION_REPOSITORY,
  type FrictionFilters,
  type FrictionRepositoryPort,
  type ReadFriction,
} from "~/frictions/database/friction.repository.port";

export type { ReadFriction } from "~/frictions/database/friction.repository.port";

export interface FrictionSearch extends Omit<FrictionFilters, "orgId"> {
  limit: number;
}

export interface FoundFrictions {
  total: number;
  latest: ReadFriction[];
}

@Injectable()
export class FrictionsService {
  public constructor(
    @Inject(FRICTION_REPOSITORY)
    private readonly frictions: FrictionRepositoryPort,
    private readonly accounts: AccountsService,
  ) {}

  public async find({
    limit,
    ...search
  }: FrictionSearch): Promise<FoundFrictions> {
    const filters = { ...search, orgId: this.accounts.organizationId() };
    const [total, latest] = await Promise.all([
      this.frictions.count(filters),
      this.frictions.page(filters, limit),
    ]);
    return { total, latest };
  }

  public repoNames(memberId: string | null): Promise<string[]> {
    return this.frictions.repoNames(this.accounts.organizationId(), memberId);
  }
}
