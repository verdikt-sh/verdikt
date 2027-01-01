import { Inject, Injectable } from "@nestjs/common";
import { KeyedQueue } from "@repo/core/libs/async/keyed-queue";
import { uuidV7 } from "@repo/core/libs/ids/uuid-v7";
import { ClockService } from "@repo/core/modules/clock/clock.service";
import {
  PENDING_REMOVAL_REPOSITORY,
  type PendingRemovalRepositoryPort,
} from "@repo/core/modules/device-storage/database/pending-removal/pending-removal.repository.port";
import { type StorageScope } from "@repo/core/modules/device-storage/domain/device-storage/device-storage.catalog";
import { PendingRemovalGoneException } from "@repo/core/modules/device-storage/domain/device-storage/device-storage.exceptions";
import type {
  PendingRemoval,
  StoredItem,
} from "@repo/core/modules/device-storage/domain/device-storage/device-storage.types";
import { PendingRemovalAggregate } from "@repo/core/modules/device-storage/domain/pending-removal/pending-removal.aggregate";
import {
  KeepRuleDomainService,
  type LeavingItem,
  RULED_KINDS,
  type RuledKind,
} from "@repo/core/modules/device-storage/domain/services/keep-rule/keep-rule.domain-service";
import { RemovalUndoDomainService } from "@repo/core/modules/device-storage/domain/services/removal-undo/removal-undo.domain-service";
import { StorageChoicesDomainService } from "@repo/core/modules/device-storage/domain/services/storage-choices/storage-choices.domain-service";
import type {
  DeviceStorageChoices,
  StorageChoicesChange,
} from "@repo/core/modules/device-storage/domain/storage-choices/storage-choices.types";
import { ItemRemovalService } from "@repo/core/modules/device-storage/services/item-removal/item-removal.service";
import { LatestEventsService } from "@repo/core/modules/device-storage/services/latest-events/latest-events.service";
import { LoadDaysService } from "@repo/core/modules/device-storage/services/load-days/load-days.service";
import { RemovalHoldsService } from "@repo/core/modules/device-storage/services/removal-holds/removal-holds.service";
import { RemovalWaitService } from "@repo/core/modules/device-storage/services/removal-wait/removal-wait.service";
import { StorageChangesService } from "@repo/core/modules/device-storage/services/storage-changes/storage-changes.service";
import { StorageChoicesService } from "@repo/core/modules/device-storage/services/storage-choices/storage-choices.service";
import { StoredKindsService } from "@repo/core/modules/device-storage/services/stored-kinds/stored-kinds.service";
import { LoggingService } from "@repo/core/modules/logging/logging.service";

interface Settling {
  kind: RuledKind;
  before: DeviceStorageChoices | null;
}

interface ScopeSettling extends Settling {
  scope: StorageScope;
  held: PendingRemovalAggregate | null;
  choices: DeviceStorageChoices;
}

interface ScopeSettled extends ScopeSettling {
  lost: StoredItem[];
}

const ALWAYS = () => Promise.resolve(true);

type Shortening = Extract<StorageChoicesChange, { scope: StorageScope }>;

function mayShorten(change: StorageChoicesChange): change is Shortening {
  return (
    change.type === "choose" ||
    change.type === "inherit" ||
    change.type === "reset"
  );
}

function idsOf(items: readonly StoredItem[]): Set<string> {
  return new Set(items.map(({ id }) => id));
}

@Injectable()
export class PendingRemovalsService {
  private readonly settling = new KeyedQueue();

  public constructor(
    @Inject(PENDING_REMOVAL_REPOSITORY)
    private readonly removals: PendingRemovalRepositoryPort,
    private readonly kinds: StoredKindsService,
    private readonly choices: StorageChoicesService,
    private readonly chosen: StorageChoicesDomainService,
    private readonly rules: KeepRuleDomainService,
    private readonly items: ItemRemovalService,
    private readonly latest: LatestEventsService,
    private readonly load: LoadDaysService,
    private readonly holds: RemovalHoldsService,
    private readonly undoes: RemovalUndoDomainService,
    private readonly wait: RemovalWaitService,
    private readonly shown: StorageChangesService,
    private readonly clock: ClockService,
    private readonly logger: LoggingService,
  ) {}

