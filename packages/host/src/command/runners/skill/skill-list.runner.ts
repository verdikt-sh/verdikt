import { agentNamed } from "@repo/host/command/agent-names";
import {
  type CommandPlan,
  type CommandRunner,
  type RunnerInput,
  type RunnerPlace,
  show,
} from "@repo/host/command/command-plan";
import { table } from "@repo/host/command/command-text";
import type { NamedObject } from "@repo/host/command/object-names";
import { RepoHere } from "@repo/host/command/repo-here";
import type { Skill } from "@repo/sdk";

interface ListedSkill extends Skill {
  readonly isUsed: boolean;
}

export class SkillListRunner implements CommandRunner<"skill list"> {
  public async plan({
    options,
    shared,
    at,
  }: RunnerInput<"skill list">): Promise<CommandPlan> {
    const { host, names } = at;
    const repos = new RepoHere(at);
    const task =
      shared.task === null
        ? await this.ownTask(at, options.repo)
        : await names.find("task", shared.task);
    const repo =
      (options.repo === null && task !== null
        ? await repos.ofTask(task.id)
        : null) ?? (await repos.named(options.repo));
    const agent = await agentNamed(host, options.agent);
    const read = await host.skill.list({
      agent: agent.id,
      repoId: repo.id,
      startRef: repo.startBranch?.ref ?? null,
      taskId: task?.id ?? null,
    });
    const rows: ListedSkill[] = [
      ...read.skills.map((skill) => ({ ...skill, isUsed: true })),
      ...read.outranked.map((skill) => ({ ...skill, isUsed: false })),
    ];
    return show(
      read,
      table(rows, {
        none: `No skill in ${repo.name}.`,
        columns: [
          { head: "skill", cell: ({ name }) => name },
          { head: "from", cell: ({ level }) => level },
          ...(read.outranked.length === 0
            ? []
            : [
                {
                  head: "used",
                  cell: ({ isUsed }: ListedSkill) =>
                    isUsed ? "yes" : "no, another has its name",
                },
              ]),
          { head: "does", cell: ({ description }) => description },
        ],
      }),
    );
  }

  private async ownTask(
    { names, own }: RunnerPlace,
    repo: string | null,
  ): Promise<NamedObject | null> {
    return repo === null && own.taskId !== null ? names.own("task") : null;
  }
}
