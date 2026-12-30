import { COMMAND_EXIT } from "@repo/host/command/command-exit";
import {
  type CommandOutput,
  type CommandPlan,
  type CommandRunner,
  isAnswerOf,
  planned,
  type RunnerInput,
  type RunnerPlace,
} from "@repo/host/command/command-plan";
import { CommandRefusal, mistyped } from "@repo/host/command/command-refusal";
import { oneLine, quoted, shellWord } from "@repo/host/command/command-text";
import { FlowNames } from "@repo/host/command/flow-names";
import { namedValues } from "@repo/host/command/named-values";
import { logText } from "@repo/host/command/script-log";
import {
  refuseBlocked,
  reviewScripts,
  scriptsAsked,
  scriptsDetail,
  trustIn,
  untrusted,
} from "@repo/host/command/script-review";
import type { StepTest, StepTestTarget } from "@repo/sdk";

function whyFailed({ failure, exitCode, signal }: StepTest): string {
  if (failure !== null) {
    return failure.kind === "secrets"
      ? `it misses the secrets ${failure.missing.join(", ")}`
      : failure.kind;
  }
  return signal ?? `exit ${String(exitCode ?? 0)}`;
}

function testOutput(test: StepTest): CommandOutput {
  const end =
    test.status === "running"
      ? null
      : `${test.status === "passed" ? "Passed" : `Failed: ${whyFailed(test)}`}.`;
  return {
    data: test,
    text: [
      logText(test.log, end),
      ...(test.outputs.length === 0
        ? []
        : [
            `Outputs:\n${test.outputs.map(({ key, value }) => `  ${key}=${oneLine(value)}`).join("\n")}`,
          ]),
    ].join("\n"),
    exit: test.status === "failed" ? COMMAND_EXIT.refused : COMMAND_EXIT.done,
  };
}

export class FlowTestRunner implements CommandRunner<"flow test"> {
  public async plan({
    words,
    options,
    at,
  }: RunnerInput<"flow test">): Promise<CommandPlan> {
    const flow = await new FlowNames(at).find(words.flow);
    const target = { flowId: flow.id, stepId: words.step };
    const help = `verdikt flow show ${shellWord(flow.said)}`;
    const { shown: orgId } = await at.host.server.get();
    const prepared = await at.host.flow.prepareStepTest({ ...target, orgId });
    if (prepared === null) {
      throw mistyped(
        `${quoted(words.step)} is not a script step of ${quoted(flow.title)}.`,
        help,
      );
    }
    const inputs = namedValues(options.input, { option: "input", help });
    const unknown = Object.keys(inputs).find(
      (name) => !prepared.inputs.some((input) => input.name === name),
    );
    if (unknown !== undefined) {
      throw mistyped(
        `The script reads no value "${unknown}". It reads: ${prepared.inputs.map(({ name }) => name).join(", ") || "none"}.`,
        help,
      );
    }
    const { questions } = prepared.check;
    refuseBlocked(
      { ...prepared.check, missing: [] },
      `${quoted(words.step)} cannot be tested yet.`,
    );
    if (questions.length > 0 && !options.trust) {
      throw untrusted(trustIn(prepared.check), {
        help: `verdikt flow test ${shellWord(flow.said)} ${words.step} --trust`,
      });
    }
    reviewScripts(at, scriptsAsked(questions));
    const about = { title: words.step };
    return {
      kind: "do",
      calls: [
        ...(questions.length === 0
          ? []
          : [
              planned("flow.trustStepTest", {
                input: { ...target, questions },
                about: { ...about, detail: scriptsDetail(questions) },
              }),
            ]),
        planned("script.testStep", {
          input: {
            ...target,
            orgId,
            inputs: Object.keys(inputs).length === 0 ? null : inputs,
          },
          about,
        }),
      ],
      lookAgain: help,
      after: async (answers, { waits }) => {
        if (waits) {
          return this.ended(at, target);
        }
        const [started] = answers.flatMap((answer) =>
          isAnswerOf("script.testStep", answer) ? [answer.output] : [],
        );
        return {
          data: started ?? null,
          text: `Testing ${quoted(words.step)}. Add --wait to get what it writes.`,
        };
      },
    };
  }

  private async ended(
    { host, signal }: RunnerPlace,
    target: StepTestTarget,
  ): Promise<CommandOutput> {
    const changes = await host.script.watchStepTest(target, { signal });
    for await (const test of changes) {
      if (test.status !== "running") {
        return testOutput(test);
      }
    }
    throw new CommandRefusal({
      code: "COMMAND.STILL_WORKING",
      message: "The test still runs. Nothing was stopped.",
      exit: COMMAND_EXIT.stillWorking,
    });
  }
}
