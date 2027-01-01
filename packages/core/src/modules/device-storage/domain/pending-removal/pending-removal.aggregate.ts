import { Entity } from "@repo/core/libs/ddd/entity.base";
import type {
  DeviceKind,
  StorageScope,
} from "@repo/core/modules/device-storage/domain/device-storage/device-storage.catalog";
import type {
  PendingRemoval,
  StoredItem,
} from "@repo/core/modules/device-storage/domain/device-storage/device-storage.types";
import { DAY_MS } from "@repo/core/modules/device-storage/domain/services/keep-rule/keep-rule.domain-service";
import type { ScopeChoices } from "@repo/core/modules/device-storage/domain/storage-choices/storage-choices.types";

const WAIT_DAYS = 7;

const COUNTED_WAIT_MS = WAIT_DAYS * 3_600_000;

export type ShownItem = Pick<StoredItem, "id" | "bytes">;

export type Restores =
  | { type: "choose"; keep: ScopeChoices["keep"] }
  | { type: "inherit" }
  | { type: "pin" };

export interface PendingRemovalProps {
  kind: DeviceKind;
  scope: StorageScope;
  shown: ShownItem[];
  restores: Restores;
  leavesAt: Date;
  waitedMs: number;
}

export interface ProposedRemoval {
  id: string;
  kind: DeviceKind;
  scope: StorageScope;
  items: readonly StoredItem[];
  restores: Restores;
  at: Date;
}

export class PendingRemovalAggregate extends Entity<PendingRemovalProps> {
  private readonly shownIds = new Set(this.props.shown.map(({ id }) => id));

  public static dueAfter(at: Date): Date {
    return new Date(at.getTime() + WAIT_DAYS * DAY_MS);
  }

  public static propose({
    id,
    kind,
    scope,
    items,
    restores,
    at,
  }: ProposedRemoval): PendingRemovalAggregate {
    return new PendingRemovalAggregate({
      id,
      props: {
        kind,
        scope,
        restores,
        shown: items.map((item) => ({ id: item.id, bytes: item.bytes })),
        leavesAt: PendingRemovalAggregate.dueAfter(at),
        waitedMs: 0,
      },
      createdAt: at,
      updatedAt: at,
    });
  }

  public get kind(): DeviceKind {
    return this.props.kind;
  }

  public get scope(): StorageScope {
    return this.props.scope;
  }

  public get shown(): readonly ShownItem[] {
    return this.props.shown;
  }

  public get isShown(): boolean {
    return this.props.shown.length > 0;
  }

  public get restores(): Restores {
    return this.props.restores;
  }

  public get leavesAt(): Date {
    return this.props.leavesAt;
  }

  public get waitedMs(): number {
    return this.props.waitedMs;
  }

  public isDue(now: Date): boolean {
    return this.leavesFrom(now) <= now;
  }

  public leavesFrom(now: Date): Date {
    return new Date(
      Math.max(
        this.props.leavesAt.getTime(),
        now.getTime() + this.runningLeftMs,
      ),
    );
  }

  private get runningLeftMs(): number {
    return Math.max(0, COUNTED_WAIT_MS - this.props.waitedMs);
  }

  public hasShown(id: string): boolean {
    return this.shownIds.has(id);
  }

  public keepingOnly(
    ids: ReadonlySet<string>,
    at: Date,
  ): PendingRemovalAggregate {
    return new PendingRemovalAggregate({
      id: this.id,
      props: {
        ...this.props,
        shown: this.props.shown.filter(({ id }) => ids.has(id)),
      },
      createdAt: this.createdAt,
      updatedAt: at,
    });
  }

  public summary(now: Date): PendingRemoval {
    const leavesAt = this.leavesFrom(now);
    return {
      id: this.id,
      kind: this.props.kind,
      scope: this.props.scope,
      bytes: this.props.shown.reduce((sum, { bytes }) => sum + bytes, 0),
      count: this.props.shown.length,
      askedAt: this.createdAt.getTime(),
      leavesAt: leavesAt.getTime(),
      runningLeftMs: leavesAt > this.props.leavesAt ? this.runningLeftMs : null,
    };
  }
}
