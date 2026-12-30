import { Inject, Injectable } from "@nestjs/common";
import { KeyedQueue } from "@repo/core/libs/async/keyed-queue";
import { ClockService } from "@repo/core/modules/clock/clock.service";
import {
  NOTIFIER_TOOL_REPOSITORY,
  type NotifierToolRepositoryPort,
} from "@repo/core/modules/notification/database/notifier-tool/notifier-tool.repository.port";
import { EventChoicesVO } from "@repo/core/modules/notification/domain/notification-event/event-choices/event-choices.vo";
import type { NotificationEventName } from "@repo/core/modules/notification/domain/notification-event/notification-event.catalog";
import {
  NotifierToolAggregate,
  type NotifierToolChange,
} from "@repo/core/modules/notification/domain/notifier-tool/notifier-tool.aggregate";
import { NotifierToolNotFoundException } from "@repo/core/modules/notification/domain/notifier-tool/notifier-tool.exceptions";
import { PreferenceService } from "@repo/core/modules/preference/preference.service";

export interface ChooseNotificationEventInput {
  tool: string | null;
  event: NotificationEventName;
  isOn: boolean;
}

const THIS_DEVICE = "this device";

@Injectable()
export class NotificationPlaceService {
  private readonly turns = new KeyedQueue();

  public constructor(
    @Inject(NOTIFIER_TOOL_REPOSITORY)
    private readonly notifierTools: NotifierToolRepositoryPort,
    private readonly preferences: PreferenceService,
    private readonly clock: ClockService,
  ) {}

  public async wants(event: NotificationEventName): Promise<boolean> {
    return (
      (await this.deviceWants(event)) ||
      (await this.toolsThatWant(event)).length > 0
    );
  }

  public async deviceWants(event: NotificationEventName): Promise<boolean> {
    return (await this.deviceChoices()).has(event);
  }

  public async deviceEvents(): Promise<NotificationEventName[]> {
    return (await this.deviceChoices()).events();
  }

  public async toolsThatWant(
    event: NotificationEventName,
  ): Promise<NotifierToolAggregate[]> {
    return (await this.tools()).filter((tool) => tool.wants(event));
  }

  public tools(): Promise<NotifierToolAggregate[]> {
    return this.notifierTools.findAll();
  }

  public find(name: string): Promise<NotifierToolAggregate | null> {
    return this.notifierTools.getById(name);
  }

  public async tool(name: string): Promise<NotifierToolAggregate> {
    const tool = await this.find(name);
    if (tool === null) {
      throw new NotifierToolNotFoundException(
        "no notification is sent to this tool",
        { metadata: { name } },
      );
    }
    return tool;
  }

  public choose({
    tool: name,
    event,
    isOn,
  }: ChooseNotificationEventInput): Promise<void> {
    if (name === null) {
      return this.turns.run(THIS_DEVICE, async () => {
        const choices = await this.deviceChoices();
        await this.preferences.set("deviceNotifications", {
          ...choices.with(event, isOn).changes,
        });
      });
    }
    return this.changed(name, (tool) => {
      tool.choose({ event, isOn, at: this.clock.now() });
    });
  }

  public change(name: string, settings: NotifierToolChange): Promise<void> {
    return this.changed(name, (tool) => {
      tool.change(settings, this.clock.now());
    });
  }

  public add(name: string): Promise<void> {
    return this.turns.run(name, async () => {
      if ((await this.notifierTools.getById(name)) === null) {
        await this.notifierTools.save(
          NotifierToolAggregate.add({ name, at: this.clock.now() }),
        );
      }
    });
  }

  public remove(name: string): Promise<void> {
    return this.turns.run(name, async () => {
      const tool = await this.notifierTools.getById(name);
      if (tool !== null) {
        await this.notifierTools.delete(tool);
      }
    });
  }

  private changed(
    name: string,
    change: (tool: NotifierToolAggregate) => void,
  ): Promise<void> {
    return this.turns.run(name, async () => {
      const tool = await this.tool(name);
      change(tool);
      await this.notifierTools.save(tool);
    });
  }

  private async deviceChoices(): Promise<EventChoicesVO> {
    return new EventChoicesVO({
      place: "onDevice",
      changes: await this.preferences.get("deviceNotifications"),
    });
  }
}
