import { Command } from "@nestjs/cqrs";

export interface DeleteConversationCopiesProps {
  memberId: string;
  taskId: string;
}

export class DeleteConversationCopiesCommand extends Command<void> {
  public constructor(public readonly props: DeleteConversationCopiesProps) {
    super();
  }
}
