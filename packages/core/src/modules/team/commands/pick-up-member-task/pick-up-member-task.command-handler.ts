import { Injectable } from "@nestjs/common";
import { CommandHandler, type ICommandHandler } from "@nestjs/cqrs";
import { RepoService } from "@repo/core/modules/repo/repo.service";
import { ServerService } from "@repo/core/modules/server/server.service";
import {
  type TaskResponseDto,
  TaskService,
} from "@repo/core/modules/task/task.service";
import { PickUpMemberTaskCommand } from "@repo/core/modules/team/commands/pick-up-member-task/pick-up-member-task.command";
import type {
  MemberTaskDetail,
  MemberTaskFacts,
} from "@repo/core/modules/team/domain/board/board.types";
import {
  MemberTaskGoneException,
  PickUpRepoUnknownException,
} from "@repo/core/modules/team/domain/picked-up/pick-up.exceptions";
import { BoardService } from "@repo/core/modules/team/services/board/board.service";
import { LockedCopiesContentService } from "@repo/core/modules/team/services/locked-copies/locked-copies-content.service";
import { LockedCopiesFilesService } from "@repo/core/modules/team/services/locked-copies/locked-copies-files.service";
import { LockedCopiesService } from "@repo/core/modules/team/services/locked-copies/locked-copies.service";
import { PickedUpStateService } from "@repo/core/modules/team/services/picked-up-state/picked-up-state.service";

@CommandHandler(PickUpMemberTaskCommand)
@Injectable()
export class PickUpMemberTaskCommandHandler implements ICommandHandler<PickUpMemberTaskCommand> {
  public constructor(
    private readonly board: BoardService,
    private readonly repos: RepoService,
    private readonly content: LockedCopiesContentService,
    private readonly tasks: TaskService,
    private readonly files: LockedCopiesFilesService,
    private readonly copies: LockedCopiesService,
    private readonly states: PickedUpStateService,
    private readonly server: ServerService,
  ) {}

  public async execute({
    props,
  }: PickUpMemberTaskCommand): Promise<TaskResponseDto> {
    const { taskId } = props;
    const [detail, membership] = await Promise.all([
      this.board.task(taskId),
      this.board.membership(),
    ]);
    if (detail?.task.archivedAt !== null || membership === null) {
      throw new MemberTaskGoneException(
        "The member task is archived or no longer on this device",
      );
    }
    const repoId = props.repoId ?? (await this.repoOf(detail.task));
    const copies = { complete: false };
    const pickedUp = await this.tasks.pickUp({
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
      lockedCopies: async () => {
        const read = await this.content.of(taskId);
        copies.complete = read?.kept.length === 0;
        return read;
      },
    });
    await this.refuseWhenLeft(membership.organisationId);
    await this.states.follow([taskId]);
    if (!copies.complete) {
      void this.copies.complete(taskId);
    } else if (await this.hasChanged(detail)) {
      void this.copies.rewrite([taskId]);
    }
    return pickedUp;
  }

  private async refuseWhenLeft(orgId: string): Promise<void> {
    if ((await this.server.membership(orgId)) === null) {
      await this.tasks.forgetPickedUp(orgId);
      throw new MemberTaskGoneException(
        "The organisation of the member task was left while it was picked up",
      );
    }
  }

  private async hasChanged(before: MemberTaskDetail): Promise<boolean> {
    const now = await this.board.task(before.task.taskId).catch(() => null);
    return (
      now !== null &&
      (now.task.title !== before.task.title ||
        this.content.signatureOf(now) !== this.content.signatureOf(before))
    );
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
