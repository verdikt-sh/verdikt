import { Injectable } from "@nestjs/common";
import { CommandHandler, type ICommandHandler } from "@nestjs/cqrs";
import { SetSecretCommand } from "@repo/core/modules/flow-secret/commands/set-secret/set-secret.command";
import {
  FlowSecretService,
  type SecretSetResult,
} from "@repo/core/modules/flow-secret/flow-secret.service";

@CommandHandler(SetSecretCommand)
@Injectable()
export class SetSecretCommandHandler implements ICommandHandler<SetSecretCommand> {
  public constructor(private readonly secrets: FlowSecretService) {}

  public execute(command: SetSecretCommand): Promise<SecretSetResult> {
    return this.secrets.set(command.props);
  }
}
