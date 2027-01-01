import { Injectable } from "@nestjs/common";
import type {
  LoadContainer,
  LoadGroupKey,
} from "@repo/core/modules/load/domain/load.types";

export interface LoadProcessRow {
  pid: number;
  ppid: number;
  startedAtSeconds: number;
}

export type LoadOwnerKind =
  | "session"
  | "worktree"
  | "terminal"
  | "open-in"
  | "claude-code"
  | "agent"
  | "server"
  | "git"
  | "worktree-files"
  | "account-name"
  | "problem-report"
  | "load"
  | "flow-step"
  | "flow-suggest"
  | "flow-refresh"
  | "flow-notify"
  | "flow-step-test"
  | "tool-call"
  | "mcp-server"
  | "variant-clone"
  | "stored-files"
  | "lane-worktree"
  | "claude-account"
  | "agent-account";

export interface LoadOwnedProcesses {
  owner: { kind: LoadOwnerKind; id: string };
  members: readonly { pid: number; startedAtSeconds: number }[];
}

export interface LoadProcesses<Row extends LoadProcessRow = LoadProcessRow> {
  rows: readonly Row[];
  owned: readonly LoadOwnedProcesses[];
}

export interface LoadPortRange {
  base: number;
  size: number;
}

export interface LoadTask {
  taskId: string;
  repoId: string;
  worktreePath: string;
  branch: string | null;
  ports: LoadPortRange | null;
}

export type LoadLane = Pick<LoadTask, "taskId" | "worktreePath" | "ports">;

export interface LoadContext {
  tasks: LoadTask[];
  lanes: readonly LoadLane[];
  sessionTask: ReadonlyMap<string, string>;
  appRootPid: number;
}

export interface AttributeInput<Row extends LoadProcessRow> {
  snapshot: LoadProcesses<Row>;
  context: LoadContext;
  cwdOf: (process: Row) => string | null;
  containerOf: (process: Row) => string | null;
  containers: readonly LoadContainer[];
}

export interface ContainerGroupsInput {
  containers: readonly LoadContainer[];
  context: LoadContext;
}

type Claim =
  | { kind: "group"; group: LoadGroupKey }
  | { kind: "by-cwd" }
  | { kind: "none" };

const APP: LoadGroupKey = { subject: "app", subjectId: "", part: "all" };

type OwnerRule = "session" | "task" | "by-cwd" | "app";

const OWNER_RULE: Record<LoadOwnerKind, OwnerRule> = {
  session: "session",
  worktree: "task",
  "worktree-files": "task",
  terminal: "by-cwd",
  "open-in": "by-cwd",
  "claude-code": "app",
  agent: "app",
  server: "app",
  git: "app",
  "account-name": "app",
  "problem-report": "app",
  load: "app",
  "claude-account": "app",
  "agent-account": "app",
  "flow-step": "by-cwd",
  "flow-suggest": "app",
  "flow-refresh": "by-cwd",
  "flow-notify": "by-cwd",
  "flow-step-test": "app",
  "tool-call": "by-cwd",
  "mcp-server": "by-cwd",
  "variant-clone": "app",
  "stored-files": "app",
  "lane-worktree": "by-cwd",
};

const RULE_ORDER: Record<OwnerRule, number> = {
  session: 0,
  task: 0,
  "by-cwd": 1,
  app: 2,
};

function inside(path: string, folder: string): boolean {
  return path === folder || path.startsWith(`${folder}/`);
}

function byLongestPath({ tasks, lanes }: LoadContext): LoadLane[] {
  return [...tasks, ...lanes].toSorted(
    (left, right) => right.worktreePath.length - left.worktreePath.length,
  );
}

function pathsOf(container: LoadContainer): string[] {
  return [
    ...(container.composeWorkingDir === null
      ? []
      : [container.composeWorkingDir]),
    ...container.composeConfigFiles,
    ...container.bindSources,
  ];
}

function taskGroup(taskId: string, part: LoadGroupKey["part"]): LoadGroupKey {
  return { subject: "task", subjectId: taskId, part };
}

@Injectable()
export class LoadGroupDomainService {
  public containerGroups({
    containers,
    context,
  }: ContainerGroupsInput): Map<string, LoadGroupKey> {
    const byPath = byLongestPath(context);
    const groups = new Map<string, LoadGroupKey>();
    for (const container of containers) {
      const paths = pathsOf(container);
      const task =
        byPath.find(({ worktreePath }) =>
          paths.some((path) => inside(path, worktreePath)),
        ) ??
        byPath.find(
          ({ ports }) =>
            ports !== null &&
            container.publicPorts.some(
              (port) => port >= ports.base && port < ports.base + ports.size,
            ),
        );
      if (task !== undefined) {
        groups.set(container.id, taskGroup(task.taskId, "container"));
      }
    }
    return groups;
  }

