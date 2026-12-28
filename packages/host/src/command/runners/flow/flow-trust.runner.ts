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
  type TrustAsked,
  trustDetail,
  trustGiven,
  trustIn,
  trustNames,
  trustReviewed,
  untrustHint,
  waitsForTrust,
} from "@repo/host/command/script-review";
import {
  AS_PREFERRED,
  sessionChoices,
} from "@repo/host/command/session-choices";
import type { PrepareFlowInput, Repo } from "@repo/sdk";

interface Trusted {
  readonly asked: TrustAsked;
  readonly input: PrepareFlowInput;
  readonly repo: Pick<Repo, "id" | "name">;
  readonly flowId: string | null;
  readonly title: string;
  readonly said: string;
  readonly none: string;
}

function kindsOf({ questions, tools, flowTrusts }: TrustAsked): string {
  if (tools.length + flowTrusts.length === 0) {
    return "the scripts";
  }
  return questions.length === 0 ? "the tools" : "the scripts and the tools";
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
    const asked = trustIn(check);
    if (check.flow === null) {
      throw brokenFlow(flow.entry, flow.said);
    }
    return this.trusting(at, {
      asked,
      input,
      repo,
      flowId: flow.id,
      title: flow.title,
      said: `${kindsOf(asked)} of ${quoted(flow.title)}`,
      none: `No script or tool of ${quoted(flow.title)} waits to be trusted.`,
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
    const asked = trustIn(await at.host.flow.prepare(input));
    const hasTools = asked.tools.length > 0;
    return this.trusting(at, {
      asked,
      input,
      repo,
      flowId: null,
      title: repo.name,
      said: hasTools
        ? `what a task of ${name} runs`
        : `the setup script of ${name}`,
      none: found
        ? `The setup script of ${name} does not wait to be trusted.`
        : `The repo ${name} has no setup script.`,
    });
  }

  private trusting(
    at: RunnerPlace,
    { asked, input, repo, flowId, title, said, none }: Trusted,
  ): CommandPlan {
    if (!waitsForTrust(asked)) {
      return show({ trusted: 0 }, none);
    }
    reviewScripts(at, trustReviewed(asked));
    return {
      kind: "do",
      calls: [
        planned("flow.trust", {
          input: { ...input, ...trustGiven(asked) },
          about: {
            judged: { repoId: repo.id, flow: flowId, asked },
            reviewed: asked,
            title,
            id: flowId === null ? null : repo.name,
            detail: trustDetail(asked),
            ...(flowId === null && asked.tools.length === 0
              ? { question: "run on this device the setup script of" }
              : {}),
          },
        }),
      ],
      after: () =>
        Promise.resolve({
          data: {
            trusted: trustNames(asked).length,
            scripts: asked.questions.map(({ script }) => script),
            tools: asked.tools.map(({ name: tool }) => tool),
            flows: asked.flowTrusts.map(({ flow }) => flow),
          },
          text: `Trusted ${said}. ${untrustHint(repo.name)}`,
        }),
    };
  }
}
