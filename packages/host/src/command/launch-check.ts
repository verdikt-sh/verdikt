import { agentNamed } from "@repo/host/command/agent-names";
import { failureOf } from "@repo/host/command/command-failure";
import type { RunnerPlace } from "@repo/host/command/command-plan";
import {
  CommandRefusal,
  mistyped,
  notFound,
} from "@repo/host/command/command-refusal";
import { quoted, shellWord } from "@repo/host/command/command-text";
import { nearestOf } from "@repo/host/command/command-tree";
import {
  isHidden,
  type SecretInputs,
  secretInputsIn,
} from "@repo/host/command/flow-inputs";
import {
  brokenFlow,
  FlowNames,
  neededInputs,
} from "@repo/host/command/flow-names";
import { inputsInText } from "@repo/host/command/flow-text-inputs";
import {
  refuseBlocked,
  reviewScripts,
  trustReviewed,
  untrusted,
  waitsForTrust,
} from "@repo/host/command/script-review";
import {
  answeredStart,
  type StartToolAnswers,
  type StartToolOptions,
  waysAround,
} from "@repo/host/command/start-tools";
import type {
  FlowEntry,
  PermissionMode,
  PreparedStart,
  PrepareFlowInput,
  Repo,
} from "@repo/sdk";
import type { ExceptionCode } from "@repo/sdk/exception-codes";
import { AGENT_OWN_MODEL, isModelOfAnother } from "@repo/sdk/step-model";

export interface CheckedLaunch {
  readonly command: "task new" | "session new";
  readonly input: PrepareFlowInput;
  readonly repo: Pick<Repo, "id" | "name" | "startBranch"> | null;
  readonly options: StartToolOptions;
}

export interface StartGranted {
  readonly grants: readonly PermissionMode[];
  readonly answers: StartToolAnswers;
  readonly secrets: SecretInputs;
}

type CalledFlow = Pick<
  FlowEntry,
  "id" | "name" | "token" | "problem" | "launchable" | "inputs"
>;

const FLOW_NOT_FOUND = "FLOW.NOT_FOUND" satisfies ExceptionCode;
export const NEEDS_OWN_TASK =
  "FLOW_START.NEEDS_OWN_TASK" satisfies ExceptionCode;
const FLOW_CALL = /^\/(\S+)\s*([\s\S]*)$/u;
const INPUT = /^([^\s=]+)=(.*)$/u;

function startWith(
  command: CheckedLaunch["command"],
  { token, inputs }: { token: string; inputs: readonly string[] },
): string {
  return [
    `verdikt ${command} ${shellWord(token)}`,
    ...inputs.map((input) => `--input ${shellWord(input)}`),
  ].join(" ");
}

function refuseForgottenSlash(
  { command, input: { prompt, inputs: given } }: CheckedLaunch,
  flows: readonly CalledFlow[],
): void {
  const [name = "", ...rest] = prompt.trim().split(/\s+/u);
  const flow = flows.find((one) => one.name === name);
  if (given !== null) {
    throw mistyped(
      flow === undefined
        ? "The inputs are for a flow, and the prompt starts with none. Start it with /<flow>."
        : `"${name}" is a flow only with a slash before it.`,
      flow === undefined
        ? "verdikt flow list"
        : startWith(command, {
            token: flow.token,
            inputs: Object.entries(given).map(
              ([key, value]) => `${key}=${value}`,
            ),
          }),
    );
  }
  const inputs = rest.flatMap((word) => {
    const [, input = ""] = INPUT.exec(word) ?? [];
    return flow?.inputs.some((known) => known.name === input) === true
      ? [word]
      : [];
  });
  if (flow !== undefined && rest.length > 0 && inputs.length === rest.length) {
    throw mistyped(
      `"${name}" is a flow. To start it: ${startWith(command, { token: flow.token, inputs })}`,
      `verdikt flow show ${shellWord(name)}`,
    );
  }
}

