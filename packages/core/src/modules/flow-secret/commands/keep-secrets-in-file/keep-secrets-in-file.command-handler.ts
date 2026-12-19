import { Injectable } from "@nestjs/common";
import { CommandHandler, type ICommandHandler } from "@nestjs/cqrs";
import { KeepSecretsInFileCommand } from "@repo/core/modules/flow-secret/commands/keep-secrets-in-file/keep-secrets-in-file.command";
import { FlowSecretService } from "@repo/core/modules/flow-secret/flow-secret.service";

@CommandHandler(KeepSecretsInFileCommand)
@Injectable()
export class KeepSecretsInFileCommandHandler implements ICommandHandler<KeepSecretsInFileCommand> {
  public constructor(private readonly secrets: FlowSecretService) {}

  public execute(): Promise<boolean> {
    return this.secrets.keepInFile();
  }
}
