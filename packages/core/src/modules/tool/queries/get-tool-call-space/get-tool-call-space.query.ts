import { Query } from "@nestjs/cqrs";
import type { GetToolCallSpaceResponseDto } from "@repo/core/modules/tool/queries/get-tool-call-space/get-tool-call-space.response.dto";

export interface GetToolCallSpaceProps {
  callId: string;
}

export class GetToolCallSpaceQuery extends Query<GetToolCallSpaceResponseDto> {
  public constructor(public readonly props: GetToolCallSpaceProps) {
    super();
  }
}
