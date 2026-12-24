import { Injectable } from "@nestjs/common";
import { type IQueryHandler, QueryHandler } from "@nestjs/cqrs";
import { ListUncommittedQuery } from "@repo/core/modules/archive/queries/list-uncommitted/list-uncommitted.query";
import type { ListUncommittedResponseDto } from "@repo/core/modules/archive/queries/list-uncommitted/list-uncommitted.response.dto";
import { ScriptService } from "@repo/core/modules/script/script.service";
import { WorktreeService } from "@repo/core/modules/worktree/worktree.service";

@QueryHandler(ListUncommittedQuery)
@Injectable()
export class ListUncommittedQueryHandler implements IQueryHandler<ListUncommittedQuery> {
  public constructor(
    private readonly worktrees: WorktreeService,
    private readonly scripts: ScriptService,
  ) {}

  public async execute({
    props,
  }: ListUncommittedQuery): Promise<ListUncommittedResponseDto> {
    const [uncommitted, teardown] = await Promise.all([
      this.worktrees.uncommittedOf(props.taskId),
      this.scripts.isThere({ taskId: props.taskId, script: "teardown" }),
    ]);
    if (uncommitted === null) {
      return { uncommitted: { kind: "none" }, teardown };
    }
    if (uncommitted.kind === "listed") {
      return { uncommitted, teardown };
    }
    return { uncommitted: { kind: "unknown" }, teardown };
  }
}