function refuseQuotedInputs(
  text: string,
  {
    command,
    token,
    flow,
  }: {
    command: CheckedLaunch["command"];
    token: string;
    flow: CalledFlow | null;
  },
): void {
  const names = (flow?.inputs ?? []).map(({ name }) => name);
  const inputs = inputsInText(text, names);
  if (inputs !== null) {
    throw mistyped(
      `The inputs are inside the quotes of the prompt, so the flow would read them as its text. Write them after it: ${startWith(command, { token, inputs })}`,
      `verdikt help ${command}`,
    );
  }
}

function neededBy(
  flow: CalledFlow | null,
  { prompt, inputs }: PrepareFlowInput,
): string | null {
  return flow === null || /\s/u.test(prompt.trim())
    ? null
    : neededInputs(flow, inputs ?? {});
}

function unknownFlow(
  token: string,
  {
    flows,
    repo,
  }: { flows: readonly CalledFlow[] } & Pick<CheckedLaunch, "repo">,
): Error {
  const near = nearestOf(
    token.slice(1),
    flows.map((flow) => flow.token.slice(1)),
  );
  return notFound(
    [
      `No flow is named "${token.slice(1)}"${repo === null ? "" : ` in ${repo.name}`}.`,
      ...(near === null ? [] : [`Did you mean "${near}"?`]),
    ].join(" "),
    "verdikt flow list",
  );
}

function trustLine(
  { repo, input: { startRef, from } }: CheckedLaunch,
  name: string | null,
): string {
  const usual = repo?.startBranch?.ref ?? null;
  return [
    "verdikt flow trust",
    ...(name === null ? [] : [shellWord(name)]),
    ...(repo === null ? [] : [`--repo ${shellWord(repo.name)}`]),
    ...(startRef === null || startRef === usual
      ? []
      : [`--branch ${shellWord(startRef)}`]),
    ...(from === "local" && name !== null ? ["--local"] : []),
  ].join(" ");
}

function namedSecret(
  input: PrepareFlowInput,
  flow: CalledFlow | null,
): PrepareFlowInput {
  const [, name = "", text = ""] = FLOW_CALL.exec(input.prompt.trim()) ?? [];
  const first = flow?.inputs[0] ?? null;
  return text !== "" && first?.secret === true
    ? { ...input, prompt: `/${name}`, inputs: { [first.name]: text } }
    : input;
}

export function ownTaskLine({
  repo,
  input: { prompt, inputs, from, stepsAgent = null },
  secrets,
}: {
  repo: Pick<Repo, "name"> | null;
  input: Pick<PrepareFlowInput, "prompt" | "inputs" | "from" | "stepsAgent">;
  secrets: SecretInputs;
}): string {
  return [
    `verdikt task new ${shellWord(prompt.trim())}`,
    ...Object.entries(inputs ?? {}).map(([name, value]) =>
      isHidden(name, secrets)
        ? `--input ${name}=<value>`
        : `--input ${shellWord(`${name}=${value}`)}`,
    ),
    ...(repo === null ? [] : [`--repo ${shellWord(repo.name)}`]),
    ...(from === "local" ? ["--local"] : []),
    ...(stepsAgent === null ? [] : [`--agent ${shellWord(stepsAgent)}`]),
  ].join(" ");
}

export class LaunchCheck {
  public constructor(private readonly at: RunnerPlace) {}

