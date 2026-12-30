import { Injectable } from "@nestjs/common";
import { type IQueryHandler, QueryHandler } from "@nestjs/cqrs";
import { NotificationService } from "@repo/core/modules/notification/notification.service";
import { GetNotificationPlacesQuery } from "@repo/core/modules/notification/queries/get-notification-places/get-notification-places.query";
import type { GetNotificationPlacesResponseDto } from "@repo/core/modules/notification/queries/get-notification-places/get-notification-places.response.dto";

@QueryHandler(GetNotificationPlacesQuery)
@Injectable()
export class GetNotificationPlacesQueryHandler implements IQueryHandler<GetNotificationPlacesQuery> {
  public constructor(private readonly notifications: NotificationService) {}

  public execute(
    _query: GetNotificationPlacesQuery,
  ): Promise<GetNotificationPlacesResponseDto> {
    return this.notifications.places();
  }
}
