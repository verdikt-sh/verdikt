import { Query } from "@nestjs/cqrs";

import type { GetServerUpdateResponseDto } from "~/server-update/queries/get-server-update/get-server-update.response.dto";

export class GetServerUpdateQuery extends Query<GetServerUpdateResponseDto> {}
