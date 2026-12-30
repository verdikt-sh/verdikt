import { Inject, Injectable, type OnModuleDestroy } from "@nestjs/common";
import {
  type WatchFilledOptions,
  WatchedSet,
} from "@repo/core/libs/async/watched-set";
import type { ClockTimer } from "@repo/core/modules/clock/adapters/clock/clock.port";
import { ClockService } from "@repo/core/modules/clock/clock.service";
import type { LoggerPort } from "@repo/core/modules/logging/adapters/logger/logger.port";
import { LoggingService } from "@repo/core/modules/logging/logging.service";
import {
  PRESENCE_PORT,
  type Presence,
  type PresencePort,
} from "@repo/core/modules/notification/adapters/presence/presence.port";

export const AWAY_AFTER_MS = 5 * 60_000;

export const HELD_AT_MOST = 100;

const LOOK_EVERY_MS = 30_000;

export interface HeldNotification {
  needsUser: boolean;
  isOver: () => boolean;
  send: () => Promise<void>;
  drop: () => void;
}

interface HeldSince {
  one: HeldNotification;
  at: Date;
}

@Injectable()
export class HeldNotificationService implements OnModuleDestroy {
  private readonly logger: LoggerPort;
  private readonly held = new WatchedSet<HeldSince>();
  private nextLook: ClockTimer | null = null;

  public constructor(
    @Inject(PRESENCE_PORT) private readonly presence: PresencePort,
    private readonly clock: ClockService,
    logging: LoggingService,
  ) {
    this.logger = logging.child({ context: "notification" });
  }

  public onModuleDestroy(): void {
    this.nextLook?.cancel();
    this.nextLook = null;
    this.emptied();
  }

  public watchHeld(options: WatchFilledOptions): AsyncGenerator<boolean> {
    return this.held.watchFilled(options);
  }

  public async sendOnceAway(one: HeldNotification): Promise<void> {
    if (this.isAway(await this.looked())) {
      await one.send();
      return;
    }
    if (one.isOver()) {
      return;
    }
    this.held.add({ one, at: this.clock.now() });
    this.lookLater();
    await this.madeRoom();
  }

  public forgetOver(): void {
    for (const since of [...this.held].filter(({ one }) => one.isOver())) {
      this.held.delete(since);
    }
  }

  private async madeRoom(): Promise<void> {
    if (this.held.size <= HELD_AT_MOST) {
      return;
    }
    const held = [...this.held];
    const news = held.find(({ one }) => !one.needsUser) ?? null;
    const [oldest = null] = held;
    const leaves = news ?? oldest;
    if (leaves === null) {
      return;
    }
    this.held.delete(leaves);
    if (news === null) {
      await leaves.one.send();
    } else {
      leaves.one.drop();
    }
  }

  private emptied(): HeldSince[] {
    const held = [...this.held];
    for (const since of held) {
      this.held.delete(since);
    }
    return held;
  }

  private lookLater(): void {
    if (this.nextLook !== null || this.held.size === 0) {
      return;
    }
    this.nextLook = this.clock.timer(
      new Date(this.clock.now().getTime() + LOOK_EVERY_MS),
      () => {
        this.nextLook = null;
        void this.lookAgain();
      },
    );
  }

  private async lookAgain(): Promise<void> {
    const presence = await this.looked();
    if (!this.isAway(presence)) {
      this.lookLater();
      return;
    }
    const leftAt =
      presence === null
        ? null
        : new Date(this.clock.now().getTime() - presence.idleMs);
    await Promise.all(
      this.emptied().map(async (since) => {
        if (this.isStillNews(since, leftAt)) {
          await since.one.send();
        } else {
          since.one.drop();
        }
      }),
    );
  }

  private isStillNews({ one, at }: HeldSince, leftAt: Date | null): boolean {
    return one.needsUser || leftAt === null || at >= leftAt;
  }

  private isAway(presence: Presence | null): boolean {
    return (
      presence === null || presence.isLocked || presence.idleMs >= AWAY_AFTER_MS
    );
  }

  private async looked(): Promise<Presence | null> {
    try {
      return await this.presence.look();
    } catch (error) {
      this.logger.warn("whether the user is away could not be told", {
        err: error,
      });
      return null;
    }
  }
}
