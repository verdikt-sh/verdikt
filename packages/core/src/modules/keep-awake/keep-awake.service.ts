import {
  Inject,
  Injectable,
  type OnApplicationBootstrap,
  type OnModuleDestroy,
} from "@nestjs/common";
import { EventsHandler, type IEventHandler } from "@nestjs/cqrs";
import type { ClockTimer } from "@repo/core/modules/clock/adapters/clock/clock.port";
import { ClockService } from "@repo/core/modules/clock/clock.service";
import {
  KEEP_AWAKE_PORT,
  type KeepAwakePort,
} from "@repo/core/modules/keep-awake/adapters/keep-awake/keep-awake.port";
import type { LoggerPort } from "@repo/core/modules/logging/adapters/logger/logger.port";
import { LoggingService } from "@repo/core/modules/logging/logging.service";
import { NotificationService } from "@repo/core/modules/notification/notification.service";
import { PreferenceChangedEvent } from "@repo/core/modules/preference/domain/preference/preference-changed.event";
import { PreferenceService } from "@repo/core/modules/preference/preference.service";
import { ScriptService } from "@repo/core/modules/script/script.service";
import { SessionService } from "@repo/core/modules/session/session.service";
import { ToolService } from "@repo/core/modules/tool/tool.service";

export type { KeepAwakeDelegate } from "@repo/core/modules/keep-awake/adapters/keep-awake/delegated-keep-awake.adapter";

export const AWAKE_AFTER_WORK_MS = 30_000;

export interface KeepAwakeChoice {
  get(name: "keepAwake"): Promise<boolean>;
}

interface Watch {
  stop: AbortController;
  workingSessions: Set<string>;
  liveScripts: number;
  isToolRunning: boolean;
  isAnswerAwaited: boolean;
  isNotificationHeld: boolean;
}

@EventsHandler(PreferenceChangedEvent)
@Injectable()
export class KeepAwakeService
  implements
    IEventHandler<PreferenceChangedEvent>,
    OnApplicationBootstrap,
    OnModuleDestroy
{
  private readonly logger: LoggerPort;
  private watch: Watch | null = null;
  private isAwake = false;
  private letSleep: ClockTimer | null = null;
  private reads = 0;
  private isClosed = false;

  public constructor(
    @Inject(KEEP_AWAKE_PORT) private readonly computer: KeepAwakePort,
    @Inject(PreferenceService)
    private readonly preferences: KeepAwakeChoice,
    @Inject(SessionService)
    private readonly sessions: Pick<SessionService, "watchStatuses">,
    @Inject(ScriptService)
    private readonly scripts: Pick<ScriptService, "watchLive">,
    @Inject(ToolService)
    private readonly tools: Pick<
      ToolService,
      "isAnyCallRunning" | "watchCalls"
    >,
    @Inject(NotificationService)
    private readonly notifications: Pick<
      NotificationService,
      "watchAwaitingAnswer" | "watchHeld"
    >,
    private readonly clock: ClockService,
    logging: LoggingService,
  ) {
    this.logger = logging.child({ context: "keep-awake" });
  }

  public onApplicationBootstrap(): void {
    void this.follow();
  }

  public async handle({ name }: PreferenceChangedEvent): Promise<void> {
    if (name === "keepAwake") {
      await this.follow();
    }
  }

  public onModuleDestroy(): void {
    this.isClosed = true;
    this.unwatch();
  }

  private async follow(): Promise<void> {
    this.reads += 1;
    const read = this.reads;
    try {
      const isWanted = await this.preferences.get("keepAwake");
      if (this.isClosed || read !== this.reads) {
        return;
      }
      if (!isWanted) {
        this.unwatch();
      } else if (this.watch === null) {
        this.startWatching();
      }
    } catch (error) {
      if (!this.isClosed) {
        this.logger.warn("whether to keep the computer awake was not read", {
          err: error,
        });
      }
    }
  }

  private startWatching(): void {
    const watch: Watch = {
      stop: new AbortController(),
      workingSessions: new Set(),
      liveScripts: 0,
      isToolRunning: false,
      isAnswerAwaited: false,
      isNotificationHeld: false,
    };
    this.watch = watch;
    for (const followed of [
      this.followSessions(watch),
      this.followScripts(watch),
      this.followTools(watch),
      this.followAnswers(watch),
      this.followHeld(watch),
    ]) {
      followed.catch((error: unknown) => {
        this.lost(watch, error);
      });
    }
  }

  private async followSessions(watch: Watch): Promise<void> {
    const { signal } = watch.stop;
    for await (const { changes } of this.sessions.watchStatuses({ signal })) {
      for (const { sessionId, status } of changes) {
        if (status === "working") {
          watch.workingSessions.add(sessionId);
        } else {
          watch.workingSessions.delete(sessionId);
        }
      }
      this.settle(watch);
    }
  }

  private async followScripts(watch: Watch): Promise<void> {
    const { signal } = watch.stop;
    for await (const { scripts } of this.scripts.watchLive({ signal })) {
      watch.liveScripts = scripts.length;
      this.settle(watch);
    }
  }

  private async followTools(watch: Watch): Promise<void> {
    const { signal } = watch.stop;
    const look = (): void => {
      watch.isToolRunning = this.tools.isAnyCallRunning();
      this.settle(watch);
    };
    look();
    const changes = this.tools.watchCalls({ signal });
    while ((await changes.next()).done !== true) {
      look();
    }
  }

  private async followAnswers(watch: Watch): Promise<void> {
    const { signal } = watch.stop;
    for await (const isAwaited of this.notifications.watchAwaitingAnswer({
      signal,
    })) {
      watch.isAnswerAwaited = isAwaited;
      this.settle(watch);
    }
  }

  private async followHeld(watch: Watch): Promise<void> {
    const { signal } = watch.stop;
    for await (const isHeld of this.notifications.watchHeld({ signal })) {
      watch.isNotificationHeld = isHeld;
      this.settle(watch);
    }
  }

  private settle(watch: Watch): void {
    if (watch !== this.watch) {
      return;
    }
    if (this.isBusy(watch)) {
      this.letSleep?.cancel();
      this.letSleep = null;
      this.set(true);
      return;
    }
    if (this.isAwake) {
      this.letSleep ??= this.clock.timer(
        new Date(this.clock.now().getTime() + AWAKE_AFTER_WORK_MS),
        () => {
          this.letSleep = null;
          this.set(false);
        },
      );
    }
  }

  private isBusy(watch: Watch): boolean {
    return (
      watch.workingSessions.size > 0 ||
      watch.liveScripts > 0 ||
      watch.isToolRunning ||
      watch.isAnswerAwaited ||
      watch.isNotificationHeld
    );
  }

  private lost(watch: Watch, error: unknown): void {
    if (watch !== this.watch) {
      return;
    }
    this.logger.error(
      "what works can no longer be followed, so the computer may sleep",
      { err: error },
    );
    this.unwatch();
  }

  private unwatch(): void {
    this.watch?.stop.abort();
    this.watch = null;
    this.letSleep?.cancel();
    this.letSleep = null;
    this.set(false);
  }

  private set(isAwake: boolean): void {
    if (this.isAwake !== isAwake) {
      this.isAwake = isAwake;
      this.computer.set(isAwake);
    }
  }
}
