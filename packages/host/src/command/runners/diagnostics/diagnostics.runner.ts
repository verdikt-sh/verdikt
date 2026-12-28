import {
  type CommandPlan,
  type CommandRunner,
  type RunnerInput,
  showVerbatim,
} from "@repo/host/command/command-plan";

const FROM_THE_COMMAND = "verdikt command";

export class DiagnosticsRunner implements CommandRunner<"diagnostics"> {
  public async plan({
    shared,
    at,
  }: RunnerInput<"diagnostics">): Promise<CommandPlan> {
    const own =
      shared.session === null ? await at.gestures?.diagnostics() : null;
    if (typeof own === "string") {
      return showVerbatim({ text: own }, own);
    }
    const session =
      shared.session === null
        ? null
        : await at.names.find("session", shared.session);
    const { text } = await at.host.problemReport.diagnostics({
      sessionId: session?.id ?? null,
      failure: null,
      screen: FROM_THE_COMMAND,
    });
    return showVerbatim({ text }, text);
  }
}