  public async pending(): Promise<PendingRemoval[]> {
    const now = this.clock.now();
    return (await this.removals.findAll())
      .filter((removal) => removal.isShown)
      .map((removal) => removal.summary(now));
  }

  public async leavingDates(): Promise<Map<string, number>> {
    const now = this.clock.now();
    return new Map(
      (await this.removals.findAll()).flatMap((removal) =>
        removal.shown.map(({ id }) => [
          JSON.stringify([removal.kind, id]),
          removal.leavesFrom(now).getTime(),
        ]),
      ),
    );
  }

  public async change(change: StorageChoicesChange): Promise<void> {
    const before = await this.choices.read();
    const held = mayShorten(change) ? await this.hold(change, before) : [];
    try {
      await this.choices.change(change);
    } finally {
      this.holds.changed(held);
    }
    const after = await this.choices.read();
    if (after !== null) {
      await this.settleChange(before, after);
    }
  }

  public async undo(removalId: string): Promise<void> {
    const removal = await this.removals.getById(removalId);
    if (removal === null) {
      throw new PendingRemovalGoneException(
        "The removal no longer waits, so it cannot be undone",
      );
    }
    await this.change(this.undoes.changeOf(removal));
    await this.removals.delete(removal);
    this.shown.changed("removals");
  }

  public async settleAll(): Promise<void> {
    const choices = await this.choices.read();
    if (choices === null) {
      return;
    }
    const waiting = await this.removals.findAll();
    for (const kind of this.rules.concerned(choices, waiting)) {
      await this.settle({ kind, before: null });
    }
  }

  public async removeDue(): Promise<void> {
    await this.wait.count();
    const now = this.clock.now();
    for (const removal of await this.removals.findAll()) {
      if (removal.isDue(now)) {
        await this.settling.run(removal.kind, () => this.removeOne(removal.id));
      }
    }
  }

  private async settleChange(
    before: DeviceStorageChoices | null,
    after: DeviceStorageChoices,
  ): Promise<void> {
    const held = new Set(
      (await this.removals.findAll()).map(({ kind }) => kind),
    );
    for (const kind of RULED_KINDS) {
      const isChanged =
        before !== null && this.chosen.isRuleChanged(kind, { before, after });
      if (isChanged || held.has(kind)) {
        await this.settle({ kind, before: isChanged ? before : null });
      }
    }
  }

  private settle(asked: Settling): Promise<void> {
    return this.settling.run(asked.kind, async () => {
      try {
        await this.settleInTurn(asked);
      } catch (error) {
        this.logger.error("what a rule removes could not be settled", {
          kind: asked.kind,
          err: error,
        });
      }
    });
  }

  private async settleInTurn({ kind, before }: Settling): Promise<void> {
    const stored = this.kinds.named(kind);
    if (stored === null || (stored.remove === null && kind !== "load")) {
      return;
    }
    const items = await this.kinds.itemsOf(stored, {
      refreshesBehind: true,
    });
    const facts = items === null ? null : await this.items.factsOf(items);
    if (items === null || facts === null) {
      return;
    }
    const held = (await this.removals.findAll()).filter(
      (removal) => removal.kind === kind,
    );
    const leaving = this.latest.isBound(kind, facts.choices)
      ? await this.latest.leaving(held, facts.choices)
      : this.rules.leaving(items, facts);
    if (leaving === null) {
      return;
    }
    const scopes = new Set([
      ...held.map(({ scope }) => scope),
      ...leaving.map(({ scope }) => scope),
    ]);
    for (const scope of scopes) {
      await this.settleScope({
        kind,
        before,
        scope,
        held: held.findLast((removal) => removal.scope === scope) ?? null,
        lost: leaving
          .filter((one) => one.scope === scope && one.item.comesBack === "no")
          .map(({ item }) => item),
        choices: facts.choices,
      });
    }
    if (leaving.some(({ item }) => item.comesBack !== "no")) {
      await this.items.remove({
        kind,
        pick: (all, now) =>
          this.rules
            .leaving(all, now)
            .map(({ item }) => item)
            .filter(({ comesBack }) => comesBack !== "no"),
        isAsked: ALWAYS,
      });
    }
  }

