import { Query } from "@nestjs/cqrs";
import type { ReadTrackerResponseDto } from "@repo/core/modules/problem-report/queries/read-tracker/read-tracker.response.dto";

export class ReadTrackerQuery extends Query<ReadTrackerResponseDto> {}
