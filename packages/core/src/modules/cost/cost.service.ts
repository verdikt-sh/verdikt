import { Injectable } from "@nestjs/common";
import {
  CostWatchService,
  type WatchCostsOptions,
} from "@repo/core/modules/cost/services/cost-watch/cost-watch.service";

@Injectable()
export class CostService {
  public constructor(private readonly changes: CostWatchService) {}

  public watchChanges(
    options: WatchCostsOptions,
  ): AsyncGenerator<{ revision: number }> {
    return this.changes.watch(options);
  }
}
