import { Query } from "@nestjs/cqrs";
import type { OnlyThereAsk } from "@repo/core/modules/device-storage/domain/device-storage/device-storage.types";
import type { ListOnlyThereResponseDto } from "@repo/core/modules/device-storage/queries/list-only-there/list-only-there.response.dto";

export class ListOnlyThereQuery extends Query<ListOnlyThereResponseDto> {
  public readonly orgId: string | null;
  public readonly taskId: string | null;

  public constructor({ orgId, taskId }: OnlyThereAsk) {
    super();
    this.orgId = orgId;
    this.taskId = taskId;
  }
}
