import { Query } from "@nestjs/cqrs";
import type { ListSentNotificationsResponseDto } from "@repo/core/modules/notification/queries/list-sent-notifications/list-sent-notifications.response.dto";

export class ListSentNotificationsQuery extends Query<ListSentNotificationsResponseDto> {
  public constructor(public readonly props: { tool: string }) {
    super();
  }
}
