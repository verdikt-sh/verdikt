import { Inject, Injectable } from "@nestjs/common";
import { uuidV7 } from "@repo/core/libs/ids/uuid-v7";
import { ClockService } from "@repo/core/modules/clock/clock.service";
import {
  PENDING_REMOVAL_REPOSITORY,
  type PendingRemovalRepositoryPort,
} from "@repo/core/modules/device-storage/database/pending-removal/pending-removal.repository.port";
import { PendingRemovalAggregate } from "@repo/core/modules/device-storage/domain/pending-removal/pending-removal.aggregate";
import {
  type ChangedChoices,
  type HeldRule,
  RemovalUndoDomainService,
} from "@repo/core/modules/device-storage/domain/services/removal-undo/removal-undo.domain-service";
import { RemovalWaitService } from "@repo/core/modules/device-storage/services/removal-wait/removal-wait.service";

@Injectable()
export class RemovalHoldsService {
  private readonly changing = new Set<string>();

  public constructor(
    @Inject(PENDING_REMOVAL_REPOSITORY)
    private readonly removals: PendingRemovalRepositoryPort,
    private readonly undo: RemovalUndoDomainService,
    private readonly wait: RemovalWaitService,
    private readonly clock: ClockService,
  ) {}

  public async hold(choices: ChangedChoices, rule: HeldRule): Promise<string> {
    await this.wait.count();
    const at = this.clock.now();
    const id = rule.held?.id ?? uuidV7(at);
    this.changing.add(id);
    await this.removals.save(
      PendingRemovalAggregate.propose({
        id,
        kind: rule.kind,
        scope: rule.scope,
        items: [],
        restores: this.undo.restoresOf(choices, rule),
        at,
      }),
    );
    return id;
  }

  public isChanging(id: string): boolean {
    return this.changing.has(id);
  }

  public changed(ids: readonly string[]): void {
    for (const id of ids) {
      this.changing.delete(id);
    }
  }
}
