import { Query } from "@nestjs/cqrs";
import type { GetToolGuideResponseDto } from "@repo/core/modules/tool/queries/get-tool-guide/get-tool-guide.response.dto";

export class GetToolGuideQuery extends Query<GetToolGuideResponseDto> {}
