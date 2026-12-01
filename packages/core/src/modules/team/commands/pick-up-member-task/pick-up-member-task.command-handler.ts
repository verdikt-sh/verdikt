import { Injectable } from "@nestjs/common";
import { CommandHandler, type ICommandHandler } from "@nestjs/cqrs";
import { RepoService } from "@repo/core/modules/repo/repo.service";
import { ServerService } from "@repo/core/modules/server/server.service";
import {
  type TaskResponseDto,
  TaskService,
} from "@repo/core/modules/task/task.service";
import { PickUpMemberTaskCommand } from "@repo/core/modules/team/commands/pick-up-member-task/pick-up-member-task.command";
import type { MemberTaskFacts } from "@repo/core/modules/team/domain/board/board.types";
import {
  MemberTaskGoneException,
  PickUpRepoUnknownException,
} from "@repo/core/modules/team/domain/picked-up/pick-up.exceptions";
import { BoardService } from "@repo/core/modules/team/services/board/board.service";
import { LockedCopiesContentService } from "@repo/core/modules/team/services/locked-copies/locked-copies-content.service";
import { LockedCopiesFilesService } from "@repo/core/modules/team/services/locked-copies/locked-copies-files.service";

@CommandHandler(PickUpMemberTaskCommand)
@Injectable()
export class PickUpMemberTaskCommandHandler implements ICommandHandler<PickUpMemberTaskCommand> {
  public constructor(
    private readonly board: BoardService,
    private readonly server: ServerService,
    private readonly repos: RepoService,
    private readonly content: LockedCopiesContentService,
    private readonly tasks: TaskService,
    private readonly files: LockedCopiesFilesService,
  ) {}

  public async execute({
    props,
  }: PickUpMemberTaskCommand): Promise<TaskResponseDto> {
    const { taskId } = props;
    const [detail, membership] = await Promise.all([
      this.board.task(taskId),
      this.server.membership(),
    ]);
    if (detail?.task.archivedAt !== null || membership === null) {
      throw new MemberTaskGoneException(
        "The member task is archived or no longer on this device",
      );
    }
    const repoId = props.repoId ?? (await this.repoOf(detail.task));
    return this.tasks.pickUp({
      taskId,
      repoId,
      orgId: membership.organisationId,
      memberId: detail.member.id,
      memberName: detail.member.name,
      title: detail.task.title,
      taskFolder: this.files.taskFolderOf(
        detail.documents.map(({ path }) => path),
      ),
      memberTaskState: detail.task.state,
      lockedCopies: () => this.content.of(taskId),
    });
  }

  private async repoOf({
    repoRemote,
    repoName,
  }: MemberTaskFacts): Promise<string> {
    const repo = await this.repos.matching({
      remote: repoRemote,
      name: repoName,
    });
    if (repo === null) {
      throw new PickUpRepoUnknownException(
        "No repository on this device matches the member task",
      );
    }
    return repo.id;
  }
}