  private async settleScope(asked: ScopeSettled): Promise<void> {
    const { kind, before, scope, held, lost, choices } = asked;
    const isMore = lost.some(({ id }) => held?.hasShown(id) !== true);
    const isSettled = held?.isShown === true && (before === null || !isMore);
    if (held !== null && (lost.length === 0 || isSettled)) {
      await this.narrow(held, idsOf(lost));
      return;
    }
    if (lost.length === 0) {
      return;
    }
    await this.wait.count();
    const at = this.clock.now();
    await this.removals.save(
      PendingRemovalAggregate.propose({
        id: held?.id ?? uuidV7(at),
        kind,
        scope,
        items: lost,
        restores: this.undoes.restoresOf({ before, after: choices }, asked),
        at,
      }),
    );
    this.shown.changed("removals");
  }

  private async narrow(
    held: PendingRemovalAggregate,
    ids: ReadonlySet<string>,
  ): Promise<void> {
    if (this.holds.isChanging(held.id)) {
      return;
    }
    const kept = held.keepingOnly(ids, this.clock.now());
    if (kept.isShown && kept.shown.length === held.shown.length) {
      return;
    }
    await (kept.isShown
      ? this.removals.save(kept)
      : this.removals.delete(held));
    this.shown.changed("removals");
  }

  private async dueOne(id: string): Promise<PendingRemovalAggregate | null> {
    const removal = await this.removals.getById(id);
    return removal?.isShown === true && removal.isDue(this.clock.now())
      ? removal
      : null;
  }

  private stillDue(id: string): () => Promise<boolean> {
    const seen = new Set<number>();
    return async () => {
      const version = this.shown.versionOf("removals");
      if (seen.has(version)) {
        return true;
      }
      if ((await this.dueOne(id)) === null) {
        return false;
      }
      seen.add(version);
      return true;
    };
  }

  private async hold(
    change: Shortening,
    before: DeviceStorageChoices | null,
  ): Promise<string[]> {
    const choices = {
      before,
      after: this.chosen.changed(before ?? this.chosen.initial(), change),
    };
    const held: string[] = [];
    if (this.load.isShortened(choices)) {
      held.push(await this.settling.run("load", () => this.load.hold(choices)));
    }
    if (this.latest.isBack(choices)) {
      held.push(await this.latest.hold(choices, change.scope));
    }
    return held;
  }

  private async removeOne(id: string): Promise<void> {
    const removal = await this.dueOne(id);
    if (removal === null) {
      return;
    }
    const isMine = ({ item, scope }: LeavingItem) =>
      scope === removal.scope && removal.hasShown(item.id);
    const stored = this.kinds.named(removal.kind);
    if (stored === null) {
      return;
    }
    const choices = await this.choices.read();
    if (choices === null) {
      return;
    }
    if (stored.remove !== null && !this.latest.isBound(removal.kind, choices)) {
      const { isDone } = await this.items.remove({
        kind: removal.kind,
        pick: (items, facts) =>
          this.rules
            .leaving(items, facts)
            .filter(isMine)
            .map(({ item }) => item),
        isAsked: this.stillDue(id),
      });
      if (!isDone) {
        return;
      }
    }
    await this.removals.delete(removal);
    this.shown.changed("removals");
  }
}
