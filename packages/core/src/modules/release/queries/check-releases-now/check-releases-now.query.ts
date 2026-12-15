import { Query } from "@nestjs/cqrs";
import type { CheckReleasesNowResponseDto } from "@repo/core/modules/release/queries/check-releases-now/check-releases-now.response.dto";

export class CheckReleasesNowQuery extends Query<CheckReleasesNowResponseDto> {}
