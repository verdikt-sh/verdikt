import {
  type CallAnswer,
  type CommandPlan,
  type CommandRunner,
  isAnswerOf,
  planned,
  type PlannedCall,
  type RunnerInput,
} from "@repo/host/command/command-plan";
import { CommandRefusal, mistyped } from "@repo/host/command/command-refusal";
import { quoted, shellWord } from "@repo/host/command/command-text";
import { FlowNames } from "@repo/host/command/flow-names";
import { RunNames } from "@repo/host/command/run-names";
import type { ServerSignIn, ServerSignInSettled, StartCheck } from "@repo/sdk";

interface SignInPlan {
  readonly check: StartCheck;
  readonly call: PlannedCall;
  readonly settled: () => Promise<ServerSignInSettled>;
}

function signInOf(answers: readonly CallAnswer[]): ServerSignIn | null {
  return (
    answers.flatMap((answer) =>
      isAnswerOf("mcpServer.signIn", answer) ||
      isAnswerOf("mcpServer.signInAgain", answer)
        ? [answer.output]
        : [],
    )[0] ?? null
  );
}

export class McpSignInRunner implements CommandRunner<"mcp sign-in"> {
  public async plan(input: RunnerInput<"mcp sign-in">): Promise<CommandPlan> {
    const { words } = input;
    const { check, call, settled } = await this.signInFor(input);
    const lookAgain =
      words.flow === null
        ? "verdikt run list"
        : `verdikt flow ready ${shellWord(words.flow)}`;
    const known = check.signIns.map(({ server }) => server);
    if (!known.includes(words.server)) {
      throw mistyped(
        known.length === 0
          ? "This flow needs no sign-in to an MCP server."
          : `This flow needs no sign-in to "${words.server}". It needs: ${known.join(", ")}.`,
        lookAgain,
      );
    }
    return {
      kind: "do",
      calls: [call],
      lookAgain,
      after: async (answers, { waits }) => {
        const signIn = signInOf(answers);
        if (signIn?.state === "signed-in") {
          return {
            data: signIn,
            text: `Already signed in to ${quoted(words.server)}.`,
          };
        }
        const url = signIn?.url ?? null;
        if (url === null) {
          throw new CommandRefusal({
            code: "COMMAND.SIGN_IN_UNAVAILABLE",
            message: `Verdikt cannot sign in to ${quoted(words.server)}: this device has nowhere to keep the sign-in.`,
            help: "verdikt secret list",
          });
        }
        const open = `Sign in to ${quoted(words.server)} in your browser:\n${url}`;
        if (!waits) {
          return { data: signIn, text: open };
        }
        input.at.say(open);
        const done = await settled();
        if (!done.signedIn) {
          throw new CommandRefusal({
            code: "COMMAND.NOT_SIGNED_IN",
            message: `Nobody signed in to ${quoted(words.server)}.`,
          });
        }
        return { data: done, text: `Signed in to ${quoted(words.server)}.` };
      },
    };
  }

  private async signInFor({
    words,
    options,
    shared,
    at,
  }: RunnerInput<"mcp sign-in">): Promise<SignInPlan> {
    const { host, signal } = at;
    const { server } = words;
    const about = { title: server };
    if (words.flow !== null) {
      const { input: start } = await new FlowNames(at).launch(words.flow, {
        repo: options.repo,
        input: options.input,
        branch: null,
        local: false,
      });
      const input = { ...start, server };
      return {
        check: await host.flow.prepare(start),
        call: planned("mcpServer.signIn", { input, about }),
        settled: () => host.mcpServer.signInSettled(input, { signal }),
      };
    }
    if (shared.run === null) {
      throw mistyped(
        "Say for which flow, or for which run with --run.",
        "verdikt help mcp sign-in",
      );
    }
    const run = await new RunNames(at).run(null, shared);
    const start = { runId: run.id, from: "base", ab: null } as const;
    const input = { ...start, server };
    return {
      check: await host.flow.prepareAgain(start),
      call: planned("mcpServer.signInAgain", { input, about }),
      settled: () => host.mcpServer.signInSettledAgain(input, { signal }),
    };
  }
}
