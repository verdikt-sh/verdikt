import { Injectable } from "@nestjs/common";
import { type IQueryHandler, QueryHandler } from "@nestjs/cqrs";
import { NotificationService } from "@repo/core/modules/notification/notification.service";
import { GetNotificationPermissionQuery } from "@repo/core/modules/notification/queries/get-notification-permission/get-notification-permission.query";
import type { GetNotificationPermissionResponseDto } from "@repo/core/modules/notification/queries/get-notification-permission/get-notification-permission.response.dto";

@QueryHandler(GetNotificationPermissionQuery)
@Injectable()
export class GetNotificationPermissionQueryHandler implements IQueryHandler<GetNotificationPermissionQuery> {
  public constructor(private readonly notifications: NotificationService) {}

  public execute(
    _query: GetNotificationPermissionQuery,
  ): Promise<GetNotificationPermissionResponseDto> {
    return Promise.resolve({ permission: this.notifications.permission() });
  }
}
