import {
  type CommandPlan,
  type CommandRunner,
  type RunnerInput,
  show,
} from "@repo/host/command/command-plan";
import {
  details,
  oneLine,
  sourceLine,
  table,
} from "@repo/host/command/command-text";
import { FlowNames, startLine } from "@repo/host/command/flow-names";
import { flowGone } from "@repo/host/command/flow-text";
import type { FlowDetail } from "@repo/sdk";

function flowText(flow: FlowDetail): string {
  const { defaults, problemDetail } = flow;
  return [
    details([
      ["flow", flow.name],
      ["does", flow.description],
      ["from", flow.label],
      ["file", flow.path],
      ["model", defaults.model],
      ["effort", defaults.effort],
      ["permission", defaults.permissions],
      ...(flow.localChanges === null
        ? []
        : [
            [
              "changed here",
              flow.localChanges.files.map(({ path }) => path).join(", "),
            ] as const,
          ]),
      ...(flow.problem === null ? [] : [["problem", flow.problem] as const]),
      ...flow.notReadyIn.map(
        ({ repo, problem }) => ["not ready", `in ${repo}: ${problem}`] as const,
      ),
    ]),
    ...(problemDetail === null
      ? []
      : [
          [
            `${oneLine(problemDetail.reason)} (${problemDetail.files.map(oneLine).join(", ")}${problemDetail.place === null ? "" : `, line ${String(problemDetail.place.line)}`})`,
            ...(problemDetail.place?.excerpt ?? []).map(
              ({ number, text }) => `  ${String(number)}  ${sourceLine(text)}`,
            ),
          ].join("\n"),
        ]),
    ...(flow.inputs.length === 0
      ? []
      : [
          table(flow.inputs, {
            none: "",
            columns: [
              { head: "input", cell: ({ name }) => name },
              { head: "type", cell: ({ types }) => types.join(" or ") },
              { head: "required", cell: ({ required }) => required },
              { head: "default", cell: (input) => input.default },
              { head: "one of", cell: ({ options }) => options.join(", ") },
              { head: "about", cell: ({ description }) => description },
            ],
          }),
        ]),
    table(flow.steps, {
      none: "No step.",
      columns: [
        { head: "step", cell: ({ id }) => id },
        { head: "kind", cell: ({ kind }) => kind },
        { head: "plays", cell: ({ skill, args }) => [skill, args].join(" ") },
        {
          head: "then",
          cell: ({ next }) =>
            next
              .map(({ answer, to }) =>
                answer === null ? (to ?? "end") : `${answer}: ${to ?? "end"}`,
              )
              .join(", "),
        },
        { head: "problem", cell: ({ problem }) => problem },
      ],
    }),
  ].join("\n\n");
}

export class FlowShowRunner implements CommandRunner<"flow show"> {
  public async plan({
    words,
    options,
    at,
  }: RunnerInput<"flow show">): Promise<CommandPlan> {
    const names = new FlowNames(at);
    const { flow, startRef } =
      options.branch === null
        ? { flow: await names.find(words.flow, options.repo), startRef: null }
        : await names.onBranch(words.flow, options);
    const read = await at.host.flow.get({
      id: flow.id,
      from: options.local ? "local" : "base",
      startRef,
      taskId: null,
    });
    if (read === null) {
      throw flowGone();
    }
    const repo =
      flow.repoPath === null ? null : (await names.repoOf(flow, null)).name;
    return show(
      read,
      read.problem === null
        ? `${flowText(read)}\n\n${startLine(flow, { repo, branch: options.branch })}`
        : flowText(read),
    );
  }
}
