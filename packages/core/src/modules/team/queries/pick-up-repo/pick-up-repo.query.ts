import { Query } from "@nestjs/cqrs";
import type { PickUpRepoResponseDto } from "@repo/core/modules/team/queries/pick-up-repo/pick-up-repo.response.dto";

export interface PickUpRepoProps {
  taskId: string;
}

export class PickUpRepoQuery extends Query<PickUpRepoResponseDto> {
  public constructor(public readonly props: PickUpRepoProps) {
    super();
  }
}
