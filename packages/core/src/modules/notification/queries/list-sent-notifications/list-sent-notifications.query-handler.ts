import { Injectable } from "@nestjs/common";
import { type IQueryHandler, QueryHandler } from "@nestjs/cqrs";
import { NotificationService } from "@repo/core/modules/notification/notification.service";
import { ListSentNotificationsQuery } from "@repo/core/modules/notification/queries/list-sent-notifications/list-sent-notifications.query";
import type { ListSentNotificationsResponseDto } from "@repo/core/modules/notification/queries/list-sent-notifications/list-sent-notifications.response.dto";

@QueryHandler(ListSentNotificationsQuery)
@Injectable()
export class ListSentNotificationsQueryHandler implements IQueryHandler<ListSentNotificationsQuery> {
  public constructor(private readonly notifications: NotificationService) {}

  public async execute({
    props: { tool },
  }: ListSentNotificationsQuery): Promise<ListSentNotificationsResponseDto> {
    return { sent: await this.notifications.sentTo(tool) };
  }
}
