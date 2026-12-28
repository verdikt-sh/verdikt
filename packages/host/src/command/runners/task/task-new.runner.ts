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
import { RepoHere, startRefOf } from "@repo/host/command/repo-here";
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
import { audienceAsked, audienceName } from "@repo/host/command/task-audience";
import type { CreatedTask } from "@repo/sdk";

function startedText(
  { id, title, repoName }: CreatedTask,
  { begun, audience }: { begun: BegunRun | null; audience: string | null },
): string {
  const short = shortIdOf(id);
  const next =
    begun === null
      ? `Follow it: verdikt task show ${short}`
      : `Wait for it: ${waitFor(begun.runId)}`;
  return `Started ${quoted(title)} (${short}) in ${repoName}${audience === null ? "" : `, visible to ${audience}`}${withInputs(begun)}. ${next}. Undo: verdikt task archive ${short}`;
}

function ended(
  at: RunnerPlace,
  { sessionId, runId }: StartedIds,
): Promise<CommandOutput> {
  return runId === null
    ? new SessionFollowing(at).settled({ sessionId, since: null })
    : new RunFollowing(at).settled(runId);
}

export class TaskNewRunner implements CommandRunner<"task new"> {
  public async plan({
    words: { prompt },
    options,
    at,
  }: RunnerInput<"task new">): Promise<CommandPlan> {
    const repos = new RepoHere(at);
    const repo = await repos.named(options.repo);
    const inputs = namedValues(options.input, {
      option: "input",
      help: "verdikt help task new",
    });
    const [startRef, choices, orgId] = await Promise.all([
      repos.branch(repo, options.branch),
      sessionChoices(at, options),
      audienceAsked(at, options.organization),
    ]);
    const launch = {
      repoId: repo.id,
      prompt,
      inputs: Object.keys(inputs).length === 0 ? null : inputs,
      from: options.local ? ("local" as const) : ("base" as const),
      startRef: startRefOf(repo, startRef),
      stepsAgent: choices.agent ?? null,
    };
    const {
      grants,
      secrets,
      answers: tools,
    } = await new LaunchCheck(at).start({
      options,
      command: "task new",
      input: { ...launch, ...choices, taskId: null },
      repo,
    });
    const audience = orgId === null ? null : await audienceName(at.host, orgId);
    const id = at.mint();
    const sessionId = at.mint();
    let ids: StartedIds = { taskId: id, sessionId, runId: null };
    return {
      kind: "do",
      lookAgain: () => lookAt(ids),
      started: () => ids,
      calls: [
        planned("task.create", {
          input: {
            ...launch,
            ...tools,
            id,
            orgId,
            session: { id: sessionId, ...choices },
          },
          about: {
            title: prompt,
            detail: startDetail(prompt, {
              where: `Repo: ${repo.name}`,
              inputs: inputsSaid(launch.inputs, secrets),
            }),
            grants,
          },
        }),
        startingCall(sessionId),
      ],
      after: async (answers, { waits }) => {
        const [task] = answers.flatMap((answer) =>
          isAnswerOf("task.create", answer) ? [answer.output] : [],
        );
        if (task === undefined) {
          return null;
        }
        if (waits) {
          at.say(startedText(task, { begun: null, audience }), ids);
        }
        const { flowStep } = task;
        const begun = await new RunFollowing(at).begunBy({
          flowStep,
          sessionId: ids.sessionId,
        });
        const runId = begun?.runId ?? null;
        ids = { ...ids, runId };
        return withIds(
          waits
            ? await ended(at, ids)
            : { data: task, text: startedText(task, { begun, audience }) },
          ids,
        );
      },
    };
  }
}
