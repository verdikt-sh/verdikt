import { Query } from "@nestjs/cqrs";

import type { GetSendRulesResponseDto } from "~/sending/queries/get-send-rules/get-send-rules.response.dto";

export class GetSendRulesQuery extends Query<GetSendRulesResponseDto> {}
