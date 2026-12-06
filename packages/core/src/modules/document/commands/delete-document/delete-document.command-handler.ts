import { extname } from "node:path";

import { Injectable } from "@nestjs/common";
import { CommandHandler, type ICommandHandler } from "@nestjs/cqrs";
import { DeleteDocumentCommand } from "@repo/core/modules/document/commands/delete-document/delete-document.command";
import {
  TaskFolderReadOnlyException,
  DocumentNotDeletableException,
} from "@repo/core/modules/document/domain/document/document.exceptions";
import { DocumentListDomainService } from "@repo/core/modules/document/domain/services/document-list/document-list.domain-service";
import { TaskFolderSignalService } from "@repo/core/modules/document/services/task-folder-signal/task-folder-signal.service";
import { TaskService } from "@repo/core/modules/task/task.service";
import { WorktreeService } from "@repo/core/modules/worktree/worktree.service";

@CommandHandler(DeleteDocumentCommand)
@Injectable()
export class DeleteDocumentCommandHandler implements ICommandHandler<DeleteDocumentCommand> {
  public constructor(
    private readonly worktrees: WorktreeService,
    private readonly tasks: TaskService,
    private readonly documentList: DocumentListDomainService,
    private readonly signals: TaskFolderSignalService,
  ) {}

  public async execute({ props }: DeleteDocumentCommand): Promise<void> {
    const name = await this.deletableName(props.taskId, props.path);
    const deletion =
      name === null
        ? "refused"
        : await this.worktrees.deleteTaskFile(props.taskId, name);
    switch (deletion) {
      case "refused":
        throw new DocumentNotDeletableException(
          "only a document of the task folder, other than the initial prompt, can be deleted",
        );
      case "read-only":
        throw new TaskFolderReadOnlyException(
          "the task folder is read-only, so the document was not deleted",
        );
      case "deleted":
        await this.signals.rescan(props.taskId);
        return;
      case "missing":
        return;
    }
  }

  private async deletableName(
    taskId: string,
    path: string,
  ): Promise<string | null> {
    const file = this.worktrees.taskFolderFileOf(path);
    if (
      file === null ||
      !this.documentList.extensions.includes(extname(file.name).toLowerCase())
    ) {
      return null;
    }
    const [folder, pickedUp] = await Promise.all([
      this.worktrees.taskFolderOf(taskId),
      this.tasks.isPickedUp(taskId),
    ]);
    return !pickedUp && folder === path.slice(0, path.lastIndexOf("/"))
      ? file.name
      : null;
  }
}
