import { Query } from "@nestjs/cqrs";
import type { GetToolResponseDto } from "@repo/core/modules/tool/queries/get-tool/get-tool.response.dto";

export interface GetToolProps {
  repoId: string | null;
  name: string;
  conversationId: string | null;
}

export class GetToolQuery extends Query<GetToolResponseDto | null> {
  public constructor(public readonly props: GetToolProps) {
    super();
  }
}
