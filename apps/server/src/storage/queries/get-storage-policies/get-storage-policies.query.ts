import { Query } from "@nestjs/cqrs";

import type { GetStoragePoliciesResponseDto } from "~/storage/queries/get-storage-policies/get-storage-policies.response.dto";

export class GetStoragePoliciesQuery extends Query<GetStoragePoliciesResponseDto> {}
