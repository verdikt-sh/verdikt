import { Query } from "@nestjs/cqrs";
import type { GetSessionAdditionsResponseDto } from "@repo/core/modules/task/queries/get-session-additions/get-session-additions.response.dto";

export class GetSessionAdditionsQuery extends Query<GetSessionAdditionsResponseDto> {}
