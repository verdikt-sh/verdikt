import {
  type CommandPlan,
  type CommandRunner,
  planned,
  type RunnerInput,
} from "@repo/host/command/command-plan";
import { CommandRefusal } from "@repo/host/command/command-refusal";
import { quoted } from "@repo/host/command/command-text";
import { RepoHere } from "@repo/host/command/repo-here";
import { reviewScripts, untrustHint } from "@repo/host/command/script-review";
import { nextOf, TaskScripts } from "@repo/host/command/task-scripts";

export class ScriptTrustRunner implements CommandRunner<"script trust"> {
  public async plan({
    words,
    shared,
    at,
  }: RunnerInput<"script trust">): Promise<CommandPlan> {
    const scripts = new TaskScripts(at);
    const named = await scripts.named(words.script, shared);
    const run = await scripts.read(named);
    const { question } = run.state;
    if (question === null) {
      throw new CommandRefusal({
        code: "COMMAND.NOTHING_TO_TRUST",
        message: `This script does not wait to be trusted: it is ${run.state.status}.`,
        help: nextOf(named, run.state),
      });
    }
    reviewScripts(at, [{ name: run.file, ...question }]);
    const repo = await new RepoHere(at).ofTask(named.task.id);
    return {
      kind: "do",
      calls: [
        planned("script.trust", {
          input: {
            taskId: named.task.id,
            script: named.script,
            fingerprint: question.fingerprint,
          },
          about: {
            title: named.script,
            detail: `${run.file} of ${run.repoName}`,
          },
        }),
      ],
      ...(repo === null
        ? {}
        : {
            after: () =>
              Promise.resolve({
                data: { trusted: 1, scripts: [run.file] },
                text: `Trusted ${quoted(named.script)}. ${untrustHint(repo.name)}`,
              }),
          }),
    };
  }
}
