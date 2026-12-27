import { Inject, Injectable } from "@nestjs/common";
import { readList } from "@repo/core/libs/async/read-list";
import {
  COST_DB,
  type CostDb,
} from "@repo/core/modules/cost/database/cost.tables";
import type { CostLine } from "@repo/core/modules/cost/domain/cost-line/cost-line.types";
import type {
  CostNames,
  CostTask,
} from "@repo/core/modules/cost/domain/cost-report/cost-report.types";
import type { CostReader } from "@repo/core/modules/cost/services/cost-reader/cost-reader.service";
import { FlowService } from "@repo/core/modules/flow/flow.service";
import { ServerService } from "@repo/core/modules/server/server.service";
import { SessionService } from "@repo/core/modules/session/session.service";
import { TaskService } from "@repo/core/modules/task/task.service";
import { TeamService } from "@repo/core/modules/team/team.service";

const UNKNOWN_TASK = "Unknown task";

function sessionIdsOf(lines: readonly CostLine[]): string[] {
  return [...new Set(lines.map(({ sessionId }) => sessionId))];
}

@Injectable()
export class CostNamesService {
  public constructor(
    @Inject(COST_DB) private readonly db: CostDb,
    private readonly tasks: TaskService,
    private readonly team: TeamService,
    private readonly sessions: SessionService,
    private readonly flows: FlowService,
    private readonly server: ServerService,
  ) {}

  public async of(
    lines: readonly CostLine[],
    { attached, spaces, everyone }: CostReader,
  ): Promise<Omit<CostNames, "labels">> {
    const [tasks, sessions, connections, members] = await Promise.all([
      this.tasksOf(lines),
      this.sessionsOf(lines),
      this.server.connections(),
      Promise.all([...everyone].map((orgId) => this.server.memberNames(orgId))),
    ]);
    return {
      attached,
      tasks,
      sessions,
      members: new Map(members.flatMap((names) => [...names])),
      organisations: new Map(
        connections
          .filter(({ orgId }) => spaces.has(orgId))
          .map(({ orgId, session }) => [orgId, session.organisation]),
      ),
    };
  }

  private async sessionsOf(
    lines: readonly CostLine[],
  ): Promise<Map<string, string>> {
    const received = await readList(
      sessionIdsOf(lines.filter((line) => line.received)),
      (asked) =>
        this.db
          .selectFrom("cost_session")
          .select(["session_id", "title"])
          .where("session_id", "in", asked)
          .execute(),
    );
    const own = await this.sessions.titlesOf(
      sessionIdsOf(lines.filter((line) => !line.received)),
    );
    return new Map(
      [
        ...received.map(
          ({ session_id, title }) => [session_id, title] as const,
        ),
        ...own,
      ].flatMap(([id, title]) =>
        title === null || title === "" ? [] : [[id, title]],
      ),
    );
  }

  private async tasksOf(
    lines: readonly CostLine[],
  ): Promise<Map<string, CostTask>> {
    const taskIds = [...new Set(lines.map(({ taskId }) => taskId))];
    const [named, here, theirs, edits] = await Promise.all([
      this.team.taskNamesOf(taskIds),
      this.tasks.factsOf(taskIds),
      this.team.factsOf(taskIds),
      this.flows.conversations(),
    ]);
    const tasks = new Map<string, CostTask>();
    for (const { taskId, orgId, received } of lines) {
      const name = named.get(taskId) ?? null;
      if (name !== null || received) {
        tasks.set(taskId, {
          title: name?.title ?? UNKNOWN_TASK,
          repoName: name?.repoName ?? null,
          orgId,
          opens: null,
          isFlowEdit: false,
        });
      }
    }
    for (const [id, { title, repoName, orgId }] of theirs) {
      const opens = "board";
      tasks.set(id, { title, repoName, orgId, opens, isFlowEdit: false });
    }
    for (const [id, { title, repoName, orgId, listed }] of here) {
      const opens = listed ? "own" : "archived";
      tasks.set(id, { title, repoName, orgId, opens, isFlowEdit: false });
    }
    const conversations = [
      ...edits.flows.map(({ taskId, flowName }) => ({
        taskId,
        title: flowName,
      })),
      ...edits.tools.map(({ taskId, toolName }) => ({
        taskId,
        title: toolName,
      })),
    ];
    for (const { taskId, title } of conversations) {
      tasks.set(taskId, {
        title,
        repoName: null,
        orgId: "",
        opens: null,
        isFlowEdit: true,
      });
    }
    return tasks;
  }
}
