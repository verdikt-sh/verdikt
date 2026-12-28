import { Query } from "@nestjs/cqrs";
import type { GetServerUpdateResponseDto } from "@repo/core/modules/server-update/queries/get-server-update/get-server-update.response.dto";

export interface GetServerUpdateProps {
  orgId: string;
}

export class GetServerUpdateQuery extends Query<GetServerUpdateResponseDto> {
  public constructor(public readonly props: GetServerUpdateProps) {
    super();
  }
}
