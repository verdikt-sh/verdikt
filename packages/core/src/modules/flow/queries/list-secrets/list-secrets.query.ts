import { Query } from "@nestjs/cqrs";
import type { EVERY_SPACE } from "@repo/core/libs/space/space-read";
import type { SecretSpace } from "@repo/core/modules/flow-secret/flow-secret.service";
import type { SecretsResponseDto } from "@repo/core/modules/flow/queries/list-secrets/list-secrets.response.dto";

export class ListSecretsQuery extends Query<SecretsResponseDto> {
  public constructor(
    public readonly props: { from: SecretSpace | typeof EVERY_SPACE },
  ) {
    super();
  }
}
