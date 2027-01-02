import { Query } from "@nestjs/cqrs";

import type { GetSendCoverageResponseDto } from "~/sending/queries/get-send-coverage/get-send-coverage.response.dto";

export class GetSendCoverageQuery extends Query<GetSendCoverageResponseDto> {}
