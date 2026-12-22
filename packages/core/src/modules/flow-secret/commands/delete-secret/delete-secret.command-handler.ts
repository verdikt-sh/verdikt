import { Injectable } from "@nestjs/common";
import { CommandHandler, type ICommandHandler } from "@nestjs/cqrs";
import { DeleteSecretCommand } from "@repo/core/modules/flow-secret/commands/delete-secret/delete-secret.command";
import { FlowSecretService } from "@repo/core/modules/flow-secret/flow-secret.service";

@CommandHandler(DeleteSecretCommand)
@Injectable()
export class DeleteSecretCommandHandler implements ICommandHandler<DeleteSecretCommand> {
  public constructor(private readonly secrets: FlowSecretService) {}

  public execute(command: DeleteSecretCommand): Promise<boolean> {
    return this.secrets.forget(command.props.name);
  }
}