  public attribute<Row extends LoadProcessRow>({
    snapshot,
    context,
    cwdOf,
    containerOf,
    containers,
  }: AttributeInput<Row>): Map<number, LoadGroupKey> {
    const rows = new Map(snapshot.rows.map((row) => [row.pid, row]));
    const claims = this.claims({ snapshot, rows, context });
    const byPath = byLongestPath(context);
    const running = new Set(containers.map((container) => container.id));
    const inContainer = (row: Row): boolean => {
      const id = running.size === 0 ? null : containerOf(row);
      return id !== null && running.has(id);
    };
    const taskAt = (row: Row): string | null => {
      const cwd = cwdOf(row);
      if (cwd === null) return null;
      const task = byPath.find(({ worktreePath }) => inside(cwd, worktreePath));
      return task?.taskId ?? null;
    };
    const decided = new Map<number, LoadGroupKey | null>();
    const decide = (row: Row): LoadGroupKey | null => {
      const known = decided.get(row.pid);
      if (known !== undefined) return known;
      decided.set(row.pid, null);
      const group = this.groupOf(row, {
        claims,
        rows,
        context,
        taskAt,
        inContainer,
        parentGroup: decide,
      });
      decided.set(row.pid, group);
      return group;
    };
    const groups = new Map<number, LoadGroupKey>();
    for (const row of snapshot.rows) {
      const group = decide(row);
      if (group !== null) groups.set(row.pid, group);
    }
    return groups;
  }

  private groupOf<Row extends LoadProcessRow>(
    row: Row,
    scope: {
      claims: Map<number, Claim>;
      rows: Map<number, Row>;
      context: LoadContext;
      taskAt: (row: Row) => string | null;
      inContainer: (row: Row) => boolean;
      parentGroup: (parent: Row) => LoadGroupKey | null;
    },
  ): LoadGroupKey | null {
    const claim = scope.claims.get(row.pid);
    if (claim?.kind === "group") return claim.group;
    if (claim?.kind === "none") return null;
    if (scope.inContainer(row)) return null;
    const taskId = scope.taskAt(row);
    if (taskId !== null) return taskGroup(taskId, "other");
    if (claim === undefined && row.pid === scope.context.appRootPid) return APP;
    const parent = scope.rows.get(row.ppid);
    const inherited = parent === undefined ? null : scope.parentGroup(parent);
    if (claim?.kind === "by-cwd" && inherited?.part !== "other") return null;
    return inherited;
  }

  private claims({
    snapshot,
    rows,
    context,
  }: {
    snapshot: LoadProcesses;
    rows: Map<number, LoadProcessRow>;
    context: LoadContext;
  }): Map<number, Claim> {
    const taskIds = new Set(context.tasks.map((task) => task.taskId));
    const claims = new Map<number, Claim>();
    const ordered = snapshot.owned.toSorted(
      (left, right) =>
        RULE_ORDER[OWNER_RULE[left.owner.kind]] -
        RULE_ORDER[OWNER_RULE[right.owner.kind]],
    );
    for (const { owner, members } of ordered) {
      const claim = this.claimOf(owner, { context, taskIds });
      for (const member of members) {
        const row = rows.get(member.pid);
        if (row?.startedAtSeconds !== member.startedAtSeconds) continue;
        if (!claims.has(member.pid)) claims.set(member.pid, claim);
      }
    }
    return claims;
  }

  private claimOf(
    owner: LoadOwnedProcesses["owner"],
    { context, taskIds }: { context: LoadContext; taskIds: Set<string> },
  ): Claim {
    const rule = OWNER_RULE[owner.kind];
    if (rule === "session") {
      const taskId = context.sessionTask.get(owner.id);
      return taskId === undefined
        ? { kind: "none" }
        : { kind: "group", group: taskGroup(taskId, "session") };
    }
    if (rule === "task") {
      return taskIds.has(owner.id)
        ? { kind: "group", group: taskGroup(owner.id, "script") }
        : { kind: "none" };
    }
    return rule === "by-cwd"
      ? { kind: "by-cwd" }
      : { kind: "group", group: APP };
  }
}
