import { Inject, Injectable } from "@nestjs/common";
import type { WatchFilledOptions } from "@repo/core/libs/async/watched-set";
import {
  NOTIFIER_PORT,
  type NotificationPermission,
  type NotifierPort,
} from "@repo/core/modules/notification/adapters/notifier/notifier.port";
import type { AddNotifierToolProps } from "@repo/core/modules/notification/commands/add-notifier-tool/add-notifier-tool.command";
import type { AddNotifierToolResponseDto } from "@repo/core/modules/notification/commands/add-notifier-tool/add-notifier-tool.response.dto";
import type { ChangeNotifierToolProps } from "@repo/core/modules/notification/commands/change-notifier-tool/change-notifier-tool.command";
import type { AutomationNotificationTarget } from "@repo/core/modules/notification/domain/notification/notification.types";
import type { GetNotificationPlacesResponseDto } from "@repo/core/modules/notification/queries/get-notification-places/get-notification-places.response.dto";
import type { SentNotificationResponseDto } from "@repo/core/modules/notification/queries/list-sent-notifications/list-sent-notifications.response.dto";
import {
  type AutomationMissed,
  type AutomationProblem,
  type AutomationTriggerProblem,
  AutomationNotificationService,
} from "@repo/core/modules/notification/services/automation-notification/automation-notification.service";
import {
  type ChooseNotificationEventInput,
  NotificationPlaceService,
} from "@repo/core/modules/notification/services/notification-place/notification-place.service";
import { NotifierToolPageService } from "@repo/core/modules/notification/services/notifier-tool-page/notifier-tool-page.service";
import { NotifierToolSendService } from "@repo/core/modules/notification/services/notifier-tool-send/notifier-tool-send.service";
import {
  QuietTaskService,
  type EndedRun,
  type QuietTaskSource,
} from "@repo/core/modules/notification/services/quiet-task/quiet-task.service";

export type { AutomationProblem, EndedRun, QuietTaskSource };
export type {
  Notification,
  NotificationPermission,
  NotificationTarget,
  NotifierDelegates,
} from "@repo/core/modules/notification/adapters/notifier/notifier.port";
export type {
  Presence,
  PresenceDelegate,
} from "@repo/core/modules/notification/adapters/presence/presence.port";

@Injectable()
export class NotificationService {
  public constructor(
    @Inject(NOTIFIER_PORT) private readonly notifier: NotifierPort,
    private readonly automations: AutomationNotificationService,
    private readonly quietTasks: QuietTaskService,
    private readonly wanted: NotificationPlaceService,
    private readonly pages: NotifierToolPageService,
    private readonly sends: NotifierToolSendService,
  ) {}

  public answerQuietTasksWith(source: QuietTaskSource): void {
    this.quietTasks.answerWith(source);
  }

  public tellAutomationProblem(problem: AutomationProblem): Promise<void> {
    return this.automations.tell(problem);
  }

  public tellAutomationTrigger(
    problem: AutomationTriggerProblem,
  ): Promise<void> {
    return this.automations.tellTrigger(problem);
  }

  public automationTriggerSettled(automationId: string): Promise<void> {
    return this.automations.triggerSettled(automationId);
  }

  public tellAutomationMissed(missed: AutomationMissed): Promise<void> {
    return this.automations.tellMissed(missed);
  }

  public automationProblemSettled(
    target: AutomationNotificationTarget,
  ): Promise<void> {
    return this.automations.settled(target);
  }

  public automationRemoved(automationId: string): Promise<void> {
    return this.automations.removed(automationId);
  }

  public places(): Promise<GetNotificationPlacesResponseDto> {
    return this.pages.all();
  }

  public sentTo(tool: string): Promise<SentNotificationResponseDto[]> {
    return this.pages.sent(tool);
  }

  public choose(input: ChooseNotificationEventInput): Promise<void> {
    return this.wanted.choose(input);
  }

  public addTool({
    name,
    fingerprint,
  }: AddNotifierToolProps): Promise<AddNotifierToolResponseDto> {
    return this.pages.add(name, fingerprint);
  }

  public async changeTool({
    name,
    settings,
  }: ChangeNotifierToolProps): Promise<void> {
    await this.wanted.change(name, settings);
    await this.sends.settingsChanged(name);
  }

  public removeTool(name: string): Promise<void> {
    return this.pages.remove(name);
  }

  public testTool(name: string): Promise<void> {
    return this.pages.test(name);
  }

  public watchAwaitingAnswer(
    options: WatchFilledOptions,
  ): AsyncGenerator<boolean> {
    return this.sends.watchAwaitingAnswer(options);
  }

  public watchHeld(options: WatchFilledOptions): AsyncGenerator<boolean> {
    return this.sends.watchHeld(options);
  }

  public test(): Promise<NotificationPermission> {
    return this.notifier.test();
  }

  public openSystemSettings(): Promise<void> {
    return this.notifier.openSystemSettings();
  }

  public permission(): NotificationPermission {
    return this.notifier.permission();
  }
}
