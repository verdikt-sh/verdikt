import { Query } from "@nestjs/cqrs";
import type { SecretsResponseDto } from "@repo/core/modules/flow/queries/list-secrets/list-secrets.response.dto";

export class ListSecretsQuery extends Query<SecretsResponseDto> {}
