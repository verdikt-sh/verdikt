import { HasMemberCommentsQuery } from "@repo/core/modules/comment/queries/has-member-comments/has-member-comments.query";
import type { HasMemberCommentsResponseDto } from "@repo/core/modules/comment/queries/has-member-comments/has-member-comments.response.dto";
import { MoveTaskToOrganisationCommand } from "@repo/core/modules/sync/commands/move-task-to-organisation/move-task-to-organisation.command";
import { MoveTaskToPersonalCommand } from "@repo/core/modules/sync/commands/move-task-to-personal/move-task-to-personal.command";
import type {
  MoveTaskToOrganisationInput,
  MoveTaskToPersonalInput,
  MoveToPersonalFacts,
} from "@repo/sdk";

export function toMoveTaskToOrganisationCommand(
  input: MoveTaskToOrganisationInput,
): MoveTaskToOrganisationCommand {
  return new MoveTaskToOrganisationCommand({
    taskId: input.taskId,
    orgId: input.orgId,
  });
}

export function toMoveTaskToPersonalCommand(
  input: MoveTaskToPersonalInput,
): MoveTaskToPersonalCommand {
  return new MoveTaskToPersonalCommand({
    taskId: input.taskId,
    leavesBehind: input.leavesBehind ?? false,
  });
}

export function toHasMemberCommentsQuery(
  input: MoveTaskToPersonalInput,
): HasMemberCommentsQuery {
  return new HasMemberCommentsQuery({ taskId: input.taskId });
}

export function toMoveToPersonalFacts(
  found: HasMemberCommentsResponseDto,
): MoveToPersonalFacts {
  return { membersCommented: found.memberComments };
}
