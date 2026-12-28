import {
  type CommandOutput,
  type CommandPlan,
  type CommandRunner,
  isAnswerOf,
  planned,
  type RunnerInput,
  type RunnerPlace,
} from "@repo/host/command/command-plan";
import { quoted } from "@repo/host/command/command-text";
import { inputsSaid } from "@repo/host/command/flow-inputs";
import { LaunchCheck } from "@repo/host/command/launch-check";
import { namedValues } from "@repo/host/command/named-values";
import { shortIdOf } from "@repo/host/command/object-names";
import { RepoHere } from "@repo/host/command/repo-here";
import { type BegunRun, RunFollowing } from "@repo/host/command/run-following";
import { sessionChoices } from "@repo/host/command/session-choices";
import { SessionFollowing } from "@repo/host/command/session-following";
import { startDetail, startingCall } from "@repo/host/command/session-starting";
import {
  lookAt,
  type StartedIds,
  waitFor,
  withInputs,
  withIds,
} from "@repo/host/command/started-work";
import type { SessionCreated } from "@repo/sdk";

function startedText(
  { session }: SessionCreated,
  {
    prompt,
    task,
    begun,
  }: {
    prompt: string;
    task: { id: string; title: string };
    begun: BegunRun | null;
  },
): string {
  const where = `in ${quoted(task.title)} (${shortIdOf(task.id)})${withInputs(begun)}`;
  if (session === null) {
    return `Started ${quoted(prompt)} ${where}. Follow it: ${begun === null ? `verdikt task show ${shortIdOf(task.id)}` : waitFor(begun.runId)}`;
  }
  const short = shortIdOf(session.id);
  return `Started ${quoted(session.title)} (${short}) ${where}. ${begun === null ? `Read it: verdikt session screen ${short}` : `Wait for it: ${waitFor(begun.runId)}`}. Undo: verdikt session archive ${short}`;
}

function ended(
  at: RunnerPlace,
  { sessionId, runId }: StartedIds,
): Promise<CommandOutput> {
  return runId === null
    ? new SessionFollowing(at).settled({ sessionId, since: null })
    : new RunFollowing(at).settled(runId);
}

export class SessionNewRunner implements CommandRunner<"session new"> {
  public async plan({
    words: { prompt },
    options,
    shared,
    at,
  }: RunnerInput<"session new">): Promise<CommandPlan> {
    const task =
      shared.task === null
        ? await at.names.own("task")
        : await at.names.find("task", shared.task);
    const choices = await sessionChoices(at, options);
    const stepsAgent = choices.agent ?? null;
    const from = options.local ? ("local" as const) : ("base" as const);
    const given = namedValues(options.input, {
      option: "input",
      help: "verdikt help session new",
    });
    const inputs = Object.keys(given).length === 0 ? null : given;
    const repo = await new RepoHere(at).ofTask(task.id);
    const {
      grants,
      secrets,
      answers: tools,
    } = await new LaunchCheck(at).start({
      options,
      command: "session new",
      input: {
        repoId: repo?.id ?? null,
        taskId: task.id,
        startRef: null,
        prompt,
        inputs,
        from,
        stepsAgent,
        ...choices,
      },
      repo,
    });
    const id = at.mint();
    let ids: StartedIds = { taskId: task.id, sessionId: id, runId: null };
    return {
      kind: "do",
      lookAgain: () => lookAt(ids),
      started: () => ids,
      calls: [
        planned("session.create", {
          input: {
            id,
            taskId: task.id,
            prompt,
            inputs,
            from,
            stepsAgent,
            ...choices,
            ...tools,
          },
          about: {
            title: prompt,
            detail: startDetail(prompt, {
              where: `Task: ${task.title}`,
              inputs: inputsSaid(inputs, secrets),
            }),
            grants,
          },
        }),
        startingCall(id),
      ],
      after: async (answers, { waits }) => {
        const [created] = answers.flatMap((answer) =>
          isAnswerOf("session.create", answer) ? [answer.output] : [],
        );
        if (created === undefined) {
          return null;
        }
        if (waits) {
          at.say(startedText(created, { prompt, task, begun: null }), ids);
        }
        const { flowStep } = created;
        const begun = await new RunFollowing(at).begunBy({
          flowStep,
          sessionId: ids.sessionId,
        });
        const runId = begun?.runId ?? null;
        ids = { ...ids, runId };
        return withIds(
          waits
            ? await ended(at, ids)
            : {
                data: created,
                text: startedText(created, { prompt, task, begun }),
              },
          ids,
        );
      },
    };
  }
}
