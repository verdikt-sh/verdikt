import { Query } from "@nestjs/cqrs";
import type { GetNotificationPermissionResponseDto } from "@repo/core/modules/notification/queries/get-notification-permission/get-notification-permission.response.dto";

export class GetNotificationPermissionQuery extends Query<GetNotificationPermissionResponseDto> {}
