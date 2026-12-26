import { Injectable } from "@nestjs/common";
import { CommandHandler, type ICommandHandler } from "@nestjs/cqrs";
import { DeleteDocumentCommand } from "@repo/core/modules/document/commands/delete-document/delete-document.command";
import {
  TaskFolderReadOnlyException,
  DocumentNotDeletableException,
} from "@repo/core/modules/document/domain/document/document.exceptions";
import { TaskFolderSignalService } from "@repo/core/modules/document/services/task-folder-signal/task-folder-signal.service";
import { TaskService } from "@repo/core/modules/task/task.service";
import { VariantService } from "@repo/core/modules/variant/variant.service";
import {
  type TaskFileDeletion,
  WorktreeService,
} from "@repo/core/modules/worktree/worktree.service";
import {
  isTaskDocument,
  isTaskFolderName,
} from "@repo/server-contract/document-path";

const NOT_DELETABLE =
  "only a document of the task folder, other than the initial prompt, or of a variant once the choice is made, can be deleted";

interface Deletable {
  inVariants: string[];
  inTaskFolder: string[];
}

@CommandHandler(DeleteDocumentCommand)
@Injectable()
export class DeleteDocumentCommandHandler implements ICommandHandler<DeleteDocumentCommand> {
  public constructor(
    private readonly worktrees: WorktreeService,
    private readonly tasks: TaskService,
    private readonly variants: VariantService,
    private readonly signals: TaskFolderSignalService,
  ) {}

  public async execute({
    props: { taskId, paths },
  }: DeleteDocumentCommand): Promise<void> {
    const deletable = await this.deletableOf(taskId, paths);
    if (deletable === null) {
      throw new DocumentNotDeletableException(NOT_DELETABLE);
    }
    const deletions: TaskFileDeletion[] = [];
    for (const name of deletable.inTaskFolder) {
      deletions.push(await this.worktrees.deleteTaskFile(taskId, name));
    }
    deletions.push(
      ...(await this.variants.deleteDocuments(taskId, deletable.inVariants)),
    );
    if (deletions.includes("deleted")) {
      await this.signals.rescan(taskId);
    }
    if (deletions.includes("refused")) {
      throw new DocumentNotDeletableException(NOT_DELETABLE);
    }
    if (deletions.includes("read-only")) {
      throw new TaskFolderReadOnlyException(
        "the task folder is read-only, so the document was not deleted",
      );
    }
  }

  private async deletableOf(
    taskId: string,
    paths: readonly string[],
  ): Promise<Deletable | null> {
    const [folder, pickedUp, deletable] = await Promise.all([
      this.worktrees.taskFolderOf(taskId),
      this.tasks.isPickedUp(taskId),
      this.variants.deletableAmong(taskId, paths),
    ]);
    if (pickedUp || folder === null) {
      return null;
    }
    const inVariants = paths.filter((path) => deletable.has(path));
    const inTaskFolder = paths.flatMap((path) => {
      const name = path.startsWith(`${folder}/`)
        ? path.slice(folder.length + 1)
        : "";
      return isTaskFolderName(name) &&
        isTaskDocument(name) &&
        (name.includes("/") || !this.worktrees.isInitialPrompt(name))
        ? [name]
        : [];
    });
    return inVariants.length + inTaskFolder.length === paths.length
      ? { inVariants, inTaskFolder }
      : null;
  }
}
