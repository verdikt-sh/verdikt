import type { ProcessSnapshot } from "@repo/core/modules/process/process.service";

const PERSON_OWNERS: ReadonlySet<string> = new Set(["terminal", "open-in"]);
const TASK_FOLDER_OWNER = "worktree";

export interface ParentsInput {
  readonly pid: number;
  readonly hostPid: number;
  readonly snapshot: ProcessSnapshot;
}

export type CallerOrigin = "person" | "agent-or-script" | "unknown";

export function originOf(input: ParentsInput): CallerOrigin {
  const { pid, hostPid, snapshot } = input;
  const isKnown =
    pid > 1 && pid !== hostPid && snapshot.rows.some((row) => row.pid === pid);
  if (!isKnown) {
    return "unknown";
  }
  return belongsToAgentOrScript(input) ? "agent-or-script" : "person";
}

function belongsToAgentOrScript({
  pid,
  hostPid,
  snapshot,
}: ParentsInput): boolean {
  const parentOf = new Map(
    snapshot.rows.map((row) => [row.pid, row.ppid] as const),
  );
  const line = new Set<number>();
  let at = pid;
  while (at !== hostPid && at > 1 && !line.has(at)) {
    line.add(at);
    at = parentOf.get(at) ?? 0;
  }
  return snapshot.owned.some(({ owner, members }) => {
    if (PERSON_OWNERS.has(owner.kind)) {
      return false;
    }
    const held = members.filter((member) => line.has(member.pid));
    return owner.kind === TASK_FOLDER_OWNER
      ? held.some((member) => parentOf.get(member.pid) === hostPid)
      : held.length > 0;
  });
}
