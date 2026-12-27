import {
  type CommandPlan,
  type CommandRunner,
  planned,
  type RunnerInput,
  type RunnerPlace,
  show,
} from "@repo/host/command/command-plan";
import { mistyped } from "@repo/host/command/command-refusal";
import { quoted } from "@repo/host/command/command-text";
import {
  brokenFlow,
  FlowNames,
  type LaunchOptions,
} from "@repo/host/command/flow-names";
import { RepoHere, startRefOf } from "@repo/host/command/repo-here";
import {
  reviewScripts,
  scriptsAsked,
  scriptsDetail,
  untrustHint,
} from "@repo/host/command/script-review";
import {
  AS_PREFERRED,
  sessionChoices,
} from "@repo/host/command/session-choices";
import type { PrepareFlowInput, Repo, StartQuestion } from "@repo/sdk";

interface Trusted {
  readonly questions: readonly StartQuestion[];
  readonly input: PrepareFlowInput;
  readonly repo: Pick<Repo, "id" | "name">;
  readonly flowId: string | null;
  readonly title: string;
  readonly said: string;
  readonly none: string;
}

const NO_FLOW = "Trust the setup script";

export class FlowTrustRunner implements CommandRunner<"flow trust"> {
  public async plan({
    words,
    options,
    at,
  }: RunnerInput<"flow trust">): Promise<CommandPlan> {
    return words.flow === null
      ? this.ofRepo(options, at)
      : this.ofFlow(words.flow, { options, at });
  }

  private async ofFlow(
    word: string,
    { options, at }: { options: LaunchOptions; at: RunnerPlace },
  ): Promise<CommandPlan> {
    const { flow, repo, input } = await new FlowNames(at).launch(word, options);
    const check = await at.host.flow.prepare(input);
    if (check.flow === null) {
      throw brokenFlow(flow.entry, flow.said);
    }
    return this.trusting(at, {
      questions: check.questions,
      input,
      repo,
      flowId: flow.id,
      title: flow.title,
      said: `the scripts of ${quoted(flow.title)}`,
      none: `No script of ${quoted(flow.title)} waits to be trusted.`,
    });
  }

  private async ofRepo(
    options: LaunchOptions,
    at: RunnerPlace,
  ): Promise<CommandPlan> {
    if (options.input.length > 0 || options.local) {
      throw mistyped(
        "--input and --local are for a flow: name it.",
        "verdikt help flow trust",
      );
    }
    const repos = new RepoHere(at);
    const repo = await repos.named(options.repo);
    const startRef = startRefOf(repo, await repos.branch(repo, options.branch));
    const { found } = await at.host.flow.findLaunchScript({
      repoId: repo.id,
      startRef,
    });
    const name = quoted(repo.name);
    const input = {
      repoId: repo.id,
      prompt: NO_FLOW,
      inputs: null,
      from: "base" as const,
      ...(await sessionChoices(at, AS_PREFERRED)),
      startRef,
      taskId: null,
    };
    const { questions } = await at.host.flow.prepare(input);
    return this.trusting(at, {
      questions,
      input,
      repo,
      flowId: null,
      title: repo.name,
      said: `the setup script of ${name}`,
      none: found
        ? `The setup script of ${name} does not wait to be trusted.`
        : `The repo ${name} has no setup script.`,
    });
  }

  private trusting(
    at: RunnerPlace,
    { questions, input, repo, flowId, title, said, none }: Trusted,
  ): CommandPlan {
    if (questions.length === 0) {
      return show({ trusted: 0 }, none);
    }
    reviewScripts(at, scriptsAsked(questions));
    return {
      kind: "do",
      calls: [
        planned("flow.trust", {
          input: { ...input, questions: [...questions] },
          about: {
            judged: { repoId: repo.id, flow: flowId, questions },
            title,
            id: flowId === null ? null : repo.name,
            detail: scriptsDetail(questions),
            ...(flowId === null
              ? { question: "run on this device the setup script of" }
              : {}),
          },
        }),
      ],
      after: () =>
        Promise.resolve({
          data: {
            trusted: questions.length,
            scripts: questions.map(({ script }) => script),
          },
          text: `Trusted ${said}. ${untrustHint(repo.name)}`,
        }),
    };
  }
}
