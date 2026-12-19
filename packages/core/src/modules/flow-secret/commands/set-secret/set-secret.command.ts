import { Command } from "@nestjs/cqrs";
import type {
  SecretInput,
  SecretSetResult,
} from "@repo/core/modules/flow-secret/flow-secret.service";

export class SetSecretCommand extends Command<SecretSetResult> {
  public constructor(public readonly props: SecretInput) {
    super();
  }
}
