import { Command } from "@nestjs/cqrs";
import type {
  SecretInput,
  SecretSetResult,
  SecretSpace,
} from "@repo/core/modules/flow-secret/flow-secret.service";

export type SetSecretProps = Omit<SecretInput, "space"> & {
  from: SecretSpace;
};

export class SetSecretCommand extends Command<SecretSetResult> {
  public constructor(public readonly props: SetSecretProps) {
    super();
  }
}
