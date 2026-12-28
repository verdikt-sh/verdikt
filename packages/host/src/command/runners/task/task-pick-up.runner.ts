import {
  type CommandPlan,
  type CommandRunner,
  isAnswerOf,
  planned,
  type RunnerInput,
} from "@repo/host/command/command-plan";
import { CommandRefusal, mistyped } from "@repo/host/command/command-refusal";
import { quoted } from "@repo/host/command/command-text";
import { liveTasks } from "@repo/host/command/live-tasks";
import { objectNamed, shortIdOf } from "@repo/host/command/object-names";
import { RepoHere } from "@repo/host/command/repo-here";

export class TaskPickUpRunner implements CommandRunner<"task pick-up"> {
  public async plan({
    words,
    options,
    at,
  }: RunnerInput<"task pick-up">): Promise<CommandPlan> {
    const { host } = at;
    const { members, cards } = await host.team.board();
    const mine = new Set(members.flatMap(({ id, you }) => (you ? [id] : [])));
    const { id, title } = objectNamed(words.task, {
      kind: "task of a member",
      list: "verdikt task board",
      objects: cards
        .filter(({ memberId }) => !mine.has(memberId))
        .map(({ taskId, title: name }) => ({ id: taskId, title: name })),
    });
    if ((await liveTasks(host)).some((task) => task.id === id)) {
      throw new CommandRefusal({
        code: "COMMAND.ALREADY_PICKED_UP",
        message: `You already picked up ${quoted(title)}.`,
        help: `verdikt session new <prompt> --task ${shortIdOf(id)}`,
      });
    }
    const repo =
      options.repo === null
        ? (await host.team.pickUpRepo({ taskId: id })).repo
        : await new RepoHere(at).named(options.repo);
    if (repo === null) {
      throw mistyped(
        `Say which of your repos ${quoted(title)} goes in, with --repo.`,
        "verdikt repo list",
      );
    }
    return {
      kind: "do",
      calls: [
        planned("team.pickUp", {
          input: { taskId: id, repoId: repo.id },
          about: { title, id, detail: `Repo: ${repo.name}` },
        }),
      ],
      after: (answers) => {
        const [task] = answers.flatMap((answer) =>
          isAnswerOf("team.pickUp", answer) ? [answer.output] : [],
        );
        const short = shortIdOf(id);
        return Promise.resolve(
          task === undefined
            ? null
            : {
                data: task,
                text: `Picked up ${quoted(title)} (${short}) in ${repo.name}. Go on with: verdikt session new <prompt> --task ${short}. Undo: verdikt task put-down ${short}`,
              },
        );
      },
    };
  }
}