  public async start(launch: CheckedLaunch): Promise<StartGranted> {
    const { command, input } = launch;
    const prompt = input.prompt.trim();
    const [, name = null, text = ""] = FLOW_CALL.exec(prompt) ?? [];
    if (name === null) {
      if (prompt.includes("=") || input.inputs !== null) {
        refuseForgottenSlash(launch, await this.flowsOf(launch));
      }
      return {
        grants: [],
        answers: this.trusted(launch, {
          check: await this.at.host.flow.prepare(input),
          name: null,
        }),
        secrets: null,
      };
    }
    const token = `/${name}`;
    const flows = await this.flowsOf(launch);
    const flow = flows.find((one) => one.token === token) ?? null;
    refuseQuotedInputs(text, { command, token, flow });
    if (flow !== null && !flow.launchable) {
      await this.refuseBroken(flow, input);
    }
    const check = await this.prepared(launch, { flows, token });
    if (check.flow === null) {
      return {
        grants: [],
        answers: this.trusted(launch, { check, name: null }),
        secrets: null,
      };
    }
    const needs = check.refused === null ? null : neededBy(flow, input);
    refuseBlocked(
      needs === null ? check : { ...check, refused: needs },
      `The flow ${quoted(name)} cannot start yet.`,
    );
    if (flow !== null) {
      await this.sayModelsLeftOut(flow, launch);
    }
    return {
      grants: check.permissionMode === null ? [] : [check.permissionMode],
      answers: this.trusted(launch, { check, name }),
      secrets: secretInputsIn(flow === null ? [] : [flow], flow?.name ?? ""),
    };
  }

  private async sayModelsLeftOut(
    { id }: CalledFlow,
    { input: { from, startRef, stepsAgent = null, ...input } }: CheckedLaunch,
  ): Promise<void> {
    const read = await this.at.host.flow.get({
      id,
      startRef,
      taskId: input.taskId,
      from,
    });
    const asked = read?.modelsAsked ?? [];
    if (asked.length === 0) {
      return;
    }
    const { agents } = await this.at.host.agentProvider.list();
    const agent = await agentNamed(this.at.host, stepsAgent);
    const leftOut = asked.filter((model) =>
      isModelOfAnother(model, { agent: agent.id, agents }),
    );
    if (leftOut.length > 0) {
      this.at.say(
        `This flow asks for ${new Intl.ListFormat("en-GB").format(leftOut)}, which ${agent.shortLabel} does not have. It runs with ${isModelOfAnother(input.model, { agent: agent.id, agents }) || input.model === AGENT_OWN_MODEL ? "its default model" : input.model} instead.`,
      );
    }
  }

  private trusted(
    launch: CheckedLaunch,
    { check, name }: { check: PreparedStart; name: string | null },
  ): StartToolAnswers {
    const { answers, left } = answeredStart(check, {
      options: launch.options,
      help: `verdikt help ${launch.command}`,
    });
    if (!waitsForTrust(left)) {
      return answers;
    }
    reviewScripts(this.at, trustReviewed(left));
    throw untrusted(left, {
      help: trustLine(launch, name),
      ways: check.tools?.canLeaveOut === false ? [] : waysAround(left),
    });
  }

  private async flowsOf({
    repo,
    input: { startRef, taskId },
  }: CheckedLaunch): Promise<CalledFlow[]> {
    return repo === null
      ? []
      : (
          await this.at.host.flow.list({
            repoId: repo.id,
            startRef,
            taskId,
          })
        ).flows;
  }

  private async refuseBroken(
    flow: CalledFlow,
    input: PrepareFlowInput,
  ): Promise<void> {
    const check = await this.at.host.flow.prepare({ ...input, inputs: null });
    if (check.flow === null) {
      throw brokenFlow(flow, await new FlowNames(this.at).saidOf(flow.id));
    }
  }

  private async prepared(
    launch: CheckedLaunch,
    { flows, token }: { flows: readonly CalledFlow[]; token: string },
  ): Promise<PreparedStart> {
    const { input, repo } = launch;
    try {
      return await this.at.host.flow.prepare(input);
    } catch (error) {
      const { code, message } = failureOf(error);
      if (code === NEEDS_OWN_TASK) {
        const flow = flows.find((one) => one.token === token) ?? null;
        throw new CommandRefusal({
          code,
          message,
          help: ownTaskLine({
            repo,
            input: namedSecret(input, flow),
            secrets: secretInputsIn(
              flow === null ? [] : [flow],
              flow?.name ?? "",
            ),
          }),
        });
      }
      throw code === FLOW_NOT_FOUND
        ? unknownFlow(token, { flows, repo })
        : error;
    }
  }
}
