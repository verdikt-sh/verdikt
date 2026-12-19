import { Command } from "@nestjs/cqrs";

export class KeepSecretsInFileCommand extends Command<boolean> {}
