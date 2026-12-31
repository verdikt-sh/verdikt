import { Inject, Injectable, type OnModuleInit } from "@nestjs/common";

import {
  COST_REPOSITORY,
  type CostRepositoryPort,
} from "~/costs/database/cost.repository.port";
import { StorageService } from "~/storage/storage.service";

@Injectable()
export class StoredCostsService implements OnModuleInit {
  public constructor(
    @Inject(COST_REPOSITORY)
    private readonly costs: Pick<CostRepositoryPort, "stored">,
    private readonly storage: StorageService,
  ) {}

  public onModuleInit(): void {
    this.storage.registerFixed({
      name: "costs",
      measure: () => this.costs.stored(),
    });
  }
}
