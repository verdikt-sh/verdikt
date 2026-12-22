import { Command } from "@nestjs/cqrs";

export class DeleteSecretCommand extends Command<boolean> {
  public constructor(public readonly props: { name: string }) {
    super();
  }
}
