import { Command } from "@nestjs/cqrs";

export interface DeleteFlowProps {
  id: string;
}

export class DeleteFlowCommand extends Command<void> {
  public constructor(public readonly props: DeleteFlowProps) {
    super();
  }
}
