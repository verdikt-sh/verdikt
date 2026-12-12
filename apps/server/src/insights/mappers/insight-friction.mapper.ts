import type { ReadFriction } from "~/frictions/frictions.service";
import type { InsightFriction } from "~/insights/queries/list-insight-frictions/list-insight-frictions.response.dto";
import type { SharedTask } from "~/sync/sync.service";

export interface KnownNames {
  tasks: readonly SharedTask[];
  members: readonly { id: string; name: string }[];
}

export function toInsightFrictions(
  frictions: readonly ReadFriction[],
  { tasks, members }: KnownNames,
): InsightFriction[] {
  const titles = new Map(tasks.map((task) => [task.id, task.title]));
  const names = new Map(members.map((member) => [member.id, member.name]));
  return frictions.map((friction) => ({
    id: friction.id,
    sentence: friction.sentence,
    taskTitle: titles.get(friction.taskId) ?? null,
    repo: friction.repoName,
    memberId: friction.memberId,
    memberName: names.get(friction.memberId) ?? null,
    at: friction.reportedAt,
  }));
}
