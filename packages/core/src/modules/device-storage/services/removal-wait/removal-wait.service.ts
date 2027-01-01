import { Inject, Injectable } from "@nestjs/common";
import { ClockService } from "@repo/core/modules/clock/clock.service";
import {
  PENDING_REMOVAL_REPOSITORY,
  type PendingRemovalRepositoryPort,
} from "@repo/core/modules/device-storage/database/pending-removal/pending-removal.repository.port";

@Injectable()
export class RemovalWaitService {
  private countedAt: number;

  public constructor(
    @Inject(PENDING_REMOVAL_REPOSITORY)
    private readonly removals: PendingRemovalRepositoryPort,
    private readonly clock: ClockService,
  ) {
    this.countedAt = clock.elapsed();
  }

  public async count(): Promise<void> {
    const from = this.countedAt;
    this.countedAt = this.clock.elapsed();
    if (this.countedAt > from) {
      await this.removals.addWaited(Math.floor(this.countedAt - from));
    }
  }
}
