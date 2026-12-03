import { Command } from "@nestjs/cqrs";

export interface DeleteDocumentProps {
  taskId: string;
  path: string;
}

export class DeleteDocumentCommand extends Command<void> {
  public constructor(public readonly props: DeleteDocumentProps) {
    super();
  }
}
