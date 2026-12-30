import { Command } from "@nestjs/cqrs";
import type { SecretSpace } from "@repo/core/modules/flow-secret/flow-secret.service";

export class DeleteSecretCommand extends Command<boolean> {
  public constructor(
    public readonly props: { from: SecretSpace; name: string },
  ) {
    super();
  }
}
