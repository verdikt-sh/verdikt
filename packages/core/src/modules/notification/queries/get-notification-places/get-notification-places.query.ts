import { Query } from "@nestjs/cqrs";
import type { GetNotificationPlacesResponseDto } from "@repo/core/modules/notification/queries/get-notification-places/get-notification-places.response.dto";

export class GetNotificationPlacesQuery extends Query<GetNotificationPlacesResponseDto> {}
